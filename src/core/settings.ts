import { z } from 'zod';
import { CLASSES } from './types';

export const ACTIONS = ['none', 'badge', 'fold', 'hide'] as const;
export type Action = (typeof ACTIONS)[number];

const action = z.enum(ACTIONS);
export const DISPLAYS = ['minimal', 'standard', 'detailed'] as const;
export type Display = (typeof DISPLAYS)[number];
/** 浮窗档位：off 不弹；brief 结论和两条理由；medium 再加评分和常用按钮；full 全部 */
export const CARDS = ['off', 'brief', 'medium', 'full'] as const;
export type CardLevel = (typeof CARDS)[number];
/** 达到分数的账号怎么处理。block 不自动执行，只给出按钮，由用户点 */
export const ACCOUNT_ACTIONS = ['none', 'hide', 'block'] as const;
export type AccountAction = (typeof ACCOUNT_ACTIONS)[number];

export const customRuleSchema = z.object({
  id: z.string(),
  name: z.string().max(80),
  /** 正则或普通关键词 */
  pattern: z.string().min(1).max(300),
  isRegex: z.boolean(),
  target: z.enum(['bio', 'tweet', 'link', 'hashtag']),
  side: z.enum(['ai', 'human', 'mixed']),
  weight: z.number().min(0).max(100),
  enabled: z.boolean(),
});
export type CustomRule = z.infer<typeof customRuleSchema>;

export const aiProfileSchema = z.object({
  id: z.string(),
  name: z.string().max(60),
  baseUrl: z.string().max(300),
  /** 接口格式；auto 按地址识别。旧配置没有这一项 */
  apiFormat: z.enum(['auto', 'chat', 'anthropic', 'responses', 'gemini']).default('auto'),
  model: z.string().max(120),
  vision: z.boolean(),
  structuredOutput: z.boolean(),
  temperature: z.number().min(0).max(2).nullable(),
  maxTokens: z.number().int().min(64).max(32000),
  timeoutSec: z.number().int().min(5).max(300),
  concurrency: z.number().int().min(1).max(8),
  retries: z.number().int().min(0).max(5),
  dailyRequests: z.number().int().min(0).max(100000),
  /** 0 表示不限 */
  dailyTokens: z.number().int().min(0),
  systemPrompt: z.string().max(8000),
  /** session：关浏览器即清除；local：长期明文存本机 */
  keyStorage: z.enum(['session', 'local']),
});
export type AiProfile = z.infer<typeof aiProfileSchema>;

export const settingsSchema = z.object({
  enabled: z.boolean(),
  /** 暂停到这个时间；0 为未暂停 */
  pausedUntil: z.number(),
  theme: z.enum(['system', 'light', 'dark']),
  language: z.enum(['zh-CN', 'en', 'ja']),
  actions: z.record(z.enum(CLASSES), action),
  /** 时间线上每条带图推文都给出结论；关掉后只标 AI、疑似、混合 */
  allLabels: z.boolean(),
  /** 在非 AI 画师名字旁显示发现标签 */
  discoverBadges: z.boolean(),
  /** minimal 只有标记；standard 加一句主要理由；detailed 展开全部理由（详情页还有数据和按钮） */
  timelineDisplay: z.enum(DISPLAYS),
  detailDisplay: z.enum(DISPLAYS),
  /** 鼠标停在标签上、点标签时各显示哪一档 */
  hoverCard: z.enum(CARDS),
  clickCard: z.enum(CARDS),
  /** 深入分析时每人最多读多少条作品 */
  deepPosts: z.number().int().min(20).max(400),
  /** 深入分析时要不要看谁关注了此人 */
  deepFollowers: z.boolean(),
  accountAction: z.enum(ACCOUNT_ACTIONS),
  /** AI 分数到多少才算 */
  accountThreshold: z.number().int().min(10).max(100),
  exemptFollowed: z.boolean(),
  filterQuotes: z.boolean(),
  filterRetweets: z.boolean(),
  filterReplies: z.boolean(),
  onlyWithImages: z.boolean(),
  /** X 标记含 AI 图、或作者自己打了 AI 话题的单条推文怎么处理，与作者结论无关 */
  disclosedTweetAction: action,
  thresholds: z.object({ suspected: z.number().min(10).max(100), ai: z.number().min(10).max(100), human: z.number().min(10).max(100) }),
  /** 证据代码 → 倍率，0 为停用；没列出的按 1 */
  ruleWeights: z.record(z.string(), z.number().min(0).max(3)),
  customRules: z.array(customRuleSchema).max(200),
  ai: z.object({
    mode: z.enum(['off', 'manual', 'uncertain', 'all']),
    textProfileId: z.string().nullable(),
    visionProfileId: z.string().nullable(),
    send: z.object({ bio: z.boolean(), tweets: z.boolean(), stats: z.boolean(), images: z.boolean(), identity: z.boolean() }),
    /** 自动分析也发作品图；关着时只有深入分析和手动分析会发。要先允许 send.images */
    imageAuto: z.boolean(),
    maxImages: z.number().int().min(1).max(8),
    imageSize: z.enum(['small', 'medium']),
    /** 超过边长就缩小后再发送 */
    imageMaxEdge: z.number().int().min(256).max(2048),
    imageQuality: z.number().min(0.3).max(1),
    /** 分析结果在本机保留几天，期间资料没变就不再请求。0 为不保留 */
    resultDays: z.number().int().min(0).max(365),
    profiles: z.array(aiProfileSchema).max(20),
  }),
  retentionDays: z.number().int().min(7).max(3650),
  maxUsers: z.number().int().min(500).max(200000),
  /** 允许在你点按钮时访问 Pixiv 核对作品标注 */
  pixiv: z.boolean(),
  /** 证据扎实的画师自动加入可信名单 */
  autoTrust: z.boolean(),
  /** 正在看的人结论不确定时，自动核对一次 */
  pixivAuto: z.boolean(),
  diagnostics: z.boolean(),
});
export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  pausedUntil: 0,
  theme: 'system',
  language: 'zh-CN',
  // 首次安装只标记，不隐藏
  actions: { human: 'badge', ai: 'badge', suspected_ai: 'badge', mixed: 'badge', unknown: 'none', non_artist: 'none', reposter: 'none' },
  allLabels: true,
  discoverBadges: true,
  timelineDisplay: 'minimal',
  detailDisplay: 'standard',
  hoverCard: 'medium',
  clickCard: 'full',
  deepPosts: 60,
  deepFollowers: true,
  accountAction: 'none',
  accountThreshold: 80,
  exemptFollowed: false,
  filterQuotes: true,
  filterRetweets: true,
  filterReplies: false,
  onlyWithImages: true,
  disclosedTweetAction: 'badge',
  thresholds: { suspected: 45, ai: 80, human: 45 },
  ruleWeights: {},
  customRules: [],
  ai: {
    mode: 'off', textProfileId: null, visionProfileId: null,
    send: { bio: true, tweets: true, stats: true, images: false, identity: false },
    imageAuto: false, maxImages: 4, imageSize: 'small', imageMaxEdge: 768, imageQuality: 0.8, resultDays: 30, profiles: [],
  },
  retentionDays: 365,
  maxUsers: 30000,
  pixiv: false,
  autoTrust: true,
  pixivAuto: false,
  diagnostics: false,
};

export const newAiProfile = (id: string): AiProfile => ({
  apiFormat: 'auto', id, name: '新配置', baseUrl: '', model: '', vision: false, structuredOutput: false, temperature: 0.1, maxTokens: 1200,
  timeoutSec: 30, concurrency: 4, retries: 2, dailyRequests: 50, dailyTokens: 0, systemPrompt: '', keyStorage: 'session',
});

/** 旧版本缺的字段用默认值补；整体不合格时逐项保留合格的，不会因为一项坏了全丢 */
export function reviveSettings(raw: unknown): Settings {
  const src = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const ai = src.ai as { textProfileId?: unknown; profiles?: { id?: unknown; cacheDays?: unknown }[]; send?: object } | undefined;
  // 0.5.0 及以前，保留天数写在每个模型配置里；0.5.6 及以前，允许发图就等于自动分析也发，沿用原来的行为
  const old = Array.isArray(ai?.profiles) ? (ai.profiles.find((p) => p?.id === ai.textProfileId) ?? ai.profiles[0])?.cacheDays : undefined;
  const merged = {
    ...DEFAULT_SETTINGS, ...src,
    actions: { ...DEFAULT_SETTINGS.actions, ...(src.actions as object) }, thresholds: { ...DEFAULT_SETTINGS.thresholds, ...(src.thresholds as object) },
    ai: { ...DEFAULT_SETTINGS.ai, ...(typeof old === 'number' && { resultDays: old }), ...((ai?.send as { images?: unknown } | undefined)?.images === true && { imageAuto: true }), ...(src.ai as object), send: { ...DEFAULT_SETTINGS.ai.send, ...((src.ai as Partial<Settings['ai']> | undefined)?.send) } },
  };
  const all = settingsSchema.safeParse(merged);
  if (all.success) return all.data;
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const [k, schema] of Object.entries(settingsSchema.shape)) {
    const r = schema.safeParse((merged as Record<string, unknown>)[k]);
    if (r.success) out[k] = r.data;
  }
  return out as Settings;
}
