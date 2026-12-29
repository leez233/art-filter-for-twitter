import type { ApiMethod, AppApi, ListImport, PageStats, TrustedArtist } from '@/app/api';
import { createAiService, wantsModel, type AiService } from '@/ai';
import { BUILTIN_RULES, ENGINE_VERSION, matchCustomRule } from '@/core/detect';
import { customRuleSchema, type Settings } from '@/core/settings';
import { sanitizeBatch } from '@/core/parse/sanitize';
import { CLASSES, type Dossier, type Verdict } from '@/core/types';
import { loadDossiers } from '@/db/dossier';
import { ingest } from '@/db/ingest';
import { cleanup, exportData, importData, resetUser } from '@/db/maintain';
import type { AppDb } from '@/db/schema';
import type { DeepStep, PageEvent, PageRequest, ViewsReply } from '@/page/protocol';
import { exportAccuracyStats, getAccuracyStats } from './accuracy';
import { estimate, resolveTarget } from './batch';
import { readFans, readKnown } from './fans';
import { createCollector } from './collect';
import * as diag from './diagnostics';
import { findUserId, recompute, userDetail, viewsFor } from './engine';
import { checkPixiv as fetchPixiv, PIXIV_ORIGIN, pixivIdOf } from './pixiv';
import { clearAutoTrust, sweepTrust, syncTrust } from './trust';
import { overview, queryUsers } from './query';
import { getSettings, saveSettings, toPageSettings } from './settings';

const VIEWER_KEY = 'xaf-viewer', SWEPT_KEY = 'xaf-trust-swept';
export const AI_ALARM = 'ai', DAILY_ALARM = 'daily';
/** 导入时还不知道数字 ID 的条目，在名单里用这个范围名显示 */
const PENDING = '?';
const isViewer = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9_]{1,15}$/.test(v);

export function createService(db: AppDb) {
  let viewer: string | null | undefined;
  const currentViewer = async () => (viewer === undefined ? (viewer = ((await chrome.storage.local.get(VIEWER_KEY))[VIEWER_KEY] as string | undefined) ?? null) : viewer);
  async function rememberViewer(v: unknown) {
    if (isViewer(v) && v !== (await currentViewer())) { viewer = v; await chrome.storage.local.set({ [VIEWER_KEY]: v }); }
    return currentViewer();
  }
  /** 写入排队执行，多标签页同时送来的数据不会互相覆盖 */
  let tail: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => { const p = tail.then(fn, fn); tail = p.catch(() => {}); return p; };

  async function broadcast(msg: PageEvent) {
    for (const tab of await chrome.tabs.query({})) if (tab.id !== undefined) chrome.tabs.sendMessage(tab.id, msg).catch(() => { /* 这个标签页不是 X */ });
  }
  async function notify(ids: string[]) {
    const users = await db.users.bulkGet(ids);
    await broadcast({ type: 'changed', handles: users.flatMap((u) => (u ? [u.handleLower] : [])), settings: null });
  }

  /** 重算结论，并让自动可信名单跟上。名单变了，被那些人关注、转发过的人再算一次；到此为止，不会一层层传下去 */
  async function judge(ids: string[]) {
    const [v, s, now] = [await currentViewer(), await getSettings(), Date.now()];
    const done = await recompute(db, ids, v, s, now);
    if (s.autoTrust) {
      const more = await syncTrust(db, done, v, now);
      if (more.length) { await recompute(db, more, v, s, now); if (more.length <= 500) await notify(more); }
    }
    return done;
  }
  let changeTimer: ReturnType<typeof setTimeout> | undefined;
  /** 不能在 serial 里等：命中缓存时会再次排队写结果，自己等自己，整个后台就卡死了 */
  const later = (r: { verdict: Verdict; dossier: Dossier }, priority = 0) => void ai.maybeEnqueue(r.verdict, r.dossier, priority).then(runAi).catch(() => {});
  const ai: AiService = createAiService({
    db, getSettings,
    loadDossier: async (id) => (await loadDossiers(db, [id], await currentViewer(), Date.now())).get(id) ?? null,
    onResult: (id, model) => serial(async () => {
      await db.users.update(id, { model });
      const [r] = await judge([id]);
      await notify([id]);
      if (r) later(r);
    }),
    // 一批任务会连着触发很多次，合并成一次
    onChange: () => { changeTimer ??= setTimeout(() => { changeTimer = undefined; void schedule(); void showLimit(); }, 250); },
    onSettled: (id) => { void notify([id]).catch(() => {}); if (deep.get(id)?.asked) void finishDeep(id, null); },
  });
  /** 到每日上限时，工具栏图标上加一个小点，平时什么都不显示 */
  async function showLimit() {
    const { requests, limit } = await ai.today();
    const reached = (await getSettings()).ai.mode !== 'off' && limit > 0 && requests >= limit;
    await chrome.action.setBadgeBackgroundColor({ color: '#c4242d' });
    await chrome.action.setBadgeText({ text: reached ? '•' : '' });
    await chrome.action.setTitle({ title: reached ? `Art Filter for Twitter：今日 AI 请求已到上限（${requests} / ${limit}）` : 'Art Filter for Twitter' });
  }
  async function schedule() {
    const at = await ai.nextWakeAt();
    if (at === null) await chrome.alarms.clear(AI_ALARM);
    else await chrome.alarms.create(AI_ALARM, { when: Math.max(at, Date.now() + 1000) });
  }
  const runAi = () => ai.run().then(() => Promise.all([schedule(), showLimit()]), (e: unknown) => console.warn('[Art Filter for Twitter] AI 队列', e instanceof Error ? e.message : ''));

  async function refresh(ids: string[]) {
    const r = await judge(ids);
    if (ids.length <= 500) await notify(ids); else await broadcast({ type: 'changed', handles: null, settings: null });
    return r.length;
  }
  const collector = createCollector((id) => serial(async () => {
    const s = await getSettings();
    const [r] = await judge([id]);
    if (r && !deep.has(id) && (s.ai.mode === 'uncertain' || s.ai.mode === 'all')) later(r, 8);
    await notify([id]);
  }));

  // ---- 深入分析：多抓作品 → 核对 Pixiv → 模型重新分析。一次抓一个人，其余排队 ----
  interface Deep { handle: string; tab: chrome.tabs.Tab | undefined; asked: boolean; /** 没抓够的原因 */ short: string | null }
  const deep = new Map<string, Deep>();
  const deepQueue: string[] = [];
  let deepRunning = false;
  const tellDeep = (id: string, step: DeepStep, pct: number, note: string | null = null) => {
    const d = deep.get(id);
    if (d?.tab?.id !== undefined) chrome.tabs.sendMessage<PageEvent>(d.tab.id, { type: 'deep', handle: d.handle, step, pct: Math.round(pct), note }).catch(() => { /* 页面已经关了 */ });
  };
  /** 不靠模型、只凭规则就有明确结论 */
  async function settled(id: string) {
    const v = await db.verdicts.get(id);
    return !!v && v.by !== 'user' && ['ai', 'human'].includes(v.classification) && v.by === 'rules';
  }
  async function finishDeep(id: string, note: string | null) {
    if (!deep.has(id)) return;
    if (!note) { const t = (await db.ai_tasks.where('userId').equals(id).sortBy('updatedAt')).at(-1); if (deep.get(id)?.asked && t?.error && t.status !== 'done') note = t.error; }
    await refresh([id]).catch(() => {});
    // 有结论就报结论；没结论又没抓够，说清楚是因为没抓够
    const short = deep.get(id)?.short ?? null;
    if (short && (await db.verdicts.get(id))?.classification === 'unknown') note = note ? `${short}；${note}` : short;
    tellDeep(id, 'done', 100, note);
    deep.delete(id);
  }
  async function runDeep() {
    if (deepRunning) return;
    deepRunning = true;
    try {
      for (let id = deepQueue.shift(); id; id = deepQueue.shift()) {
        const d = deep.get(id);
        if (!d) continue;
        try {
          await collector.idle();
          const u = await db.users.get(id);
          // 默认 60 条：尺寸、频率这些足够判断，少翻也少给账号添风险。用户可以自己调
          const { deepPosts, deepFollowers } = await getSettings();
          const goal = Math.min(deepPosts, Math.max(20, u?.media ?? deepPosts)), began = Date.now();
          tellDeep(id, 'collect', 5);
          // 有的人图少、有的人加载慢，数量和时间取走得快的那个估
          const uid = id;
          const end = await collector.start(id, d.handle, d.tab, (n, hidden, following, retrying) => tellDeep(uid, retrying ? 'wait' : hidden ? 'covered' : following ? 'circle' : 'collect', following ? 66 : 5 + 58 * Math.min(1, Math.max(n / goal, (Date.now() - began) / (deepPosts * 250)))), deepPosts, deepFollowers).then((x) => x.done);
          if (end === 'error') d.short = 'X 报错、停止加载了，只用已读到的作品分析。约 10 分钟后可以再试';
        } catch (e) { d.short = e instanceof Error ? e.message : null; /* 抓不了也接着分析手头的 */ }
        const [u, s] = [await db.users.get(id), await getSettings()];
        const pid = u && pixivIdOf(u);
        if (pid && s.pixiv && !(u.pixiv?.id === pid && Date.now() - u.pixiv.at < PIXIV_FRESH) && (await chrome.permissions.contains({ origins: [PIXIV_ORIGIN] }))) {
          tellDeep(id, 'pixiv', 74);
          try { const pixiv = await fetchPixiv(pid, Date.now()); const uid = id; await serial(() => db.users.update(uid, { pixiv })); } catch (e) { pixivFailed.set(id, e instanceof Error ? e.message : '没有成功'); }
        }
        // 规则已能定论的，不再花钱问模型
        await refresh([id]);
        if (await settled(id)) { await finishDeep(id, null); continue; }
        tellDeep(id, 'model', 80);
        d.asked = true;
        const r = await methods('global').reanalyze(id).catch((e: unknown) => ({ modelSkipped: e instanceof Error ? e.message : '没有成功' }));
        // 沿用了一个正在等额度的旧任务时，不会再有完成通知，直接收尾
        const task = (await db.ai_tasks.where('userId').equals(id).sortBy('updatedAt')).at(-1);
        if (r.modelSkipped || (task && task.error && task.status !== 'running' && task.status !== 'done')) await finishDeep(id, r.modelSkipped);
      }
    } finally { deepRunning = false; }
  }

  /** 自动核对 Pixiv：只查正在看、结论还不确定、没查过的人。出错就歇十分钟 */
  const PIXIV_FRESH = 30 * 864e5;
  const pixivBusy = new Set<string>();
  let pixivRest = 0;
  /** 上次自动核对为什么没成功，浮窗里要说明 */
  const pixivFailed = new Map<string, string>();
  async function autoPixiv(handle: string, s: Settings) {
    if (!s.enabled || s.pausedUntil > Date.now() || !s.pixiv || !s.pixivAuto || Date.now() < pixivRest) return;
    const id = await findUserId(db, handle);
    if (!id || pixivBusy.has(id)) return;
    pixivBusy.add(id);
    try {
      const [u, v] = await Promise.all([db.users.get(id), db.verdicts.get(id)]);
      const pid = u && pixivIdOf(u);
      if (!pid || !v || v.by === 'user' || !['unknown', 'suspected_ai', 'mixed'].includes(v.classification)) return;
      if (u.pixiv?.id === pid && Date.now() - u.pixiv.at < PIXIV_FRESH) return;
      if (!(await chrome.permissions.contains({ origins: [PIXIV_ORIGIN] }))) return;
      const pixiv = await fetchPixiv(pid, Date.now());
      pixivFailed.delete(id);
      await serial(() => db.users.update(id, { pixiv }));
      await refresh([id]);
    } catch (e) {
      pixivRest = Date.now() + 6e5;
      pixivFailed.set(id, e instanceof Error ? e.message : '没有成功');
      await notify([id]);
    } finally { pixivBusy.delete(id); }
  }
  const autoAsked: number[] = [];
  const allIds = () => db.users.toCollection().primaryKeys();

  /** 整理一遍自动可信名单 */
  async function retrust(s: Settings) {
    const v = await currentViewer(), now = Date.now();
    const ids = s.autoTrust ? await sweepTrust(db, v, now) : await clearAutoTrust(db);
    if (ids.length) await recompute(db, ids, v, s, now);
  }
  let settingsTail: Promise<unknown> = Promise.resolve();
  async function applySettings(next: Settings, prev: Settings) {
    const saved = await saveSettings(next);
    const verdictsChange = JSON.stringify([prev.thresholds, prev.ruleWeights, prev.customRules]) !== JSON.stringify([saved.thresholds, saved.ruleWeights, saved.customRules]);
    if (verdictsChange) void serial(async () => { await recompute(db, await allIds(), await currentViewer(), saved, Date.now()); await broadcast({ type: 'changed', handles: null, settings: null }); });
    // 不等它：导入备份时这里已经在队列里，等自己会卡死
    if (prev.autoTrust !== saved.autoTrust) void serial(async () => { await retrust(saved); await broadcast({ type: 'changed', handles: null, settings: null }); });
    await broadcast({ type: 'changed', handles: null, settings: toPageSettings(saved) });
    if (JSON.stringify(prev.ai) !== JSON.stringify(saved.ai)) { await ai.syncKeys(); void runAi(); }
    return saved;
  }

  async function askModel(list: { verdict: Verdict; dossier: Dossier; priority: number }[], shown: string[]) {
    try {
      for (const d of list) await ai.maybeEnqueue(d.verdict, d.dossier, d.priority);
      void runAi();
    } finally { if (shown.length) await notify(shown); }
  }

  // ---- 页面脚本的请求 ----
  async function onPage(msg: PageRequest, tabId?: number): Promise<unknown> {
    if (msg.type === 'collect') {
      const r = await collector.report(tabId, Number(msg.n) || 0, msg.end, msg.hidden === true, msg.retrying === true);
      const id = collector.current();
      // 规则已经有把握，就不必再翻、也不必看关注者
      const enough = !!r && !msg.end && !!id && deep.has(id) && Number(msg.n) >= 20 && (await settled(id));
      if (enough) collector.skipRest();
      return { ok: r !== null, ...r, enough };
    }
    const s = await getSettings();
    if (msg.type === 'boot') return toPageSettings(s);
    if (msg.type === 'visit') { if (typeof msg.handle === 'string') void autoPixiv(msg.handle, s); return null; }
    const v = await rememberViewer(msg.viewer);
    if (msg.type === 'views') {
      if (!Array.isArray(msg.handles)) return { views: [] };
      const handles = msg.handles.filter((h) => typeof h === 'string').slice(0, 500);
      const users = await db.users.where('handleLower').anyOf(handles).sortBy('lastSeen');
      const latest = new Map(users.map((u) => [u.handleLower, u.id]));
      return { views: await viewsFor(db, [...latest.values()], v, s, Date.now()) } satisfies ViewsReply;
    }
    // 总开关关掉就不再记录；暂停只是暂时不显示，照常记。你自己点的“多抓一些”不受影响
    if (!s.enabled && !collector.current()) return { views: [] };
    return serial(async () => {
      const now = Date.now();
      const batches = (Array.isArray(msg.items) ? msg.items : []).slice(0, 60).flatMap((e) => { const b = sanitizeBatch(e?.batch); return b ? [{ b, e }] : []; });
      for (const { b, e } of batches) {
        await diag.record(b, e.parse, now);
        if (s.diagnostics && typeof e.sample === 'string') await diag.keepSample(e.sample);
      }
      if (!batches.length) return { views: [] };
      const r = await ingest(db, v, batches.map((x) => x.b), now);
      // 刚读到某人的关注者列表：算出其中有多少画师。“你认识的关注者”另算，不混在一起
      for (const { b } of batches) {
        if (!b.list || b.list.outgoing) continue;
        const owner = b.list.ownerId ?? (b.list.ownerHandle ? await findUserId(db, b.list.ownerHandle) : null);
        const u = owner ? await db.users.get(owner) : undefined;
        if (!u || u.handleLower === v) continue;
        if (b.list.known) {
          if (!v) continue;
          const known = await readKnown(db, v, [...new Set([...b.list.ids, ...(u.known?.viewer === v ? u.known.ids : [])])], now);
          if (u.known?.viewer !== v || known.ids.join() !== u.known.ids.join() || known.artists.join() !== u.known.artists.join()) { await db.users.update(u.id, { known }); r.changed.add(u.id); }
          continue;
        }
        // 新读到的排前面：名单满 300 位后，新的关注者也进得来，最早的被挤掉
        const fans = await readFans(db, [...new Set([...b.list.ids, ...(u.fans?.ids ?? [])])], now);
        if (fans && (fans.n !== u.fans?.n || fans.points !== u.fans.points || fans.ids.join() !== u.fans.ids.join() || !u.fans.who)) { await db.users.update(u.id, { fans }); r.changed.add(u.id); }
      }
      const done = await judge([...r.changed]);
      const visiting = typeof msg.visiting === 'string' ? msg.visiting : null;
      if (visiting) void autoPixiv(visiting, s);
      const views = await viewsFor(db, [...new Set([...r.seen, ...r.changed])], v, s, now);
      if (s.ai.mode === 'uncertain' || s.ai.mode === 'all') {
        // 时间线上只为这次发了图的人叫模型；正在看的人不限
        const drew = new Set(batches.flatMap(({ b }) => b.tweets.filter((t) => !t.isRetweet && t.media.some((m) => m.type === 'photo')).map((t) => t.authorId)));
        const rank = (d: (typeof done)[number]) => (d.dossier.user.handle.toLowerCase() === visiting ? 8 : 0);
        // 网页能塞假数据进来，所以自动问模型要有节制：一分钟最多 40 位，正在看的人不受限
        const t0 = Date.now(); while (autoAsked.length && t0 - autoAsked[0]! > 60_000) autoAsked.shift();
        let room = Math.max(0, 40 - autoAsked.length);
        const wanted = done.filter((d) => (!s.onlyWithImages || drew.has(d.dossier.user.id) || rank(d) > 0) && !d.dossier.override && !collector.busyWith(d.dossier.user.handle) && wantsModel(d.verdict, d.dossier, s.ai.mode, rank(d)));
        const ask = wanted.filter((d) => rank(d) > 0 || (room-- > 0 && autoAsked.push(t0) > 0));
        // 先把结论发回页面，排队放到后面做；第一次问模型的先标成“判断中”，排完再更正
        const first = new Set(ask.filter((d) => !d.dossier.model).map((d) => d.dossier.user.id));
        for (const x of views) if (first.has(x.userId)) x.pending = true;
        if (ask.length) void askModel(ask.map((d) => ({ ...d, priority: rank(d) })), [...first]);
      }
      return { views } satisfies ViewsReply;
    });
  }

  /** 连同被这些人关注、转发过的人 */
  const withFollowed = async (ids: string[]) => [...new Set([...ids, ...(await db.relationships.where('from').anyOf(ids).toArray()).map((e) => e.to)])];
  async function changeTrusted(id: string, on: boolean, note = '') {
    if (id.startsWith('@')) { if (!on) await db.pending_list.delete([id.slice(1), 'trusted']); return; }
    const u = await db.users.get(id);
    if (on) { await db.trusted_artists.put({ userId: id, handle: u?.handle ?? '', note, at: Date.now() }); await db.trust_skip.delete(id); }
    // 记下你不要的，免得又被自动加回来
    else { await db.trusted_artists.delete(id); await db.trust_skip.put({ userId: id, at: Date.now() }); }
    // 影响的是被此人关注、转发过的人
    await refresh(await withFollowed([id]));
  }
  async function importList({ target, text }: ListImport) {
    if (!['ai', 'human', 'trusted'].includes(target)) throw new Error('名单类型不对');
    const lines = String(text).slice(0, 2_000_000).split(/[\s,，;；]+/).filter(Boolean);
    const handles = [...new Set(lines.flatMap((l) => { const m = /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})(?:[/?#].*)?$/i.exec(l) ?? /^@?([A-Za-z0-9_]{1,15})$/.exec(l); return m ? [m[1]!.toLowerCase()] : []; }))];
    const now = Date.now();
    // 用户名可能换过主人，只取最近见到的
    const known = [...new Map((await db.users.where('handleLower').anyOf(handles).sortBy('lastSeen')).map((u) => [u.handleLower, u])).values()];
    const ids = known.map((u) => u.id), seen = new Set(known.map((u) => u.handleLower));
    const existed = target === 'trusted' ? (await db.trusted_artists.bulkGet(ids)).filter(Boolean).length : (await db.manual_overrides.bulkGet(ids.map((i) => ['global', i] as [string, string]))).filter(Boolean).length;
    if (target === 'trusted') await db.trusted_artists.bulkPut(known.map((u) => ({ userId: u.id, handle: u.handle, note: '导入', at: now }))).then(() => db.trust_skip.bulkDelete(ids));
    else await db.manual_overrides.bulkPut(known.map((u) => ({ scope: 'global', userId: u.id, handle: u.handle, classification: target, note: '导入', at: now })));
    // 先后导入两种名单时，以这次为准
    if (target !== 'trusted') await db.pending_list.bulkDelete(handles.map((h) => [h, target === 'ai' ? 'human' : 'ai'] as [string, string]));
    await db.pending_list.bulkPut(handles.filter((h) => !seen.has(h)).map((handleLower) => ({ handleLower, target, at: now })));
    if (ids.length) await refresh(target === 'trusted' ? await withFollowed(ids) : ids);
    return { added: handles.length - existed, updated: existed, skipped: lines.length - handles.length };
  }

  // ---- 界面调用 ----
  /** scope：来自页面时是当前登录账号，来自设置页时是全局 */
  const methods = (scope: string, tab?: chrome.tabs.Tab): AppApi => ({
    getSettings,
    // 排队执行：同时改两项时，后一次不能拿着旧设置把前一次盖掉
    patchSettings: (patch) => { const p = settingsTail.then(async () => { const prev = await getSettings(); return applySettings({ ...prev, ...patch }, prev); }); settingsTail = p.catch(() => {}); return p; },
    listBuiltinRules: async () => BUILTIN_RULES,
    async testRule(rule, sample) {
      const r = customRuleSchema.safeParse(rule);
      return r.success ? matchCustomRule(r.data, String(sample).slice(0, 5000)) : { matched: null, error: '规则填写不完整' };
    },
    getOverview: async () => overview(db, await ai.today()),
    async getPageStats() {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (tab?.id === undefined) return null;
      return chrome.tabs.sendMessage<PageEvent, PageStats>(tab.id, { type: 'page-stats' }).then((r) => r ?? null, () => null);
    },
    queryUsers: (q) => queryUsers(db, q),
    async getUser(key) {
      const id = await findUserId(db, String(key));
      if (!id) return null;
      const [s, d] = [await getSettings(), await userDetail(db, id, await currentViewer(), await getSettings(), Date.now())];
      return d && { ...d, pixivState: d.pixiv || !d.pixivId ? null : pixivBusy.has(id) ? '正在自动核对…' : pixivFailed.get(id) ?? (!s.pixiv ? '有链接，核对功能没开启' : !s.pixivAuto ? '有链接，自动核对没开启' : '有链接，还没核对') };
    },
    async setOverride(ids, classification, note = '') {
      if (!Array.isArray(ids) || (classification !== null && !CLASSES.includes(classification))) throw new Error('参数不对');
      const users = (await db.users.bulkGet(ids.map(String))).filter((u) => u !== undefined);
      await serial(async () => {
      await db.transaction('rw', db.manual_overrides, async () => {
        // 设置页是全局操作，连同各账号自己的指定一起替换；页面上只动当前账号的，撤销时连全局的一起撤
        if (classification === null || scope === 'global') await db.manual_overrides.where('userId').anyOf(users.map((u) => u.id)).filter((o) => scope === 'global' || o.scope === scope || o.scope === 'global').delete();
        if (classification !== null) await db.manual_overrides.bulkPut(users.map((u) => ({ scope, userId: u.id, handle: u.handle, classification, note: String(note).slice(0, 500), at: Date.now() })));
      });
      await refresh(users.map((u) => u.id));
      });
    },
    async listOverrides() {
      const [list, pending] = await Promise.all([db.manual_overrides.toArray(), db.pending_list.filter((p) => p.target !== 'trusted').toArray()]);
      return [...list, ...pending.map((p) => ({ scope: PENDING, userId: p.handleLower, handle: p.handleLower, classification: p.target === 'ai' ? ('ai' as const) : ('human' as const), note: '导入', at: p.at }))].sort((a, b) => b.at - a.at);
    },
    async removeOverride(sc, id) {
      if (sc === PENDING) { await db.pending_list.bulkDelete([[id, 'ai'], [id, 'human']]); return; }
      await serial(async () => { await db.manual_overrides.delete([sc, id]); await refresh([id]); });
    },
    recompute: (ids) => serial(async () => refresh(ids ?? (await allIds()))),
    async setTaste(id, liked) {
      if (liked === null) await db.taste.delete(String(id));
      else await db.taste.put({ userId: String(id), liked: liked === true, at: Date.now() });
    },
    // 排队：刚拨过开关时，等名单整理完再给
    listTrusted: () => serial(async () => {
      const [list, pending] = await Promise.all([db.trusted_artists.orderBy('at').reverse().toArray(), db.pending_list.filter((p) => p.target === 'trusted').toArray()]);
      const known = await Promise.all(list.map(async (t): Promise<TrustedArtist> => ({ ...t, followingKnown: await db.relationships.where('from').equals(t.userId).filter((e) => e.kind !== 'quote').count() })));
      return [...known, ...pending.map((p) => ({ userId: `@${p.handleLower}`, handle: p.handleLower, note: '还没遇到，遇到后生效', at: p.at, followingKnown: 0 }))];
    }),
    // 排队：正在入库的那批拿着旧名单，不能让它后写、把你刚改的盖掉
    setTrusted: (id, on, note) => serial(() => changeTrusted(String(id), on === true, note)),
    importList: (x) => serial(() => importList(x)),
    setApiKey: (id, key) => ai.setKey(id, key),
    hasApiKey: (id) => ai.hasKey(id),
    testAiProfile: (id) => ai.testProfile(id),
    listModels: (id) => ai.listModels(id),
    analyze: (id, kind) => ai.enqueue(id, kind === 'vision' ? 'vision' : 'text', { auto: false }),
    async resetUser(who) {
      const name = /(?:x|twitter)\.com\/(\w{1,15})/i.exec(String(who))?.[1] ?? String(who).trim();
      const uid = await findUserId(db, name);
      const u = uid && (await db.users.get(uid));
      if (!uid || !u) throw new Error('本机没有此人的记录');
      const running = (await db.ai_tasks.where('userId').equals(uid).toArray()).filter((t) => t.status === 'queued' || t.status === 'running').map((t) => t.id);
      if (running.length) await ai.cancel(running);
      pixivFailed.delete(uid);
      await serial(() => resetUser(db, uid));
      await broadcast({ type: 'reread', handle: u.handleLower });
      return u.handle;
    },
    async deepAnalyze(id) {
      const u = await db.users.get(String(id));
      if (!u) throw new Error('本机还没有此人的资料');
      if (deep.has(u.id)) return;
      deep.set(u.id, { handle: u.handle, tab, asked: false, short: null });
      deepQueue.push(u.id);
      tellDeep(u.id, 'queue', 1);
      void runDeep();
    },
    showCollector: () => collector.show(),
    async collectMore(id) {
      const u = await db.users.get(String(id));
      if (!u) throw new Error('本机还没有此人的资料');
      await collector.start(u.id, u.handle, tab);
    },
    async checkPixiv(id) {
      const uid = String(id);
      const u = await db.users.get(uid);
      if (!u) throw new Error('本机还没有此人的资料');
      if (!(await getSettings()).pixiv || !(await chrome.permissions.contains({ origins: [PIXIV_ORIGIN] }))) throw new Error('还没开启。请到插件设置页的“检测规则”里打开“核对 Pixiv 标注”');
      const pid = pixivIdOf(u) ?? u.pixiv?.id;
      if (!pid) throw new Error('没读到 Pixiv 链接。打开此人的主页后再试');
      // 十分钟内重复点，直接用刚才的结果
      const pixiv = u.pixiv?.id === pid && Date.now() - u.pixiv.at < 6e5 ? u.pixiv : await fetchPixiv(pid, Date.now());
      pixivFailed.delete(uid);
      await serial(() => db.users.update(uid, { pixiv }));
      await refresh([uid]);
      return pixiv;
    },
    async reanalyze(id) {
      const uid = String(id);
      if (!(await db.users.get(uid))) throw new Error('本机还没有此人的资料');
      // 先入队再重算：刷新出去的结果里就能看到"正在分析"
      let modelSkipped: string | null = null;
      const s = await getSettings();
      if (s.ai.mode === 'off') modelSkipped = '没有开启 AI，只按规则重算';
      else {
        // 看图的分析已包含全部文字资料，能看图就不再单独跑一次文字
        const vision = typeof (await ai.profileFor('vision')) !== 'string';
        const force = { auto: false, force: true, priority: 20 };
        try {
          await (vision ? ai.enqueue(uid, 'vision', force).catch(() => ai.enqueue(uid, 'text', force)) : ai.enqueue(uid, 'text', force));
        } catch (e) { modelSkipped = e instanceof Error ? e.message : '模型没有参与'; }
      }
      await refresh([uid]);
      return { modelSkipped };
    },
    estimateBatch: async (target, kind) => estimate(db, ai, target, kind === 'vision' ? 'vision' : 'text', await currentViewer(), Date.now()),
    analyzeBatch: async (target, kind, force) => {
      const { ids, matched } = await resolveTarget(db, target, await currentViewer());
      const r = await ai.enqueueMany(ids, kind === 'vision' ? 'vision' : 'text', force === true);
      return { ...r, skipped: r.skipped + matched - ids.length };
    },
    listTasks: () => ai.listTasks(),
    cancelTasks: (ids) => ai.cancel(ids),
    getAiUsage: (days) => ai.usage(days),
    exportData: async (opts) => exportData(db, await getSettings(), opts),
    importData: (json, mode) => serial(async () => {
      if (mode === 'replace') await ai.cancel();
      const { settings, ...r } = await importData(db, json, mode);
      if (settings) await applySettings(settings, await getSettings());
      await refresh(await allIds());
      return r;
    }),
    cleanup: () => serial(async () => cleanup(db, await getSettings(), Date.now())),
    wipe: () => serial(async () => {
      await ai.cancel();
      await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())));
      for (const p of (await getSettings()).ai.profiles) await ai.setKey(p.id, null);
      await diag.resetDiagnostics();
      viewer = null;
      await chrome.storage.local.remove([VIEWER_KEY, SWEPT_KEY]);
      // 已删除配置留下的密钥、暂停记录也一并清掉
      for (const area of [chrome.storage.local, chrome.storage.session]) { const left = Object.keys(await area.get(null)).filter((k) => k.startsWith('xaf-ai-')); if (left.length) await area.remove(left); }
      await broadcast({ type: 'changed', handles: null, settings: null });
    }),
    getDiagnostics: diag.getDiagnostics,
    resetDiagnostics: diag.resetDiagnostics,
    exportDebugSample: diag.exportSample,
    getAccuracyStats: async (opts) => getAccuracyStats(db, await currentViewer(), await getSettings(), opts),
    exportAccuracyStats: async (opts) => exportAccuracyStats(db, await currentViewer(), await getSettings(), opts),
  });

  async function onRpc(method: ApiMethod, args: unknown[], scope: string, tab?: chrome.tabs.Tab) {
    const fn = methods(scope, tab)[method] as ((...a: unknown[]) => Promise<unknown>) | undefined;
    if (!fn) throw new Error('没有这个操作');
    return fn(...args);
  }
  async function onAlarm(name: string) {
    // 闹钟是一次性的。先续上，慢模型跑到一半后台被关时才有人来接着做
    if (name === AI_ALARM) { const p = runAi(); await schedule(); await p; }
    if (name === DAILY_ALARM) await serial(async () => { const s = await getSettings(); await cleanup(db, s, Date.now()); if (s.autoTrust) await retrust(s); });
  }
  /** 规则升级后，旧结论在下次用到时重算；这里只负责启动时的收尾 */
  async function start() {
    if (!(await chrome.alarms.get(DAILY_ALARM))) await chrome.alarms.create(DAILY_ALARM, { delayInMinutes: 10, periodInMinutes: 1440 });
    // 升级后整理一次自动名单，从已有的结论里补齐
    const s = await getSettings();
    if (s.autoTrust && (await chrome.storage.local.get(SWEPT_KEY))[SWEPT_KEY] !== ENGINE_VERSION) {
      await serial(() => retrust(s));
      await chrome.storage.local.set({ [SWEPT_KEY]: ENGINE_VERSION });
    }
    await collector.closeOrphan();
    await runAi();
  }
  return { onTabClosed: collector.closed, onPage, onRpc, onAlarm, start, rememberViewer, engineVersion: ENGINE_VERSION };
}
