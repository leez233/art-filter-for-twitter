import type { ApiMethod, AppApi, PageStats, VerdictView } from '@/app/api';
import { decide, hideQuote, isActive, showsLabel } from '@/core/policy';
import { postAiSource } from '@/core/detect/text';
import type { XTweet } from '@/core/types';
import { emit, EV, listen, type Envelope } from './channel';
import * as dom from './dom';
import type { CollectEnd, DeepStep, PageEvent, PageRequest, PageSettings, ViewsReply } from './protocol';
import { PAGE_CSS } from './style';
import { conclusionLabel, pageText, type PageText } from './text';
import { chip, deepBadge, setDeep, closeOpenCard, collectBar, foldBar, h, openCard, reasonLines, refreshOpenCard, setCardLevels, setProgress, toast, waitBadge, tierBadge, type CardActions, type Conclusion } from './ui';

type Fact = Pick<XTweet, 'isReply'> & { reposted: boolean; images: boolean; /** x：X 的标记；tag：作者自己打了 AI 话题；text：正文写明 */ ai: 'x' | 'tag' | 'text' | null };
const MAX_FACTS = 6000;

/** 隔离世界里的主控：转发采集数据给后台，把结论画到推文上 */
export function startTimeline(isValid: () => boolean) {
  let settings: PageSettings | null = null;
  let viewer: string | null = null;
  let epoch = 0;
  let gotList = false;
  /** 本窗口是不是“多抓一些”开的小窗口。X 会改地址栏，所以一开始就记下 */
  let collecting = location.hash === '#xaf-collect';
  const views = new Map<string, VerdictView>();
  const asked = new Map<string, number>();
  const facts = new Map<string, Fact>();
  const revealed = new Set<string>();
  const needed = new Set<string>();
  /** 还没有结论的人从什么时候开始等。等太久说明没读到资料，撤掉占位 */
  const waitingSince = new Map<string, number>();
  const MAX_WAIT = 10_000;
  function waits(key: string, view: VerdictView | null): boolean {
    if (view) { waitingSince.delete(key); return view.pending && view.classification === 'unknown'; }
    const since = waitingSince.get(key);
    if (since !== undefined) return Date.now() - since < MAX_WAIT;
    if (waitingSince.size > 2000) waitingSince.clear();
    waitingSince.set(key, Date.now());
    setTimeout(() => { if (!views.has(key)) { epoch++; redrawAll(); } }, MAX_WAIT + 50);
    return true;
  }
  /** 节点会被虚拟列表复用，签名里带推文 ID，换了内容就重画 */
  const drawn = new WeakMap<Element, { sig: string; hosts: Element[]; tries: number; missed?: boolean }>();
  /** X 会在加载后重建推文内部，把我们画的一起清掉；同样内容最多补画这么多次，免得和页面来回拉锯 */
  const MAX_REDRAW = 6;
  const dirty = new Set<HTMLElement>();
  let outbox: Envelope[] = [];
  let page = { scanned: new Set<string>(), marked: new Set<string>(), hidden: new Set<string>() };

  /** 扩展更新或停用后，旧脚本什么都不再做 */
  let stopped = false;
  const undo: (() => void)[] = [];
  const send = async <T>(msg: PageRequest): Promise<T | null> => {
    if (stopped || !isValid()) return null;
    try { return (await chrome.runtime.sendMessage(msg)) as T; } catch { return null; }
  };
  const call = async <M extends ApiMethod>(method: M, ...args: Parameters<AppApi[M]>): Promise<Awaited<ReturnType<AppApi[M]>>> => {
    const r = (await chrome.runtime.sendMessage({ type: 'rpc', method, args, viewer })) as { ok: boolean; value?: unknown; error?: string } | undefined;
    if (!r?.ok) throw new Error(r?.error ?? '后台没有响应');
    return r.value as Awaited<ReturnType<AppApi[M]>>;
  };

  // ---- 采集 → 后台 ----
  const flush = debounce(async () => {
    const items = outbox.splice(0);
    if (!items.length) return;
    viewer ??= dom.viewerHandle();
    const r = await send<ViewsReply>({ type: 'ingest', viewer, visiting: dom.profileHandle() ?? (dom.focalId() ? (location.pathname.split('/')[1] ?? '').toLowerCase() : null), items });
    if (r) accept(r.views);
  }, 30);
  undo.push(listen<Envelope>(EV.batch, (env) => {
    if (!env?.batch || !Array.isArray(env.batch.tweets) || !Array.isArray(env.batch.users)) return;
    if (env.batch.list) gotList = true;
    const reposted = new Set(env.batch.tweets.filter((t) => t.isRetweet).map((t) => t.refTweetId));
    for (const t of env.batch.tweets) {
      facts.set(t.id, { isReply: t.isReply, reposted: reposted.has(t.id) || (facts.get(t.id)?.reposted ?? false), images: t.media.some((m) => m.type === 'photo'), ai: postAiSource(t) });
      needed.delete(t.id);
    }
    // Map 按插入顺序，先丢最早的
    for (const k of facts.keys()) { if (facts.size <= MAX_FACTS) break; facts.delete(k); }
    outbox.push(env);
    flush();
  }));
  const viewSig = (v: VerdictView | null) => (v ? JSON.stringify([v.classification, v.by, v.aiScore, v.humanScore, v.brief, v.pending, v.prolific, v.tier, v.viewerFollows, v.coverage >= 0.4, v.reasons]) : '');
  function accept(list: VerdictView[]) {
    if (!list.length) return;
    // 只有真的变了的人才算更新。以前来一条就全页重画，浮窗贴着的标签没了，就会跳走、关不掉
    const changed = list.filter((v) => { const k = v.handle.toLowerCase(), old = views.get(k); views.set(k, v); return !old || viewSig(old) !== viewSig(v); });
    if (!changed.length) return;
    redrawAll();
    refreshOpenCard(changed.map((v) => v.handle));
  }

  // ---- 画标记 ----
  const draw = frame(() => {
    if (!settings || stopped) return;
    const posts = [...dirty].filter((p) => p.isConnected);
    dirty.clear();
    const ask = new Set<string>();
    for (const p of posts) { try { paint(p, ask); } catch (e) { console.debug('[Art Filter for Twitter]', e); } }
    if (ask.size) void send<ViewsReply>({ type: 'views', viewer, handles: [...ask] }).then((r) => r && accept(r.views));
    if (needed.size) askFiber();
  });
  /** 网络响应通常先到；等一会儿仍没有数据的推文，才去读页面内存 */
  const askFiber = debounce(() => { if (needed.size) emit(EV.need, [...needed].slice(-40)); needed.clear(); }, 700);
  const redrawAll = () => { for (const p of dom.postsIn(document.body)) dirty.add(p); draw(); checkProfile(); };

  function paint(post: HTMLElement, ask: Set<string>) {
    const ref = dom.refOf(post);
    const s = settings!;
    if (!ref) return;
    const key = ref.handle.toLowerCase();
    const view = views.get(key) ?? null;
    const fact = facts.get(ref.id);
    const images = fact ? fact.images : dom.hasPhotoDom(post);
    const focal = dom.focalId();
    /** 这条要不要判断：带图的，或正在看它的详情 */
    const judged = !s.onlyWithImages || images || focal === ref.id;
    if (judged && !view && Date.now() - (asked.get(key) ?? 0) > 30_000) { asked.set(key, Date.now()); ask.add(key); }
    if (!fact) needed.add(ref.id);

    const sig = [ref.id, epoch, fact ? 1 : 0, fact?.ai ?? '', images ? 1 : 0, revealed.has(ref.id), location.pathname, viewSig(view), ...dom.quotesIn(post).map((q) => viewSig(views.get(q.handle.toLowerCase()) ?? null))].join('|');
    const last = drawn.get(post);
    const same = last?.sig === sig;
    // 该画却没画上（作者那一行还没渲染出来）的，不算画好
    if (same && last.hosts.every((x) => x.isConnected) && !(last.missed && dom.nameRow(post))) return;
    if (same && last.tries >= MAX_REDRAW) {
      // 折叠条老被 X 清掉时，宁可把推文放出来，也不能只剩一片空白
      const box = dom.holderOf(post);
      if (box.getAttribute('data-xaf') === 'fold') box.removeAttribute('data-xaf');
      return;
    }
    const hosts: Element[] = [];
    const mark: { sig: string; hosts: Element[]; tries: number; missed?: boolean } = { sig, hosts, tries: same ? last.tries + 1 : 0 };
    drawn.set(post, mark);

    const visiting = focal === ref.id || dom.profileHandle() === key;
    const now = Date.now();
    const d = decide(view, {
      isRetweet: (fact?.reposted ?? false) && dom.hasSocialContext(post),
      isReply: (fact?.isReply ?? false) || (focal !== null && focal !== ref.id),
      hasImages: images,
      disclosed: !!fact?.ai,
      visiting, isSelf: key === viewer, revealed: revealed.has(ref.id),
    }, s, now);

    if (judged && isActive(s, now)) page.scanned.add(key);
    page.marked[d.action === 'none' ? 'delete' : 'add'](ref.id);
    page.hidden[d.action === 'hide' || d.action === 'fold' ? 'add' : 'delete'](ref.id);

    const waiting = judged && isActive(s, now) && key !== viewer && d.reason !== 'disclosed' && waits(key, view);
    const holder = dom.holderOf(post);
    clear(post, holder);
    const t = pageText(s.language);
    const cls = d.reason === 'disclosed' ? 'ai' : (view?.classification ?? 'unknown');
    const label = d.reason === 'disclosed' ? t.disclosed : t.classes[cls];
    const why = d.reason === 'disclosed' ? (fact?.ai === 'tag' ? t.taggedWhy : fact?.ai === 'text' ? t.statedWhy : t.disclosedWhy) : view?.by === 'user' ? t.byUser : (view?.reasons.join('；') ?? '');
    const act = actionsFor(ref.handle);
    const isFocal = focal === ref.id;
    const reasons = d.reason === 'disclosed' || view?.by === 'user' ? [why] : (view?.reasons ?? []);
    const brief = d.reason === 'disclosed' ? (fact?.ai === 'tag' ? t.taggedBrief : fact?.ai === 'text' ? t.statedBrief : t.disclosedBrief) : view?.by === 'user' ? t.byUser : (view?.brief ?? '');
    const c: Conclusion = { label, cls, reasons, brief, handle: ref.handle, view };
    const put = (el: Element, how: (el: Element) => void) => { how(el); if (el.isConnected) hosts.push(el); else mark.missed = true; };
    let labelled = false;
    if (isFocal) {
      // 详情页是特意点进来看的，没有风险标记也给出结论
      const show = isActive(s, now) && key !== viewer && (d.action === 'badge' || s.detailDisplay !== 'minimal');
      if (show && deeps.has(key)) put(progressFor(key), (el) => dom.placeAfterId(post, el));
      else if (show && waiting && !view) put(waitBadge(t.judging), (el) => dom.placeAfterId(post, el));
      else if (show) head(c, (el) => dom.placeAfterId(post, el), s, t, act, put);
    } else if (deeps.has(key) && d.action !== 'fold' && d.action !== 'hide') {
      labelled = true;
      put(progressFor(key), (el) => dom.placeAfterId(post, el));
    } else if (waiting && (d.action === 'none' || d.action === 'badge')) {
      put(waitBadge(view?.pending ? t.waiting : t.judging), (el) => dom.placeAfterId(post, el));
    } else if (d.action === 'badge' || showsLabel(view, { hasImages: images, isSelf: key === viewer }, d, s, now)) {
      // 和详情页同一种小标签，只是不带理由，免得挤
      labelled = true;
      put(chip(c, false, t, act, { tier: s.discoverBadges && d.reason !== 'disclosed' }), (el) => dom.placeAfterId(post, el));
      const name = dom.nameRow(post);
      if (d.action === 'badge' && s.timelineDisplay !== 'minimal' && name) put(reasonLines(c, s.timelineDisplay === 'detailed', t), (el) => dom.headerOf(name, post)?.after(el));
    }
    // 没放结论标签时，发现标签单独放
    if (judged && !isFocal && !labelled && !waiting && d.action !== 'fold' && d.action !== 'hide' && d.reason !== 'disclosed' && s.discoverBadges && view?.tier && isActive(s, now) && key !== viewer) {
      put(tierBadge(view, t, (at, mode) => openCard(at, view, ref.handle, t, act, mode)), (el) => dom.placeAfterId(post, el));
    }
    if (d.action === 'fold') {
      const shown = d.reason !== 'disclosed' && view && view.by !== 'user' ? conclusionLabel(view, t).main : label;
      const reveal = () => { revealed.add(ref.id); dirty.add(post); draw(); };
      const bar = foldBar(t, shown, cls, ref.handle, why, brief, {
        peek: reveal,
        // 先展开再点菜单：藏着的按钮打不开菜单
        block: d.reason === 'account' && s.accountAction === 'block' ? () => { reveal(); setTimeout(() => void dom.blockByMenu(post, ref.handle).then((ok) => { if (!ok) toast(t.blockFailed); }), 300); } : null,
      });
      holder.append(bar);
      hosts.push(bar);
    }
    if (d.action === 'fold' || d.action === 'hide') holder.setAttribute('data-xaf', d.action);

    for (const q of dom.quotesIn(post)) {
      const qv = views.get(q.handle.toLowerCase()) ?? null;
      const text = s.onlyWithImages && q.id !== null && facts.get(q.id)?.images === false;
      if (!text && hideQuote(qv, s, now)) q.el.setAttribute('data-xaf', 'hide');
      else q.el.removeAttribute('data-xaf');
    }
  }
  const actionsFor = (handle: string): CardActions => ({
    load: () => call('getUser', handle),
    set: (id, c) => call('setOverride', [id], c),
    trust: (id, on) => call('setTrusted', id, on),
    reanalyze: (id) => call('reanalyze', id),
    checkPixiv: (id) => call('checkPixiv', id),
    collectMore: (id) => call('collectMore', id),
    deepAnalyze: (id) => call('deepAnalyze', id),
  });
  // ---- 深入分析的进度 ----
  /** goal 是后台报来的进度；shown 是画面上的，只会一点点靠过去，不跳 */
  interface Deep { step: DeepStep; goal: number; shown: number; at: number; seen: number; end: (() => void) | null }
  const deeps = new Map<string, Deep>();
  const TICK = 200;
  let ticking: ReturnType<typeof setInterval> | undefined;
  /** 每一步自己能走到哪、大概要多久。后台没消息时也慢慢往前挪，但不越过这一步的上限 */
  const CREEP: Partial<Record<DeepStep, [cap: number, tau: number]>> = { queue: [5, 20_000], collect: [63, 12_000], circle: [71, 4000], pixiv: [79, 4000], model: [97, 9000] };
  function advance(d: Deep) {
    const [cap, tau] = CREEP[d.step] ?? [d.goal, 1];
    const guess = d.step === 'done' ? 100 : Math.max(d.goal, Math.min(cap, d.goal + (cap - d.goal) * (1 - Math.exp(-(Date.now() - d.at) / tau))));
    const gap = guess - d.shown;
    if (gap > 0) d.shown = Math.min(guess, d.shown + (d.step === 'done' ? Math.min(4, Math.max(1, gap * 0.2)) : Math.min(1.2, Math.max(0.05, gap * 0.12))));
  }
  const deepState = (d: Deep) => ({ label: pageText(settings!.language).deepSteps[d.step], pct: Math.floor(d.shown + 0.001) });
  function tickDeep() {
    for (const [k, d] of deeps) {
      advance(d);
      if (d.end && d.shown >= 100) { const end = d.end; d.end = null; setTimeout(end, 350); }
      // 后台中途没了：撤掉，不留一个永远不动的进度条
      else if (d.step !== 'done' && d.step !== 'queue' && Date.now() - d.seen > 60_000) { deeps.delete(k); epoch++; redrawAll(); toast(`@${k}：${pageText(settings!.language).deepLost}`); }
    }
    for (const el of document.querySelectorAll<HTMLElement>('[data-xaf-ui="deep"]')) { const d = deeps.get(el.dataset.for ?? ''); if (d) setDeep(el, deepState(d)); }
    if (!deeps.size) { clearInterval(ticking); ticking = undefined; }
  }
  const progressFor = (key: string) => {
    const el = deepBadge(deepState(deeps.get(key)!), () => { if (deeps.get(key)?.step === 'covered') void call('showCollector').catch(() => {}); });
    el.dataset.for = key;
    return el;
  };
  function onDeep(m: Extract<PageEvent, { type: 'deep' }>) {
    const key = m.handle.toLowerCase(), old = deeps.get(key), now = Date.now();
    const d: Deep = { step: m.step, goal: Math.max(m.pct, old?.goal ?? 0), shown: old?.shown ?? 0, at: old?.step === m.step && old.goal >= m.pct ? old.at : now, seen: now, end: null };
    if (m.step === 'done') d.end = () => {
      deeps.delete(key); epoch++; redrawAll();
      const v = views.get(key), t = pageText(settings!.language);
      toast(`@${m.handle}：${m.note ? t.say(m.note) : (v && v.classification !== 'unknown' ? conclusionLabel(v, t).main : t.deepStill)}`);
    };
    deeps.set(key, d);
    ticking ??= setInterval(tickDeep, TICK);
    if (!old) { epoch++; redrawAll(); }
  }
  /** 自动浮出的窗口被关掉后，同一页不再弹 */
  const dismissed = new Set<string>();
  /** 详情页和主页共用：@id 后面接标签，选了"详细"再在页面右侧自动浮出完整内容 */
  function head(c: Conclusion, place: (el: Element) => void, s: PageSettings, t: PageText, act: CardActions, put: (el: Element, how: (el: Element) => void) => void) {
    put(chip(c, s.detailDisplay !== 'minimal', t, act), place);
    const here = `${location.pathname}|${c.handle}`;
    if (!collecting && s.detailDisplay === 'detailed' && c.view && !dismissed.has(here)) openCard(null, c.view, c.handle, t, act, 'docked', () => dismissed.add(here));
  }

  // ---- 主页简介旁 ----
  let profile: { sig: string; hosts: Element[]; tries: number } | null = null;
  let visited: string | null = null;
  function paintProfile() {
    const s = settings;
    if (!s || stopped) return;
    const key = dom.profilePage();
    if (key !== visited) { visited = key; if (key && key !== viewer && isActive(s, Date.now())) void send({ type: 'visit', handle: key }); }
    const drop = () => { profile?.hosts.forEach((x) => x.remove()); profile = null; };
    if (!key || key === viewer || !isActive(s, Date.now())) { drop(); return; }
    const sig = `${key}|${epoch}|${viewSig(views.get(key) ?? null)}`;
    const same = profile?.sig === sig;
    if (same && (profile!.hosts.every((x) => x.isConnected) || profile!.tries >= MAX_REDRAW)) return;
    const at = dom.profileIdRow(key);
    if (!at) return;
    const view = views.get(key) ?? null;
    if (!view) {
      if (Date.now() - (asked.get(key) ?? 0) > 5000) { asked.set(key, Date.now()); void send<ViewsReply>({ type: 'views', viewer, handles: [key] }).then((r) => r && accept(r.views)); }
      if (!waits(key, null)) { drop(); return; }
      if (profile?.sig === `${key}|wait` && profile.hosts[0]?.isConnected) return;
      drop();
      const el = waitBadge(pageText(s.language).judging);
      at.append(el);
      profile = { sig: `${key}|wait`, hosts: [el], tries: 0 };
      return;
    }
    const tries = same ? profile!.tries + 1 : 0;
    drop();
    // 极简模式下，没有风险就不打扰
    if (s.detailDisplay === 'minimal' && !['ai', 'suspected_ai', 'mixed'].includes(view.classification)) { profile = { sig, hosts: [], tries }; return; }
    const t = pageText(s.language);
    const hosts: Element[] = [];
    if (deeps.has(key)) { const el = progressFor(key); at.append(el); profile = { sig, hosts: [el], tries }; return; }
    head({ label: t.classes[view.classification], cls: view.classification, reasons: view.by === 'user' ? [t.byUser] : view.reasons, brief: view.by === 'user' ? t.byUser : view.brief, handle: view.handle, view },
      (el) => at.append(el), s, t, actionsFor(view.handle), (el, how) => { how(el); if (el.isConnected) hosts.push(el); });
    profile = { sig, hosts, tries };
  }
  const checkProfile = debounce(paintProfile, 150);

  function clear(post: HTMLElement, holder: HTMLElement) {
    holder.removeAttribute('data-xaf');
    post.removeAttribute('data-xaf');
    for (const root of new Set([post, holder])) root.querySelectorAll('[data-xaf-ui]').forEach((n) => n.remove());
  }

  // ---- 监听页面 ----
  const ours = (n: Node) => n instanceof Element && n.hasAttribute('data-xaf-ui');
  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes') { if (r.target instanceof HTMLElement && dom.isPost(r.target)) dirty.add(r.target); continue; }
      for (const n of r.addedNodes) if (n instanceof Element && !ours(n)) for (const p of dom.postsIn(n)) dirty.add(p);
      for (const n of r.removedNodes) if (n instanceof Element && r.target instanceof Element && r.target.isConnected && (ours(n) || n.querySelector('[data-xaf-ui]'))) for (const p of dom.postsIn(r.target)) dirty.add(p);
    }
    if (dirty.size) draw();
    if (location.pathname !== path) navigate();
    else checkProfile();
  });
  let path = location.pathname;
  function navigate() {
    path = location.pathname;
    page = { scanned: new Set(), marked: new Set(), hidden: new Set() };
    revealed.clear();
    closeOpenCard();
    const now = dom.viewerHandle();
    if (now && now !== viewer) { viewer = now; views.clear(); asked.clear(); epoch++; }
    redrawAll();
  }
  function stop() {
    stopped = true;
    undo.forEach((f) => f());
    clearTimeout(resume); clearInterval(ticking);
    observer.disconnect(); closeOpenCard(); profile?.hosts.forEach((x) => x.remove()); for (const p of dom.postsIn(document.body)) clear(p, dom.holderOf(p));
    // 引用框上的隐藏标记、样式表和小窗口的提示条也要撤，否则内容会一直看不见
    document.querySelectorAll('[data-xaf]').forEach((x) => x.removeAttribute('data-xaf'));
    document.querySelectorAll('[data-xaf-ui]').forEach((x) => x.remove());
  }

  function apply(s: PageSettings) {
    // 刚打开自动核对时，当前主页也要补查
    if (settings && !settings.pixivAuto && s.pixivAuto) visited = null;
    if (settings && settings.detailDisplay !== s.detailDisplay) { dismissed.clear(); closeOpenCard(); }
    if (settings && (settings.hoverCard !== s.hoverCard || settings.clickCard !== s.clickCard)) closeOpenCard();
    setCardLevels(s.hoverCard, s.clickCard);
    settings = s;
    epoch++;
    emit(EV.config, { diagnostics: s.diagnostics });
    redrawAll();
    clearTimeout(resume);
    // 暂停到点自动恢复
    if (s.pausedUntil > Date.now()) resume = setTimeout(() => { epoch++; redrawAll(); }, Math.min(s.pausedUntil - Date.now() + 200, 2 ** 31 - 1));
  }
  let resume: ReturnType<typeof setTimeout> | undefined;
  const onMessage = (msg: PageEvent, _s: chrome.runtime.MessageSender, reply: (r: PageStats) => void) => {
    if (msg.type === 'page-stats') reply({ scanned: page.scanned.size, marked: page.marked.size, hidden: page.hidden.size });
    else if (msg.type === 'collect') { const t = pageText(settings?.language ?? 'zh-CN'); setProgress(msg.handle, msg.end ? t.collected(msg.n, msg.end) : t.collecting(msg.n), !msg.end); }
    else if (msg.type === 'deep') onDeep(msg);
    else if (msg.type === 'reread') { if (dom.profileHandle() === msg.handle) location.reload(); }
    else if (msg.type === 'changed') {
      if (msg.handles) msg.handles.forEach((x) => asked.delete(x)); else asked.clear();
      if (msg.settings) apply(msg.settings);
      if (msg.handles) { if (msg.handles.length) void send<ViewsReply>({ type: 'views', viewer, handles: msg.handles.slice(0, 500) }).then((r) => r && accept(r.views)); }
      // 全部都变了（改阈值、清空数据等）：只问眼前这些人，其余的丢掉，再见到时重新问
      else {
        const here = [...new Set([...dom.postsIn(document.body).flatMap((p) => [dom.refOf(p)?.handle, ...dom.quotesIn(p).map((q) => q.handle)]), dom.profileHandle()].flatMap((x) => (x ? [x.toLowerCase()] : [])))];
        void send<ViewsReply>({ type: 'views', viewer, handles: here.slice(0, 500) }).then((r) => {
          if (!r) return;
          const kept = new Set(r.views.map((v) => v.handle.toLowerCase()));
          for (const k of [...views.keys()]) if (!kept.has(k)) views.delete(k);
          accept(r.views); epoch++; redrawAll();
        });
      }
    }
  };
  chrome.runtime.onMessage.addListener(onMessage);
  // 扩展已停用时连这个接口都没了
  undo.push(() => { try { chrome.runtime.onMessage.removeListener(onMessage); } catch { /* 已失效 */ } });

  emit(EV.ready);
  undo.push(listen(EV.hello, () => { emit(EV.ready); if (settings) emit(EV.config, { diagnostics: settings.diagnostics }); }));
  const begin = async () => {
    if (stopped) return;
    document.head.append(h('style', { 'data-xaf-ui': 'style' }, PAGE_CSS));
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-href'] });
    viewer = dom.viewerHandle();
    const s = await send<PageSettings>({ type: 'boot' });
    if (s) apply(s);
    if (collecting) void collect();
  };
  /** 小窗口里慢慢往下翻。没有新内容就停，不去点“重试” */
  async function collect() {
    const report = (end: CollectEnd | null, retrying = false) => send<{ ok: boolean; limit?: number; following?: boolean; enough?: boolean }>({ type: 'collect', n: facts.size, end, hidden: document.hidden, retrying });
    const first = await report(null);
    if (!first?.ok) { collecting = false; return; }
    const enough = first.limit ?? 400;
    document.documentElement.append(collectBar(pageText(settings?.language ?? 'zh-CN').collectBar));
    // 作品是从接口响应里读的，不用一屏屏看，直接翻到底触发下一页，一到就接着翻。两次之间至少隔一会儿，太猛 X 会停止加载
    const GAP = 1000, PATIENCE = 3000, MAX_LOADS = 40, MAX_COVERED = 16;
    const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const mark = () => `${facts.size}|${document.scrollingElement!.scrollHeight}`;
    const until = async (before: string, max: number) => { const t0 = Date.now(); while (Date.now() - t0 < max && mark() === before && !dom.retryButton()) await nap(80); };
    if (first.following) {
      // 关注者列表看第一页就够
      const w0 = Date.now();
      while (!gotList && Date.now() - w0 < 3500 && !dom.retryButton()) await nap(80);
      if (!gotList && dom.retryButton()) { await report('error'); return; }
      await nap(300);
      await report('bottom');
      return;
    }
    const t0 = Date.now();
    while (!facts.size && Date.now() - t0 < 6000 && !document.hidden && !dom.retryButton()) await nap(80);
    if (await dom.pickPhotos()) { const had = facts.size, t1 = Date.now(); while (facts.size === had && Date.now() - t1 < 4000 && !dom.retryButton()) await nap(80); }
    let retried = false;
    let idle = 0, covered = 0;
    for (let i = 0; i < MAX_LOADS && facts.size < enough;) {
      if (document.hidden) {
        // 被挡住也要汇报，否则原来的页面看着像卡死
        if (++covered >= MAX_COVERED) { await report('covered'); return; }
        if (!(await report(null))?.ok) return;
        await nap(1200);
        continue;
      }
      covered = 0;
      if (dom.retryButton()) {
        // X 不给内容了。歇一会儿重试一次，再不行就用已读到的，不反复去点
        if (retried) { await report('error'); return; }
        retried = true;
        for (let k = 0; k < 4; k++) { if (!(await report(null, true))?.ok) return; await nap(2000); }
        const was = facts.size, b = Date.now();
        dom.retryButton()?.click();
        await nap(500);
        while (facts.size === was && Date.now() - b < 5000 && !dom.retryButton()) await nap(100);
        if (facts.size === was) { await report('error'); return; }
        continue;
      }
      i++;
      const had = facts.size, before = mark(), began = Date.now();
      // 上次没动静时先往回挪一点再到底，X 有时要重新经过底部才肯加载
      if (idle) { scrollBy({ top: -600, behavior: 'smooth' }); await nap(400); }
      scrollTo({ top: document.scrollingElement!.scrollHeight, behavior: 'smooth' });
      await until(before, PATIENCE);
      // 加载得慢就跟着放慢
      const pace = Math.max(GAP, (Date.now() - began) * 1.5);
      idle = facts.size > had || mark() !== before ? 0 : idle + 1;
      if (dom.retryButton()) continue;
      if (idle >= 2) { await report(facts.size ? 'bottom' : 'empty'); return; }
      const r = await report(null);
      if (!r?.ok) return;
      if (r.enough) break;
      // 等滚动停稳再翻下一页
      for (let y = -1; y !== scrollY && Date.now() - began < 5000;) { y = scrollY; await nap(150); }
      await nap(Math.max(0, pace - (Date.now() - began)));
    }
    await report('limit');
  }
  if (document.body) void begin(); else document.addEventListener('DOMContentLoaded', () => void begin(), { once: true });
  return stop;
}

function debounce(fn: () => void, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined;
  return () => { t ??= setTimeout(() => { t = undefined; fn(); }, ms); };
}
/** 合并到下一帧；标签页在后台时 rAF 不触发，用定时器兜底 */
function frame(fn: () => void) {
  let on = false;
  return () => {
    if (on) return;
    on = true;
    const go = () => { if (on) { on = false; fn(); } };
    requestAnimationFrame(go);
    setTimeout(go, 200);
  };
}
