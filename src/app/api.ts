/**
 * 界面（Popup / 设置页 / 推文卡片）与后台之间的唯一接口。
 * 后台实现它；界面只通过 `api` 调用，不直接碰数据库和 chrome.storage。
 */
import type { Discovery, Tier } from '@/core/discover';
import type { CustomRule, Settings } from '@/core/settings';
import type { CaptureBatch, Classification, EdgeKind, Evidence, EvidenceSource, Override, PixivCheck, Snapshot, Verdict, XUser } from '@/core/types';

/** 页面脚本渲染标记所需的最小信息 */
export interface VerdictView {
  userId: string;
  handle: string;
  classification: Classification;
  by: Verdict['by'];
  aiScore: number;
  humanScore: number;
  /** 最多 3 条主要理由 */
  reasons: string[];
  /** 几个字的依据，接在 @id 后面用；未知时为空 */
  brief: string;
  /** 0–1，资料有多全。用来区分"没发现线索"和"资料太少" */
  coverage: number;
  /** 结论未知，但发图明显偏密 */
  prolific: boolean;
  /** 模型正在分析，或排队马上就到 */
  pending: boolean;
  /** 发现标签 */
  tier: Tier | null;
  viewerFollows: boolean | null;
}

export interface UserDetail {
  user: XUser;
  verdict: Verdict;
  override: Override | null;
  snapshots: Snapshot[];
  /** 日均媒体增量；样本不足为 null */
  rate: { d7: number | null; d30: number | null; d90: number | null; spanDays: number; reliable: boolean };
  disclosedTweets: number;
  seenTweets: number;
  seenMedia: number;
  trustedFollowers: { id: string; handle: string | null }[];
  relations: { userId: string; handle: string | null; kind: EdgeKind; direction: 'in' | 'out'; count: number; at: number }[];
  platforms: string[];
  aiTask: AiTaskView | null;
  isTrusted: boolean;
  discovery: Discovery;
  liked: boolean | null;
  /** 资料里的 Pixiv 账号；没读到为 null */
  pixivId: string | null;
  pixiv: PixivCheck | null;
  /** 有 Pixiv 链接却没有结果时，说明为什么 */
  pixivState?: string | null;
}

export interface UserRow {
  id: string; handle: string; name: string | null; avatar: string | null; classification: Classification; by: Verdict['by'];
  aiScore: number; humanScore: number; coverage: number; mediaPerDay30: number | null; media: number | null; followers: number | null;
  trustedFollowers: number; reasons: string[]; lastSeen: number;
  discovery: Discovery | null;
  /** 你标的口味；没标为 null */
  liked: boolean | null;
}
export interface UserQuery {
  search?: string;
  classification?: Classification | 'all';
  evidence?: EvidenceSource | 'all';
  by?: Verdict['by'] | 'all';
  /** any：有任意发现标签的 */
  tier?: Tier | 'any';
  chinese?: boolean;
  /** 只要有依据认为不是 AI 的 */
  nonAi?: boolean;
  sort?: 'discoverScore' | 'lastSeen' | 'aiScore' | 'humanScore' | 'mediaPerDay30' | 'followers' | 'handle';
  desc?: boolean;
  offset?: number;
  limit?: number;
}

/** 选中的人，或当前筛选条件下的所有人 */
export type BatchTarget = { ids: string[] } | { query: UserQuery };
export interface BatchEstimate {
  matched: number;
  /** 你手动指定过的，分析了也不会改变结论，跳过 */
  manual: number;
  /** 真正会分析的人数，单次最多 5000 */
  eligible: number;
  profile: { name: string; model: string } | null;
  /** 今天还能请求几次；null 为不限 */
  leftToday: number | null;
  tokens: number;
  usd: number | null;
  /** 不能分析的原因 */
  error: string | null;
}
export interface BatchResult { queued: number; reused: number; skipped: number }

export interface AiTaskView {
  id: string; userId: string; handle: string | null; kind: 'text' | 'vision';
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  attempts: number; error: string | null; createdAt: number; updatedAt: number;
}
export interface AiUsageDay { day: string; profileId: string; requests: number; promptTokens: number; completionTokens: number; errors: number; /** 输入里按缓存价计的部分；旧记录没有 */ cachedTokens?: number }

export interface Overview {
  users: number; tweets: number; snapshots: number; edges: number; trusted: number; overrides: number;
  byClass: Record<Classification, number>;
  aiToday: { requests: number; tokens: number; limit: number };
  queue: { queued: number; running: number; failed: number };
  dbBytes: number | null;
}
export interface PageStats { scanned: number; marked: number; hidden: number }

export interface FieldCoverage { field: string; present: number; total: number }
export interface Diagnostics {
  startedAt: number;
  sources: Record<CaptureBatch['source'], { batches: number; users: number; tweets: number }>;
  ops: { op: string; batches: number; users: number; tweets: number; edges: number; lastAt: number }[];
  userFields: FieldCoverage[];
  tweetFields: FieldCoverage[];
  disclosureSources: Record<string, number>;
  parse: { errors: number; totalMs: number; maxMs: number; bytes: number };
}

/** 误判统计：某个手动分类少于这个人数时只给人数，不给百分比 */
export const ACCURACY_MIN_SAMPLE = 20;
export interface AccuracyOptions { /** 备注为“导入”的名单是否计入，默认 false */ includeImported: boolean }
/** 重点关注的五种判错之一 */
export interface AccuracyMiss {
  manual: 'human' | 'ai';
  auto: Classification;
  count: number;
  /** 分母：该手动分类计入的人数 */
  total: number;
  /** count / total；total 少于 ACCURACY_MIN_SAMPLE 时为 null */
  rate: number | null;
}
export interface AccuracyMismatch {
  userId: string; handle: string; name: string | null;
  manual: Classification; auto: Classification;
  /** 去掉手动指定后，结论是规则还是模型定的 */
  by: 'rules' | 'model';
  aiScore: number; humanScore: number; coverage: number;
  /** 计分的规则代码，按权重从高到低 */
  codes: string[];
  imported: boolean;
  /** 属于五项重点判错之一。界面默认只列这些，可切换为全部 */
  focus: boolean;
}
export interface AccuracyRuleCount {
  /** 原样的规则代码，自定义规则是 custom.<id> */
  code: string;
  side: Evidence['side'];
  /** 这一组判错的人里，有几人命中 */
  mismatched: number;
  /** 同一手动分类、自动判断一致的人里，有几人命中。用来对照 */
  matched: number;
}
/** 按方向分开，混在一起看不出哪条规则造成误伤 */
export interface AccuracyRules {
  /** 手动 human，自动 ai / suspected_ai。对照组：手动 human、自动 human */
  humanAsAi: AccuracyRuleCount[];
  /** 手动 ai，自动 human / unknown。对照组：手动 ai、自动 ai */
  aiAsHuman: AccuracyRuleCount[];
}
/** 用手动指定当标准答案，对比去掉手动指定后的自动判断。手动改过的往往正是判错的人，不代表总体误判率 */
export interface AccuracyReport {
  at: number;
  engineVersion: number;
  /** 当前登录账号；没识别到为 null，此时只看 global */
  viewer: string | null;
  includeImported: boolean;
  /** 计入统计的人数 */
  total: number;
  /** 备注为“导入”、本机有资料的人数。无论是否计入都给出 */
  imported: number;
  /** 有手动指定但本机没有此人资料 */
  noProfile: number;
  /** 只有用户名、还没遇到本人的导入条目 */
  pending: number;
  /** matrix[手动][自动] = 人数，7×7，没有的格子为 0 */
  matrix: Record<Classification, Record<Classification, number>>;
  /** 固定五项，顺序固定：human→ai、human→suspected_ai、human→unknown、ai→human、ai→unknown */
  misses: AccuracyMiss[];
  /** 手动与自动分类不同的人，最多 500 位，重点判错的排前面 */
  mismatches: AccuracyMismatch[];
  mismatchTotal: number;
  rules: AccuracyRules;
}

export interface TrustedArtist { userId: string; handle: string; note: string; at: number; /** 插件自动加入的 */ auto?: boolean; /** 已读到此人关注、转发过多少人 */ followingKnown: number }
export interface BuiltinRule { code: string; name: string; description: string; side: 'ai' | 'human' | 'mixed' | 'context'; source: EvidenceSource; defaultWeight: number }
export type ImportResult = { added: number; updated: number; skipped: number };
export type ListImport = { target: 'ai' | 'human' | 'trusted'; text: string };

export interface AppApi {
  // 设置
  getSettings(): Promise<Settings>;
  patchSettings(patch: Partial<Settings>): Promise<Settings>;
  listBuiltinRules(): Promise<BuiltinRule[]>;
  testRule(rule: CustomRule, sample: string): Promise<{ matched: string | null; error: string | null }>;
  // 总览
  getOverview(): Promise<Overview>;
  getPageStats(): Promise<PageStats | null>;
  // 画师
  queryUsers(q: UserQuery): Promise<{ rows: UserRow[]; total: number }>;
  getUser(idOrHandle: string): Promise<UserDetail | null>;
  /** classification 为 null 表示撤销手动指定 */
  setOverride(userIds: string[], classification: Classification | null, note?: string): Promise<void>;
  /** scope 为 '?' 的是只有用户名、还没遇到本人的导入条目，此时 userId 是用户名 */
  listOverrides(): Promise<Override[]>;
  removeOverride(scope: string, userId: string): Promise<void>;
  recompute(userIds?: string[]): Promise<number>;
  /** null 为撤销 */
  setTaste(userId: string, liked: boolean | null): Promise<void>;
  // 可信画师
  listTrusted(): Promise<TrustedArtist[]>;
  setTrusted(userId: string, trusted: boolean, note?: string): Promise<void>;
  /** 每行一个用户名或主页链接 */
  importList(list: ListImport): Promise<ImportResult>;
  // AI
  /** 权限需由界面在点击事件里先用 chrome.permissions.request 申请 */
  setApiKey(profileId: string, key: string | null): Promise<void>;
  hasApiKey(profileId: string): Promise<boolean>;
  testAiProfile(profileId: string): Promise<{ ok: boolean; message: string; ms: number }>;
  listModels(profileId: string): Promise<string[]>;
  analyze(userId: string, kind: 'text' | 'vision'): Promise<AiTaskView>;
  /** 访问 Pixiv 核对此人作品的 AI 标注，然后重算结论 */
  checkPixiv(userId: string): Promise<PixivCheck>;
  /** 把正在抓取的小窗口拿到前面 */
  showCollector(): Promise<void>;
  /** 多抓作品、核对 Pixiv（已开启时）、再让模型重新分析。排队执行，进度另外通知页面 */
  deepAnalyze(userId: string): Promise<void>;
  /** 清掉此人读到的内容和分析结果，不动名单。可填用户名或主页链接，返回清掉的用户名 */
  resetUser(who: string): Promise<string>;
  /** 开小窗口翻此人的媒体页，多读一些作品。进度另外通知页面 */
  collectMore(userId: string): Promise<void>;
  /** 只针对一个人：先按最新规则重算，开了 AI 再忽略旧结果重新请求模型。返回模型没有参与的原因，参与了为 null */
  reanalyze(userId: string): Promise<{ modelSkipped: string | null }>;
  /** 批量分析前的预估。费用只在知道该模型价格时给出 */
  estimateBatch(target: BatchTarget, kind: 'text' | 'vision'): Promise<BatchEstimate>;
  /** force：忽略 30 天内的旧结果，重新请求 */
  analyzeBatch(target: BatchTarget, kind: 'text' | 'vision', force: boolean): Promise<BatchResult>;
  listTasks(): Promise<AiTaskView[]>;
  cancelTasks(ids?: string[]): Promise<number>;
  getAiUsage(days: number): Promise<AiUsageDay[]>;
  // 数据
  exportData(opts: { includeTweets: boolean }): Promise<string>;
  importData(json: string, mode: 'merge' | 'replace'): Promise<ImportResult>;
  cleanup(): Promise<{ removedUsers: number; removedTweets: number }>;
  wipe(): Promise<void>;
  // 诊断
  getDiagnostics(): Promise<Diagnostics>;
  resetDiagnostics(): Promise<void>;
  /** 脱敏样本：保留结构和字段有无，文字、ID、链接全部替换 */
  exportDebugSample(): Promise<string>;
  /** 误判统计。只读：不写数据库、不联网、不调用模型 */
  getAccuracyStats(opts: AccuracyOptions): Promise<AccuracyReport>;
  /** 匿名 JSON：只有分类、分数、覆盖率、规则代码、方向、权重和结论来源，不含任何身份信息 */
  exportAccuracyStats(opts: AccuracyOptions): Promise<string>;
}
export type ApiMethod = keyof AppApi;

/** 页面脚本只能调用这些；设置、密钥和批量数据只给扩展自己的页面 */
export const CONTENT_METHODS = ['getUser', 'setOverride', 'setTrusted', 'reanalyze', 'checkPixiv', 'collectMore', 'deepAnalyze', 'showCollector'] as const satisfies readonly ApiMethod[];

const call = async (method: string, args: unknown[]) => {
  const r = (await chrome.runtime.sendMessage({ type: 'rpc', method, args })) as { ok: true; value: unknown } | { ok: false; error: string } | undefined;
  if (!r) throw new Error('后台没有响应');
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

export const api = new Proxy({} as AppApi, {
  get: (_t, method: string) => (...args: unknown[]) => call(method, args),
});
