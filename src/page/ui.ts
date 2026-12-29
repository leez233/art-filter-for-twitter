import type { UserDetail, VerdictView } from '@/app/api';
import type { CardLevel } from '@/core/settings';
import { CLASSES, type Classification } from '@/core/types';
import { isDark } from './dom';
import { conclusionLabel, type PageText } from './text';
import { BADGE_CSS, BAR_CSS, CARD_CSS, CHIP_CSS, PANEL_CSS } from './style';

type Attrs = Record<string, string | boolean | ((e: Event) => void)>;
/** 所有文字都走 textContent，简介等不可信内容不会变成 HTML */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string | null)[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') n.addEventListener(k, v);
    else if (v === true) n.setAttribute(k, '');
    else if (v !== false) n.setAttribute(k, v);
  }
  n.append(...kids.filter((x): x is Node | string => x !== null));
  return n;
}
function shadow(kind: string, css: string, ...kids: Node[]): HTMLElement {
  const host = h('span', { 'data-xaf-ui': kind });
  if (isDark()) host.setAttribute('data-dark', '');
  const root = host.attachShadow({ mode: 'open' });
  root.append(h('style', {}, css), ...kids);
  // 推文整块可点，别让这里的操作变成"打开推文"
  for (const t of ['click', 'pointerdown', 'mousedown', 'keydown']) host.addEventListener(t, (e) => e.stopPropagation());
  return host;
}
/** 只认真人点的。网页脚本造出来的点击不理，免得它借我们的按钮改名单、花钱问模型 */
const press = (fn: (e: Event) => void) => (e: Event) => { e.preventDefault(); e.stopPropagation(); if (e.isTrusted) fn(e); };

/** 还没有结论时先占位 */
export const waitBadge = (text: string): HTMLElement => shadow('wait', BADGE_CSS, h('span', { class: 'b wait', role: 'status' }, h('i', { class: 'dot', 'aria-hidden': 'true' }), text));
export interface DeepState { label: string; pct: number }
/** 深入分析的小进度条。进度变化时直接改这里，不重画推文 */
export function deepBadge(s: DeepState, onClick: () => void): HTMLElement {
  const host = shadow('deep', BADGE_CSS, h('span', { class: 'b deep', role: 'progressbar', tabindex: '0', click: press(onClick), keydown: (e) => { if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') press(onClick)(e); }, 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('span', { class: 'txt' }), h('span', { class: 'track' }, h('span', { class: 'fill' }))));
  setDeep(host, s);
  return host;
}
export function setDeep(host: HTMLElement, s: DeepState) {
  const r = host.shadowRoot!;
  r.querySelector('.txt')!.textContent = `${s.label} ${s.pct}%`;
  r.querySelector<HTMLElement>('.fill')!.style.width = `${s.pct}%`;
  r.querySelector('.deep')!.setAttribute('aria-valuenow', String(s.pct));
  r.querySelector('.deep')!.setAttribute('aria-label', s.label);
}
/** 折叠后留下的细条。点哪里都能展开；到了处理线的账号多一个屏蔽按钮 */
export const foldBar = (t: PageText, label: string, cls: Classification, handle: string, why: string, brief: string, on: { peek(): void; block: (() => void) | null }) =>
  shadow('bar', BAR_CSS, h('div', { class: 'bar fold', title: why },
    h('button', { type: 'button', class: 't', 'aria-label': `${t.peek} @${handle}`, click: press(on.peek) }, h('b', { class: `c-${cls}` }, label), ` @${handle}${brief ? ` · ${brief}` : ''}`),
    h('button', { type: 'button', click: press(on.peek) }, t.peek),
    on.block ? h('button', { type: 'button', class: 'danger', title: t.blockHint, click: press(on.block) }, t.block) : null));

export interface CardActions {
  load(): Promise<UserDetail | null>;
  set(id: string, c: Classification | null): Promise<void>;
  trust(id: string, on: boolean): Promise<void>;
  /** 返回模型没有参与的原因 */
  reanalyze(id: string): Promise<{ modelSkipped: string | null }>;
  checkPixiv(id: string): Promise<unknown>;
  collectMore(id: string): Promise<void>;
  deepAnalyze(id: string): Promise<void>;
}
/** 浮窗里的两根横条，长短一比就清楚 */
function scoreBars(v: Pick<VerdictView, 'aiScore' | 'humanScore'>, t: PageText): HTMLElement {
  const bar = (side: 'ai' | 'human', n: number) => [
    h('span', {}, t.side[side]),
    h('span', { class: 'track', 'aria-hidden': 'true' }, h('span', { class: `fill s-${side}`, style: `width:${Math.max(0, Math.min(100, n))}%` })),
    h('b', {}, String(n)),
  ];
  return h('div', { class: 'bars' }, ...bar('ai', v.aiScore), ...bar('human', v.humanScore));
}

interface Open { handle: string; mode: Mode; close(): void; reload(): void; say(text: string): void }
/** hover：移开就收起；pinned：点开的，点别处或按 Esc 收起；docked：自动浮出或拖动过的，只能手动关 */
type Mode = 'hover' | 'pinned' | 'docked';
let current: Open | null = null;
/** 重新分析的结果说明。浮窗会随结论刷新重画，所以存在外面 */
let notice = '';
/** 多抓一些的进度，浮窗重画时沿用 */
let progress: { handle: string; text: string; busy: boolean } | null = null;
export function setProgress(handle: string, text: string, busy: boolean) {
  progress = { handle: handle.toLowerCase(), text, busy };
  if (current?.handle.toLowerCase() !== progress.handle) return;
  if (busy) current.say(text); else current.reload();
}
/** 拖动过的位置，本标签页内沿用 */
let dragged: { x: number; y: number } | null = null;
export const closeOpenCard = () => current?.close();
/** 某人的结论更新了：开着的浮窗跟着刷新 */
export const refreshOpenCard = (handles: Iterable<string>) => { const h = current?.handle.toLowerCase(); if (h) for (const x of handles) if (x.toLowerCase() === h) { current?.reload(); return; } };

/** 资料到这个程度还是零分，就不是资料少，而是没有线索 */
const ENOUGH = 0.4;
const HOVER_IN = 350, HOVER_OUT = 250;
let levels: { hover: CardLevel; click: CardLevel } = { hover: 'medium', click: 'full' };
export const setCardLevels = (hover: CardLevel, click: CardLevel) => { levels = { hover, click }; };
/** 悬停弹出、点击固定 */
function opens(anchor: HTMLElement, open: (mode: Mode) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  anchor.addEventListener('mouseenter', () => { clearTimeout(timer); if (levels.hover === 'off') return; timer = setTimeout(() => { if (levels.hover !== 'off' && !current && anchor.isConnected) open('hover'); }, HOVER_IN); });
  anchor.addEventListener('mouseleave', () => clearTimeout(timer));
  anchor.addEventListener('click', press(() => { clearTimeout(timer); if (levels.click !== 'off') open('pinned'); }));
}

/** 浮窗。整页只有一个，不给每条推文各建一份。anchor 为 null 时停在页面右侧 */
export function openCard(anchor: HTMLElement | null, view: VerdictView | null, handle: string, t: PageText, act: CardActions, mode: Mode, onDismiss?: () => void) {
  if (mode === 'docked' && current) {
    if (current.handle === handle && current.mode === 'docked') { current.reload(); return; }
    // 自动浮出的不顶掉你自己点开的
    if (current.mode !== 'docked') return;
  }
  current?.close();
  const body = h('div', { class: 'body' }, h('div', { class: 'sec' }, t.loading));
  const bar = h('div', { class: 'drag', title: t.drag }, h('span', {}, 'Art Filter for Twitter'), h('button', { type: 'button', 'aria-label': t.close, title: t.close, click: press(() => { close(); onDismiss?.(); }) }, '×'));
  const card = h('div', { class: 'card', role: 'dialog', 'aria-label': `@${handle}`, tabindex: '-1' }, bar, body);
  const host = shadow('card', CARD_CSS, card);
  document.documentElement.append(host);

  const moveTo = (x: number, y: number) => {
    const c = card.getBoundingClientRect();
    card.style.left = `${Math.max(8, Math.min(x, innerWidth - c.width - 8))}px`;
    card.style.top = `${Math.max(8, Math.min(y, innerHeight - c.height - 8))}px`;
  };
  // 打开时定好位置，之后内容变多变少都不挪窝，只在超出屏幕时收回来。标签可能已被重画，不能再拿它算位置
  const from = anchor?.getBoundingClientRect() ?? null;
  let above: number | null = null, placed = false;
  const place = () => {
    const c = card.getBoundingClientRect();
    if (self.moved) return;
    if (!from || self.mode === 'docked') { moveTo(dragged?.x ?? innerWidth, dragged?.y ?? 64); return; }
    if (!placed) {
      placed = true;
      // 下面放不下“适中”档的高度就放上面，按预计高度定，免得加载完再翻面
      if (from.bottom + 6 + Math.max(c.height, 260) > innerHeight - 8 && from.top > innerHeight - from.bottom) above = from.top - 6;
    }
    moveTo(from.left, above === null ? from.bottom + 6 : above - c.height);
  };
  const outside = (e: Event) => { if (self.mode !== 'docked' && !e.composedPath().includes(host)) close(); };
  // 展开的下拉菜单按 Esc 只收菜单
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.composedPath()[0] instanceof HTMLSelectElement)) { close(); if (self.mode === 'docked') onDismiss?.(); else anchor?.focus(); } };
  const scroll = (e: Event) => { if (self.mode === 'hover' && !e.composedPath().includes(host)) close(); };
  let poll: ReturnType<typeof setTimeout> | undefined;
  let leaving: ReturnType<typeof setTimeout> | undefined;
  const leave = () => { if (self.mode === 'hover') { clearTimeout(leaving); leaving = setTimeout(close, HOVER_OUT); } };
  const stay = () => { clearTimeout(leaving); leaving = undefined; };
  /** 标签被重画后收不到它的 mouseleave，所以直接看鼠标在哪 */
  const track = (e: PointerEvent) => {
    if (self.mode !== 'hover') return;
    const near = !!from && e.clientX >= from.left - 6 && e.clientX <= from.right + 6 && e.clientY >= from.top - 6 && e.clientY <= from.bottom + 10;
    if (near || e.composedPath().includes(host)) stay(); else if (leaving === undefined) leave();
  };
  const close = () => {
    document.removeEventListener('pointermove', track, true);
    clearTimeout(leaving); clearTimeout(poll);
    host.remove();
    if (current === self) { current = null; notice = ''; }
    document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc, true); removeEventListener('scroll', scroll, true);
    removeEventListener('resize', place);
    anchor?.removeEventListener('mouseleave', leave); anchor?.removeEventListener('mouseenter', stay);
  };
  const load = () => act.load().then((d) => {
    if (current !== self) return;
    // 停在页面上的浮窗改完结论不关，等新结论来了再刷新
    body.replaceChildren(...cardBody(d, view, handle, t, act, () => { if (self.mode !== 'docked') close(); }, self.level, () => { self.level = 'full'; void load(); }));
    if (!self.moved) place();
    // 模型还在分析：过会儿再看，失败时也能及时说明
    clearTimeout(poll);
    if (d?.aiTask?.status === 'queued' || d?.aiTask?.status === 'running') poll = setTimeout(() => { if (current === self) void load(); }, 2000);
  }, (e: Error) => body.replaceChildren(h('div', { class: 'sec' }, t.failed + e.message)));
  const self: Open & { moved: boolean; level: CardLevel } = { level: mode === 'hover' ? levels.hover : mode === 'pinned' ? levels.click : 'full', handle, mode, close, reload: () => void load(), say: (text) => { const p = body.querySelector('p[aria-live]'); if (p) p.textContent = text; }, moved: false };
  current = self;

  document.addEventListener('pointermove', track, true);
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', esc, true);
  addEventListener('scroll', scroll, true);
  addEventListener('resize', place);
  host.addEventListener('mouseenter', stay); host.addEventListener('mouseleave', leave);
  anchor?.addEventListener('mouseleave', leave); anchor?.addEventListener('mouseenter', stay);
  // 在浮窗里点了东西，说明要用它，不再随鼠标移开收起
  card.addEventListener('pointerdown', () => { if (self.mode === 'hover') self.mode = 'pinned'; });
  bar.addEventListener('pointerdown', (e) => {
    if ((e.target as Element).closest('button')) return;
    const r = card.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    bar.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => { self.mode = 'docked'; self.moved = true; moveTo(m.clientX - dx, m.clientY - dy); };
    bar.addEventListener('pointermove', move);
    // 切走窗口、弹出系统菜单时收到的是 cancel，也要松手，否则浮窗粘着鼠标跑
    const drop = new AbortController();
    const release = () => {
      drop.abort();
      bar.removeEventListener('pointermove', move);
      if (self.moved) { const n = card.getBoundingClientRect(); dragged = { x: n.left, y: n.top }; }
    };
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) bar.addEventListener(k, release, { signal: drop.signal });
  });
  place();
  if (mode === 'pinned') card.focus({ preventScroll: true });
  void load();
}

/** 浮窗正文。done：操作成功后调用 */
function cardBody(d: UserDetail | null, view: VerdictView | null, handle: string, t: PageText, act: CardActions, done: () => void, level: CardLevel, expand: () => void): Node[] {
  const status = h('p', { class: 'note', 'aria-live': 'polite' });
  const run = (fn: () => Promise<void>, ok?: string) => press(() => { fn().then(() => { if (ok) status.textContent = ok; else done(); }, (e: Error) => { status.textContent = t.failed + e.message; }); });
    if (!d) return [h('div', { class: 'sec' }, `@${handle} · ${view?.reasons.join('；') || t.noReason}`)];
    const v = d.verdict;
    const day = (ms: number | null) => (ms === null ? t.unknown : new Date(ms).toLocaleDateString());
    const top = [...v.evidence].sort((a, b) => b.weight - a.weight).filter((e) => level === 'full' || e.side !== 'context' || e.weight > 0).slice(0, level === 'full' ? 6 : level === 'medium' ? 3 : 2);
    const select = h('select', { 'aria-label': t.setTo, change: (e) => { if (!e.isTrusted) return; const c = (e.target as HTMLSelectElement).value as Classification; if (c) act.set(d.user.id, c).then(done, (x: Error) => { status.textContent = t.failed + x.message; }); } },
      h('option', { value: '' }, t.setTo), ...CLASSES.map((c) => h('option', { value: c }, t.classes[c])));
    const working = d.aiTask?.status === 'queued' || d.aiTask?.status === 'running';
    const again = h('button', { type: 'button', disabled: working, click: press(() => {
      again.disabled = true;
      notice = ''; if (!progress?.busy) progress = null;
      status.textContent = t.reanalyzing;
      act.reanalyze(d.user.id).then((r) => { if (r.modelSkipped) { notice = `${t.recomputed}${t.say(r.modelSkipped)}`; current?.reload(); } }, (e: Error) => { again.disabled = false; status.textContent = t.failed + e.message; });
    }) }, t.reanalyze);
    const pixiv = h('button', { type: 'button', click: press(() => {
      pixiv.disabled = true;
      notice = ''; if (!progress?.busy) progress = null;
      status.textContent = t.pixivBusy;
      act.checkPixiv(d.user.id).then(() => current?.reload(), (e: Error) => { pixiv.disabled = false; status.textContent = e.message; });
    }) }, t.pixiv);
    if (working) status.textContent = d.aiTask!.error ?? t.modelWorking;
    else if (d.aiTask?.status === 'failed') status.textContent = `${t.modelFailed}${d.aiTask.error ?? ''}`;
    if (notice && !working) status.textContent = notice;
    const mine = progress?.handle === d.user.handle.toLowerCase() ? progress : null;
    if (mine && (mine.busy || !working)) status.textContent = mine.text;
    const more = h('button', { type: 'button', disabled: !!mine?.busy, title: t.collectHint, click: press(() => {
      more.disabled = true;
      act.collectMore(d.user.id).then(() => setProgress(d.user.handle, t.collecting(0), true), (e: Error) => { more.disabled = false; status.textContent = e.message; });
    }) }, t.collect);
    const scored = v.aiScore > 0 || v.humanScore > 0;
    const rows: [string, string][] = [
      ...(scored ? [] : [[t.scoreRow, v.coverage >= ENOUGH ? t.noClue : t.noScore] as [string, string]]),
      [t.created, day(d.user.createdAt)],
      [t.rate, d.rate.d30 === null ? t.unknown : t.perDay(d.rate.d30.toFixed(1))],
      [t.labels, t.of(d.disclosedTweets, d.seenTweets)],
      [t.trusted, t.people(d.trustedFollowers.length)],
      ...(d.pixiv ? [[t.pixivRow, d.pixiv.checked ? t.pixivOf(d.pixiv.ai, d.pixiv.nonAi, d.pixiv.checked) : t.pixivNone] as [string, string]] : d.pixivState ? [[t.pixivRow, t.say(d.pixivState)] as [string, string]] : []),
      [t.platforms, d.platforms.join('、') || t.none],
      [t.coverage, `${Math.round(v.coverage * 100)}%`],
      [t.checked, new Date(v.at).toLocaleString()],
    ];
    if (level !== 'full') {
      const more = h('button', { type: 'button', class: 'more', click: press(expand) }, t.more);
      const head = h('div', { class: 'head' }, h('strong', { class: `c-${v.classification}` }, t.classes[v.classification]), h('span', {}, `@${d.user.handle}${v.by === 'user' ? ` · ${t.byUser}` : ''}`), d.discovery.tier ? h('em', { class: 'tier' }, t.tiers[d.discovery.tier]) : null);
      const why = top.length ? h('ul', {}, ...top.map((e) => h('li', { class: `c-${e.side === 'context' ? 'unknown' : e.side}` }, h('span', { class: 'clip', title: e.detail }, e.detail)))) : h('p', { class: 'note' }, v.coverage >= ENOUGH ? t.noClue : t.noScore);
      if (level === 'brief') return [h('div', { class: 'sec' }, head, why, more, status)];
      return [
        h('div', { class: 'sec' }, head, why),
        h('div', { class: 'sec' }, scored ? scoreBars(v, t) : null, h('div', { class: 'acts' },
          d.override ? h('button', { type: 'button', click: run(() => act.set(d.user.id, null)) }, t.clear) : null,
          h('button', { type: 'button', click: run(() => act.set(d.user.id, 'ai')) }, t.mark),
          h('button', { type: 'button', click: run(() => act.set(d.user.id, 'human')) }, t.trust),
          more), status),
      ];
    }
    return [
      h('div', { class: 'sec' },
        h('div', { class: 'head' }, h('strong', { class: `c-${v.classification}` }, t.classes[v.classification]), h('span', {}, `@${d.user.handle}${v.by === 'user' ? ` · ${t.byUser}` : ''}`)),
        top.length ? h('ul', {}, ...top.map((e) => h('li', { class: `c-${e.side === 'context' ? 'unknown' : e.side}` }, h('span', {}, e.detail)))) : h('p', { class: 'note' }, t.noReason),
        h('p', { class: 'note' }, t.scoreNote)),
      ...(d.discovery.tier ? [h('div', { class: 'sec' }, h('div', { class: 'head' }, h('strong', { class: 'tier' }, t.tiers[d.discovery.tier])), h('ul', {}, ...d.discovery.reasons.map((r) => h('li', { class: 'tier' }, h('span', {}, r)))))] : []),
      h('div', { class: 'sec' }, scored ? scoreBars(v, t) : null, h('dl', {}, ...rows.flatMap(([k, x]) => [h('dt', {}, k), h('dd', {}, x)]))),
      h('div', { class: 'sec' },
        h('div', { class: 'acts' },
          d.override ? h('button', { type: 'button', click: run(() => act.set(d.user.id, null)) }, t.clear) : null,
          h('button', { type: 'button', click: run(() => act.set(d.user.id, 'ai')) }, t.mark),
          h('button', { type: 'button', click: run(() => act.set(d.user.id, 'human')) }, t.trust),
          select,
          h('button', { type: 'button', click: run(() => act.trust(d.user.id, !d.isTrusted)) }, d.isTrusted ? t.untrust : t.trustArtist),
          again,
          more,
          d.pixivId ? pixiv : null),
        status),
    ];
  }

/** 时间线上非 AI 画师的发现标签 */
export const tierBadge = (view: VerdictView, t: PageText, open: (at: HTMLElement, mode: Mode) => void): HTMLElement => {
  const b = h('button', { type: 'button', class: 'b tier', 'aria-haspopup': 'dialog' }, t.tiers[view.tier!]);
  opens(b, (mode) => open(b, mode));
  return shadow('tier', BADGE_CSS, b);
};
export interface Conclusion { label: string; cls: Classification; reasons: string[]; brief: string; handle: string; view: VerdictView | null }
/** 接在 @id 后面的标签：结论，加一句理由；点开是完整卡片 */
export function chip(c: Conclusion, withReason: boolean, t: PageText, act: CardActions, timeline?: { tier: boolean }): HTMLElement {
  const v = c.view;
  const scored = !!v && (v.aiScore > 0 || v.humanScore > 0);
  // 没有结论不等于没问题：有分就给分，没分要说明是资料太少
  const waiting = !!v?.pending && c.cls === 'unknown';
  const reason = c.brief || (waiting ? t.waiting : scored ? '' : v ? (v.coverage >= ENOUGH ? t.noClue : '') : t.noReason);
  // 你指定的，或结论来自这条推文自己的标记，分数就和结论无关，不接在后面
  const own = v && v.by !== 'user' && c.cls === v.classification && c.label === t.classes[c.cls] ? conclusionLabel(v, t) : { main: c.label, other: null };
  const b = h('button', { type: 'button', class: 'chip', 'aria-haspopup': 'dialog' },
    h('b', { class: `f-${c.cls}` }, own.main), own.other ? h('i', {}, own.other) : null, v?.tier && (timeline?.tier ?? true) ? h('em', {}, t.tiers[v.tier]) : null, withReason && reason ? h('span', {}, reason) : null);
  opens(b, (mode) => openCard(b, c.view, c.handle, t, act, mode));
  const parts: Node[] = [b];
  if (c.cls === 'unknown' && v && v.by !== 'user' && !v.pending) {
    const go = h('button', { type: 'button', class: 'go', title: t.deepHint, click: press(() => { go.disabled = true; act.deepAnalyze(v.userId).catch((e: Error) => { go.disabled = false; toast(t.failed + e.message); }); }) }, t.deep);
    parts.push(go);
  }
  return timeline ? shadow('badge', CHIP_CSS + ':host{margin-inline-start:4px;flex:none;white-space:nowrap}', ...parts) : shadow('chip', CHIP_CSS, ...parts);
}
/** 时间线上的理由，放在头部下方、正文之前 */
export function reasonLines(c: Conclusion, all: boolean, t: PageText): HTMLElement {
  const reasons = c.reasons.length ? c.reasons : [t.noReason];
  return shadow('panel', PANEL_CSS, h('div', { class: 'plain' }, all ? h('ul', {}, ...reasons.map((r) => h('li', { class: `c-${c.cls}` }, h('span', {}, r)))) : reasons[0]!));
}

/** 小窗口底部的说明 */
export const collectBar = (text: string): HTMLElement => shadow('collect', BAR_CSS, h('div', { class: 'bar fixed' }, h('span', { class: 't' }, text)));

/** 页面底部的短提示，几秒后消失 */
export function toast(text: string) {
  const host = shadow('toast', BAR_CSS, h('div', { class: 'bar fixed', role: 'status' }, h('span', { class: 't' }, text)));
  document.documentElement.append(host);
  setTimeout(() => host.remove(), 6000);
}
