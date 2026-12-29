import type { AiTaskView, AiUsageDay } from '@/app/api';
import type { AiProfile, Settings } from '@/core/settings';
import type { Dossier, ModelResult, Verdict } from '@/core/types';
import type { AiTaskRecord, AppDb } from '@/db/schema';
import { createClient, type FetchLike, type Meter } from './client';
import { AiError, scrub } from './errors';
import { loadImages } from './images';
import { createKeyStore, type AiStorage } from './keys';
import { parseModelOutput } from './parse';
import { buildInput, buildMessages, digestSource, pickImages, PROMPT_VERSION, sha, type AiInput, type AiKind } from './prompt';
import { validateBaseUrl } from './url';

const DAY = 864e5;
const HOUR = 36e5;
const PAUSE_PREFIX = 'xaf-ai-pause:';
const MAX_AUTO_QUEUE = 500;
const KEEP_FINISHED = 7 * DAY;
/** 有任务在跑时的兜底唤醒：Service Worker 中途被杀也能接着处理 */
const WATCHDOG = 60_000;

export interface AiServiceDeps {
  db: AppDb;
  getSettings(): Promise<Settings>;
  loadDossier(userId: string): Promise<Dossier | null>;
  /** 只在拿到合格结果时调用；失败、超时、取消都不会调用 */
  onResult(userId: string, result: ModelResult): Promise<void>;
  onChange(): void;
  /** 某人的分析结束、失败或要等待，页面上的“分析中”该撤下了 */
  onSettled?(userId: string): void;
  fetch?: FetchLike;
  now?: () => number;
  storage?: AiStorage;
}
export interface EnqueueOptions { auto: boolean; priority?: number; force?: boolean }

export interface AiService {
  enqueue(userId: string, kind: AiKind, opts: EnqueueOptions): Promise<AiTaskView>;
  /** 批量入队，最后才启动一次队列 */
  enqueueMany(userIds: string[], kind: AiKind, force: boolean): Promise<{ queued: number; reused: number; skipped: number }>;
  /** 当前设置能不能做这种分析：配置，或不能的原因 */
  profileFor(kind: AiKind): Promise<AiProfile | string>;
  /** 只入队，不启动；调用方随后统一 run 一次。priority：正在看的人排在时间线上的人前面，没有 AI 迹象的未知也分析 */
  maybeEnqueue(verdict: Verdict, dossier: Dossier, priority?: number): Promise<void>;
  run(): Promise<void>;
  nextWakeAt(): Promise<number | null>;
  cancel(ids?: string[]): Promise<number>;
  listTasks(): Promise<AiTaskView[]>;
  usage(days: number): Promise<AiUsageDay[]>;
  today(): Promise<{ requests: number; tokens: number; limit: number }>;
  setKey(profileId: string, key: string | null): Promise<void>;
  hasKey(profileId: string): Promise<boolean>;
  deleteKey(profileId: string): Promise<void>;
  /** 设置变化后调用：按 keyStorage 搬移密钥，清掉已删除配置的密钥 */
  syncKeys(): Promise<void>;
  testProfile(profileId: string): Promise<{ ok: boolean; message: string; ms: number }>;
  listModels(profileId: string): Promise<string[]>;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const localDay = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const nextMidnight = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
};

const toView = (t: AiTaskRecord): AiTaskView => ({
  id: t.id, userId: t.userId, handle: t.handle, kind: t.kind, status: t.status,
  attempts: t.attempts, error: t.error, createdAt: t.createdAt, updatedAt: t.updatedAt,
});
const ownCount = (d: Dossier) => d.tweets.filter((t) => t.authorId === d.user.id && !t.isRetweet).length;
/** 旧任务没记条数，按主页第一屏的量算 */
const FIRST_PAGE = 20;
/** 比上次多一倍、且至少多 15 条，才值得再花一次钱。条数翻倍才触发，一个人一天最多几次 */
const grown = (before: number | undefined, seen: number) => { const b = before ?? FIRST_PAGE; return seen >= Math.max(b * 2, b + 15); };
const inFlight = (t: AiTaskRecord) => t.status === 'queued' || t.status === 'running';
const configPart = (dedupeKey: string) => dedupeKey.split('.').slice(0, -1).join('.');

/** 该用哪个配置；不能用时返回原因 */
function pickProfile(s: Settings, kind: AiKind): AiProfile | string {
  if (s.ai.mode === 'off') return 'AI 分析没有开启';
  if (kind === 'vision' && !s.ai.send.images) return '没有允许发送图片，请先在 AI 设置里开启';
  const id = kind === 'vision' ? s.ai.visionProfileId : s.ai.textProfileId;
  const p = s.ai.profiles.find((x) => x.id === id);
  if (!p) return kind === 'vision' ? '还没有选择看图用的 AI 配置' : '还没有选择 AI 配置';
  if (kind === 'vision' && !p.vision) return `配置“${p.name}”没有标明支持图片`;
  const url = validateBaseUrl(p.baseUrl);
  if (!url.ok) return url.error;
  if (!p.model.trim()) return `配置“${p.name}”没有填写模型名`;
  return p;
}

const ART_HINT = /illust|artist|\bart\b|draw|paint|sketch|commission|comms|skeb|pixiv|fanbox|patreon|イラスト|絵|描|画师|画師|绘|繪|插画|插畫|约稿|約稿|お仕事|그림|일러스트/i;
export function looksLikeArtist(d: Dossier): boolean {
  if (ART_HINT.test([d.user.bio, d.user.professional, d.user.website, ...d.user.links].filter(Boolean).join(' '))) return true;
  return d.tweets.filter((t) => t.authorId === d.user.id && !t.isRetweet && t.media.some((m) => m.type === 'photo')).length >= 3;
}

/** 自动模式下，这个结论还要不要问模型 */
export function wantsModel(v: Verdict, d: Dossier, mode: Settings['ai']['mode'], priority = 0): boolean {
  if (mode === 'all') return true;
  if (mode !== 'uncertain') return false;
  return v.classification === 'suspected_ai'
    || ((v.classification === 'unknown' || v.classification === 'mixed') && (priority > 0 || v.evidence.some((e) => e.side === 'ai' || e.code === 'bio.ai.topic')) && looksLikeArtist(d));
}

export function createAiService(deps: AiServiceDeps): AiService {
  const { db, getSettings } = deps;
  const now = deps.now ?? Date.now;
  const doFetch: FetchLike = deps.fetch ?? ((u, i) => globalThis.fetch(u, i));
  const storage: AiStorage = deps.storage ?? (chrome.storage as unknown as AiStorage);
  const keys = createKeyStore(storage);
  const client = createClient({ fetch: doFetch, now });

  /** 本次 worker 里正在跑的任务 */
  const active = new Map<string, { ctl: AbortController; profileId: string; done: Promise<void> }>();
  /** 被限流的配置在此之前不再发新请求 */
  const throttledUntil = new Map<string, number>();

  // ---- 暂停（密钥无效、欠费等），存在 session 里，worker 重启不会反复撞墙 ----
  const fingerprint = (p: AiProfile) => `${p.baseUrl}|${p.model}`;
  async function pausedReason(p: AiProfile): Promise<string | null> {
    const n = PAUSE_PREFIX + p.id;
    const v = (await storage.session.get(n))[n] as { reason: string; fp: string } | undefined;
    return v && v.fp === fingerprint(p) ? v.reason : null;
  }
  const pause = (p: AiProfile, reason: string) => storage.session.set({ [PAUSE_PREFIX + p.id]: { reason, fp: fingerprint(p) } });
  const unpause = (id: string) => storage.session.remove(PAUSE_PREFIX + id);

  // ---- 用量 ----
  const budgetText = (p: AiProfile, u: AiUsageDay) => p.dailyRequests > 0 && u.requests >= p.dailyRequests
    ? `今天已请求 ${u.requests} 次，到了你在插件里设的每日上限（不是账户余额不足）。可在“AI API”页调高，否则明天自动继续`
    : '今天的 Token 用量到了你在插件里设的每日上限（不是账户余额不足）。可在“AI API”页调高，否则明天自动继续';
  const overBudget = (p: AiProfile, u: AiUsageDay | undefined) =>
    !!u && ((p.dailyRequests > 0 && u.requests >= p.dailyRequests) || (p.dailyTokens > 0 && u.promptTokens + u.completionTokens >= p.dailyTokens));

  const meterFor = (p: AiProfile): Meter => async (est) => {
    const day = localDay(now());
    const at: [string, string] = [day, p.id];
    await db.transaction('rw', db.ai_usage, async () => {
      const u = await db.ai_usage.get(at);
      if (u && overBudget(p, u)) throw new AiError('budget', budgetText(p, u));
      await db.ai_usage.put({
        day, profileId: p.id, requests: (u?.requests ?? 0) + 1, promptTokens: (u?.promptTokens ?? 0) + est,
        cachedTokens: u?.cachedTokens ?? 0,
        // 输出先按上限预留，结束后换成实际值。否则同时发出去的几个请求都看不到彼此，会一起冲破上限
        completionTokens: (u?.completionTokens ?? 0) + p.maxTokens, errors: u?.errors ?? 0,
      });
    });
    return async (r) => {
      await db.transaction('rw', db.ai_usage, async () => {
        const u = await db.ai_usage.get(at);
        if (!u) return;
        await db.ai_usage.put({
          ...u, promptTokens: Math.max(0, u.promptTokens - est + r.promptTokens),
          cachedTokens: (u.cachedTokens ?? 0) + (r.cachedTokens ?? 0),
          completionTokens: Math.max(0, u.completionTokens - p.maxTokens + r.completionTokens), errors: u.errors + (r.error ? 1 : 0),
        });
      });
    };
  };

  // ---- 输入与缓存 ----
  async function prepare(s: Settings, p: AiProfile, kind: AiKind, d: Dossier): Promise<{ input: AiInput; urls: string[]; key: string }> {
    const input = buildInput(d, s.ai.send);
    const urls = kind === 'vision' ? pickImages(d, s.ai.maxImages, s.ai.imageSize) : [];
    const config = await sha(JSON.stringify([kind, p.id, p.baseUrl, p.model, PROMPT_VERSION, p.systemPrompt.trim()]));
    const imageOpts = kind === 'vision' ? `|${s.ai.imageMaxEdge}|${s.ai.imageQuality}` : '';
    return { input, urls, key: `${d.user.id}.${kind}.${config}.${await sha(digestSource(input, urls) + imageOpts)}` };
  }
  async function cached(days: number, key: string): Promise<ModelResult | null> {
    if (days <= 0) return null;
    const c = await db.ai_cache.get(key);
    return c && c.expiresAt > now() && c.createdAt + days * DAY > now() ? c.result : null;
  }

  // ---- 入队 ----
  /** 自动任务被跳过时返回 null */
  async function add(d: Dossier, kind: AiKind, { auto, priority, force = false }: EnqueueOptions, s: Settings, quiet = false): Promise<AiTaskView | null> {
    const p = pickProfile(s, kind);
    if (typeof p === 'string') throw new Error(p);
    const { input, urls, key } = await prepare(s, p, kind, d);
    if (kind === 'vision' && !urls.length) throw new Error('本机还没有见过此人的原创图片');
    // 自动分析至少要读到一条作品。只有简介就问，多半是白花钱
    if (auto && !input.tweets?.length && !urls.length && !d.tweets.some((x) => x.authorId === d.user.id && !x.isRetweet && x.media.length)) return null;
    if (!input.profile?.bio && !input.tweets?.length && !urls.length) {
      if (auto) return null;
      if (!input.stats) throw new Error('没有可以发送的资料，请检查 AI 设置里允许发送的内容');
    }
    if (!auto) await unpause(p.id);
    const hit = force ? null : await cached(s.ai.resultDays, key);
    if (auto && hit && d.model && d.model.at >= hit.at) return null;

    const t = now(), seen = ownCount(d);
    const out = await db.transaction('rw', db.ai_tasks, async () => {
      const mine = (await db.ai_tasks.where('userId').equals(d.user.id).toArray()).filter((x) => x.kind === kind);
      const running = mine.find(inFlight);
      if (running) {
        if (!auto && running.auto) {
          const patch = { auto: false, priority: Math.max(running.priority, priority ?? 10), updatedAt: t, ...(force && { force }) };
          await db.ai_tasks.update(running.id, patch);
          return { task: { ...running, ...patch }, fresh: false };
        }
        if ((priority ?? 0) > running.priority || (force && !running.force)) await db.ai_tasks.update(running.id, { priority: Math.max(running.priority, priority ?? 0), ...(force && { force }) });
        return { task: running, fresh: false };
      }
      if (auto) {
        // 刚分析过的不因为多看到几条推文就重跑；换了模型或提示词除外
        const recent = mine.some((x) => configPart(x.dedupeKey) === configPart(key) && (x.status === 'failed' ? t - x.updatedAt < 6 * HOUR : t - x.updatedAt < DAY && !(x.status === 'done' && grown(x.seen, seen))));
        if (recent) return null;
        if (!hit && (await db.ai_tasks.where('status').equals('queued').count()) >= MAX_AUTO_QUEUE) return null;
      }
      const task: AiTaskRecord = {
        id: crypto.randomUUID(), userId: d.user.id, handle: d.user.handle || null, kind, status: hit ? 'done' : 'queued', attempts: 0, error: null,
        createdAt: t, updatedAt: t, dedupeKey: key, profileId: p.id, priority: priority ?? (auto ? 0 : 10), notBefore: 0, auto, seen, ...(force && { force }),
      };
      await db.ai_tasks.add(task);
      return { task, fresh: true };
    });
    if (!out) return null;
    if (hit && out.fresh) await deps.onResult(d.user.id, hit);
    if (quiet) return toView(out.task);
    deps.onChange();
    if (inFlight(out.task)) void run().catch(() => {});
    return toView(out.task);
  }

  async function enqueue(userId: string, kind: AiKind, opts: EnqueueOptions): Promise<AiTaskView> {
    const s = await getSettings();
    const p = pickProfile(s, kind);
    if (typeof p === 'string') throw new Error(p);
    const d = await deps.loadDossier(userId);
    if (!d) throw new Error('本机还没有此人的资料');
    const v = await add(d, kind, opts, s);
    if (!v) throw new Error('最近已经分析过，或没有新的资料');
    return v;
  }

  async function enqueueMany(userIds: string[], kind: AiKind, force: boolean) {
    const s = await getSettings();
    const p = pickProfile(s, kind);
    if (typeof p === 'string') throw new Error(p);
    const r = { queued: 0, reused: 0, skipped: 0 };
    for (const id of userIds) {
      const d = await deps.loadDossier(id);
      if (!d || d.override) { r.skipped++; continue; }
      try {
        const t = await add(d, kind, { auto: false, priority: 5, force }, s, true);
        if (t?.status === 'done') r.reused++; else if (t) r.queued++; else r.skipped++;
      } catch { r.skipped++; /* 例如没见过此人的图 */ }
    }
    deps.onChange();
    void run().catch(() => {});
    return r;
  }

  async function maybeEnqueue(v: Verdict, d: Dossier, priority = 0): Promise<void> {
    const s = await getSettings();
    if (!s.enabled || s.pausedUntil > now() || (s.ai.mode !== 'uncertain' && s.ai.mode !== 'all')) return;
    if (d.override || v.by === 'user') return;
    if (!wantsModel(v, d, s.ai.mode, priority)) return;
    const kinds: AiKind[] = s.ai.imageAuto && d.model?.requiresVisualReview && !d.model.usedVision ? ['vision', 'text'] : ['text'];
    for (const kind of kinds) {
      if (typeof pickProfile(s, kind) === 'string') continue;
      try {
        if (await add(d, kind, { auto: true, priority }, s, true)) return;
      } catch { /* 自动分析条件不足时静默跳过 */ }
    }
  }

  // ---- 队列 ----
  async function patchTask(id: string, from: AiTaskRecord['status'], patch: Partial<AiTaskRecord>): Promise<boolean> {
    const ok = await db.transaction('rw', db.ai_tasks, async () => {
      const t = await db.ai_tasks.get(id);
      if (t?.status !== from) return false;
      await db.ai_tasks.put({ ...t, ...patch, updatedAt: now() });
      return true;
    });
    if (ok) deps.onChange();
    return ok;
  }

  let recovered = false;
  async function recover() {
    if (recovered) return;
    const s = await getSettings();
    const t = now();
    await db.transaction('rw', db.ai_tasks, async () => {
      for (const x of await db.ai_tasks.where('status').equals('running').toArray()) {
        if (active.has(x.id)) continue;
        const p = pickProfile(s, x.kind);
        const left = typeof p === 'string' || x.attempts <= p.retries;
        await db.ai_tasks.put({ ...x, status: left ? 'queued' : 'failed', error: left ? null : '浏览器中途关闭了后台，重试次数已用完', updatedAt: t });
      }
      await db.ai_tasks.where('updatedAt').below(t - KEEP_FINISHED).filter((x) => !inFlight(x)).delete();
    });
    await db.ai_cache.where('expiresAt').below(t).delete();
    await keys.sync(s);
    recovered = true;
  }

  /** 每个排队任务什么时候能跑；null 表示要等用户操作 */
  async function schedule(s: Settings, tasks: AiTaskRecord[]) {
    const t = now();
    const state = new Map<string, { at: number | null; reason: string | null }>();
    const profileState = async (p: AiProfile) => {
      let v = state.get(p.id);
      if (!v) {
        const paused = await pausedReason(p);
        const used = await db.ai_usage.get([localDay(t), p.id]);
        if (paused) v = { at: null, reason: `已暂停：${paused}` };
        else if (used && overBudget(p, used)) v = { at: nextMidnight(t), reason: budgetText(p, used) };
        else v = { at: throttledUntil.get(p.id) ?? 0, reason: null };
        state.set(p.id, v);
      }
      return v;
    };
    const out: { task: AiTaskRecord; profile: AiProfile | null; at: number | null; reason: string | null }[] = [];
    for (const task of tasks) {
      const p = pickProfile(s, task.kind);
      if (typeof p === 'string') {
        out.push({ task, profile: null, at: null, reason: p });
        continue;
      }
      const ps = await profileState(p);
      let at = ps.at === null ? null : Math.max(ps.at, task.notBefore);
      if (task.auto && at !== null) at = s.enabled ? Math.max(at, s.pausedUntil) : null;
      out.push({ task, profile: p, at, reason: ps.reason });
    }
    // 自动任务里刚看到的先做：先来后到的话，屏幕上的人要等划过去的人全部做完
    return out.sort((a, b) => b.task.priority - a.task.priority || (a.task.auto && b.task.auto ? b.task.createdAt - a.task.createdAt : a.task.createdAt - b.task.createdAt));
  }

  const queued = () => db.ai_tasks.where('status').equals('queued').toArray();

  async function startReady() {
    const s = await getSettings();
    if (s.ai.mode === 'off') {
      await cancel();
      return;
    }
    for (const { task, profile, at, reason } of await schedule(s, await queued())) {
      if (task.auto && s.ai.mode === 'manual') {
        await patchTask(task.id, 'queued', { status: 'cancelled', error: '自动分析已关闭' });
        continue;
      }
      if (!profile) {
        await patchTask(task.id, 'queued', { status: 'failed', error: reason });
        deps.onSettled?.(task.userId);
        continue;
      }
      if (at === null || at > now()) {
        if (reason && task.error !== reason) { await patchTask(task.id, 'queued', { error: reason }); deps.onSettled?.(task.userId); }
        continue;
      }
      if ([...active.values()].filter((a) => a.profileId === profile.id).length >= profile.concurrency) continue;
      const ctl = new AbortController();
      // 先登记再改状态，这样 cancel() 任何时刻都能找到它
      const entry = { ctl, profileId: profile.id, done: Promise.resolve() };
      active.set(task.id, entry);
      const claimed = await patchTask(task.id, 'queued', { status: 'running', attempts: task.attempts + 1, error: null, profileId: profile.id }).catch(() => false);
      if (!claimed) {
        active.delete(task.id);
        continue;
      }
      entry.done = execute({ ...task, attempts: task.attempts + 1 }, profile, s, ctl.signal).finally(() => active.delete(task.id));
    }
  }

  async function execute(task: AiTaskRecord, p: AiProfile, s: Settings, signal: AbortSignal): Promise<void> {
    let key: string | null = null;
    try {
      const d = await deps.loadDossier(task.userId);
      if (!d) throw new AiError('fatal', '本机已没有此人的资料');
      const { input, urls, key: cacheKey } = await prepare(s, p, task.kind, d);
      await db.ai_tasks.update(task.id, { dedupeKey: cacheKey, seen: ownCount(d) });
      let result = task.force ? null : await cached(s.ai.resultDays, cacheKey);
      if (!result) {
        key = await keys.get(p);
        let images: string[] = [];
        if (task.kind === 'vision') {
          if (!urls.length) throw new AiError('fatal', '本机还没有见过此人的原创图片');
          images = await loadImages(urls, s.ai, doFetch, signal);
          if (signal.aborted) return;
          if (!images.length) throw new AiError('retry', '图片下载失败');
        }
        const messages = buildMessages({ input, kind: task.kind, systemPrompt: p.systemPrompt, images });
        const { content, truncated } = await client.chat(messages, { profile: p, key, signal, meter: meterFor(p) });
        try {
          const parsed = parseModelOutput(content);
          result = { ...parsed, quality: task.kind === 'vision' ? (parsed.quality ?? null) : null, usedVision: task.kind === 'vision', model: p.model, at: now() };
        } catch (e) {
          throw new AiError('fatal', truncated ? '回答被截断，请在配置里调大输出上限' : (e as Error).message);
        }
        // 已取消（例如刚清空了全部数据）：不能再往回写
        if (signal.aborted) return;
        // 先存缓存：之后即使中断，重跑也不会再花钱
        if (s.ai.resultDays > 0) {
          await db.ai_tasks.update(task.id, { force: false });
          await db.ai_cache.put({ key: cacheKey, userId: task.userId, kind: task.kind, result, createdAt: now(), expiresAt: now() + s.ai.resultDays * DAY });
        }
      }
      if (signal.aborted) return;
      await deps.onResult(task.userId, result);
      await patchTask(task.id, 'running', { status: 'done', error: null });
    } catch (e) {
      if (signal.aborted) return;
      await fail(task, p, e instanceof AiError ? e : new AiError('fatal', `处理出错：${scrub(e instanceof Error ? e.message : String(e), key)}`));
    }
    deps.onSettled?.(task.userId);
  }

  async function fail(task: AiTaskRecord, p: AiProfile, e: AiError) {
    if (e.kind === 'budget') {
      // 没发出去，不算一次尝试；何时继续由 schedule 按额度判断
      await patchTask(task.id, 'running', { status: 'queued', attempts: task.attempts - 1, error: e.message });
      return;
    }
    if (e.kind === 'pause') await pause(p, e.message);
    if (e.kind === 'retry') {
      const backoff = Math.min(2000 * 2 ** (task.attempts - 1), 10 * 60_000) * (0.5 + Math.random() / 2);
      const until = now() + Math.max(backoff, e.opts.retryAfterMs ?? 0);
      if (e.opts.throttled) throttledUntil.set(p.id, Math.max(until, throttledUntil.get(p.id) ?? 0));
      if (task.attempts <= p.retries) {
        await patchTask(task.id, 'running', { status: 'queued', notBefore: until, error: e.message });
        return;
      }
    }
    await patchTask(task.id, 'running', { status: 'failed', error: e.message });
  }

  let pumping: Promise<void> | null = null;
  let dirty = false;
  let wake = () => {};

  function run(): Promise<void> {
    dirty = true;
    wake();
    return (pumping ??= pump());
  }
  async function pump(): Promise<void> {
    // 调用扩展 API 会重置 Service Worker 的空闲计时
    const beat = setInterval(() => void storage.session.get(PAUSE_PREFIX).catch(() => {}), 20_000);
    try {
      await recover();
      for (;;) {
        dirty = false;
        await startReady();
        if (dirty) continue;
        if (!active.size) return;
        await Promise.race([new Promise<void>((r) => (wake = r)), ...[...active.values()].map((a) => a.done.catch(() => {}))]);
      }
    } finally {
      clearInterval(beat);
      // 与上面的 dirty 检查之间没有 await，不会漏掉新任务
      pumping = null;
    }
  }

  async function nextWakeAt(): Promise<number | null> {
    const s = await getSettings();
    const t = now();
    const times = s.ai.mode === 'off' ? [] : (await schedule(s, await queued())).flatMap((x) => (x.at === null ? [] : [Math.max(x.at, t)]));
    if (await db.ai_tasks.where('status').equals('running').count()) times.push(t + WATCHDOG);
    return times.length ? times.reduce((a, b) => Math.min(a, b)) : null;
  }

  async function cancel(ids?: string[]): Promise<number> {
    const t = now();
    const hit = await db.transaction('rw', db.ai_tasks, async () => {
      const rows = (await db.ai_tasks.where('status').anyOf('queued', 'running').toArray()).filter((x) => !ids || ids.includes(x.id));
      await db.ai_tasks.bulkPut(rows.map((x) => ({ ...x, status: 'cancelled' as const, error: null, updatedAt: t })));
      return rows;
    });
    for (const x of hit) { active.get(x.id)?.ctl.abort(); deps.onSettled?.(x.userId); }
    if (hit.length) deps.onChange();
    return hit.length;
  }

  async function findProfile(id: string): Promise<AiProfile> {
    const p = (await getSettings()).ai.profiles.find((x) => x.id === id);
    if (!p) throw new Error('找不到这个 AI 配置，请先保存');
    return p;
  }

  return {
    enqueue, enqueueMany, maybeEnqueue, run,
    profileFor: async (kind) => pickProfile(await getSettings(), kind), nextWakeAt, cancel,
    async listTasks() {
      return (await db.ai_tasks.orderBy('updatedAt').reverse().limit(300).toArray()).map(toView);
    },
    async usage(days) {
      const d = new Date(now());
      const from = localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - Math.max(1, days) + 1).getTime());
      return db.ai_usage.where('day').aboveOrEqual(from).toArray();
    },
    async today() {
      const s = await getSettings();
      const rows = await db.ai_usage.where('day').equals(localDay(now())).toArray();
      const used = s.ai.profiles.filter((p) => p.id === s.ai.textProfileId || (s.ai.send.images && p.id === s.ai.visionProfileId));
      return {
        requests: rows.reduce((a, r) => a + r.requests, 0),
        tokens: rows.reduce((a, r) => a + r.promptTokens + r.completionTokens, 0),
        // 任一配置不限次数，总数就没有上限
        limit: used.some((p) => p.dailyRequests === 0) ? 0 : used.reduce((a, p) => a + p.dailyRequests, 0),
      };
    },
    async setKey(profileId, key) {
      if (key === null) await keys.remove(profileId);
      else await keys.set(await findProfile(profileId), key);
      await unpause(profileId);
      deps.onChange();
    },
    async hasKey(profileId) {
      const p = (await getSettings()).ai.profiles.find((x) => x.id === profileId);
      return !!p && keys.has(p);
    },
    deleteKey: (id) => keys.remove(id),
    async syncKeys() {
      await keys.sync(await getSettings());
    },
    async testProfile(profileId) {
      const start = now();
      const result = (ok: boolean, message: string) => ({ ok, message, ms: now() - start });
      let key: string | null = null;
      try {
        const p = await findProfile(profileId);
        if (!p.model.trim()) return result(false, '请先填写模型名');
        key = await keys.get(p);
        const input: AiInput = { profile: { bio: '（连接测试，没有真实资料）', sites: [], professional: null, name_mentions_ai: false, doujin_event_in_name_or_bio: null } };
        const { content, truncated } = await client.chat(buildMessages({ input, kind: 'text' }), { profile: p, key, signal: new AbortController().signal, meter: meterFor(p) });
        await unpause(p.id);
        try {
          parseModelOutput(content);
        } catch (e) {
          return result(false, `能连上，但${truncated ? '回答被截断，请调大输出上限' : (e as Error).message}`);
        }
        return result(true, p.vision ? '连接正常，回答格式正确（没有测试图片功能）' : '连接正常，回答格式正确');
      } catch (e) {
        return result(false, scrub(e instanceof Error ? e.message : String(e), key, 400));
      }
    },
    async listModels(profileId) {
      const p = await findProfile(profileId);
      const key = await keys.get(p);
      return client.models({ profile: p, key, signal: new AbortController().signal });
    },
  };
}
