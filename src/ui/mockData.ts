import { NO_DISCOVERY } from '@/core/discover';
import { ACCURACY_MIN_SAMPLE } from '@/app/api';
import type { AccuracyReport, AiTaskView, AiUsageDay, BuiltinRule, Diagnostics, TrustedArtist, UserDetail } from '@/app/api';
import { CLASSES } from '@/core/types';
import type { Classification, Evidence, Override } from '@/core/types';

const DAY = 86_400_000;
const HOUR = 3_600_000;
export const MOCK_NOW = Date.now();

export const INITIAL_BUILTIN_RULES: BuiltinRule[] = [
  { code: 'bio.ai.explicit', name: '简介明确标注 AI 作图', description: '简介中出现 AI Art / AIイラスト / Stable Diffusion / NovelAI / Midjourney 等自述。', side: 'ai', source: 'bio', defaultWeight: 95 },
  { code: 'bio.human.noai', name: '简介声明禁止 AI / 手绘', description: '简介中出现 No AI / AI学習禁止 / 禁止AI训练 / 手绘接稿 等声明。', side: 'human', source: 'bio', defaultWeight: 35 },
  { code: 'tweet.ai.tags', name: '推文高频 AI 标签', description: '多条作品推文附带 #AIart #AIイラスト #NovelAI #Midjourney 等标签。', side: 'ai', source: 'tweet', defaultWeight: 70 },
  { code: 'tweet.process.wip', name: '发布草稿与绘画过程', description: '推文包含线稿、图层截图、延时绘画或 WIP 进度说明。', side: 'human', source: 'process', defaultWeight: 45 },
  { code: 'disclosure.ai.multi', name: '多条推文含 X 官方 AI 披露', description: '作者多条原创推文带有 X 平台的 AI 内容披露标记。', side: 'ai', source: 'disclosure', defaultWeight: 55 },
  { code: 'activity.media.burst', name: '媒体数长期超高日均增量', description: '30 日以上窗口中，日均媒体增量显著高于一般手绘画师水平（仅辅助加权）。', side: 'ai', source: 'activity', defaultWeight: 20 },
  { code: 'platform.ai.site', name: '主页链接指向 AI 作品平台', description: '外链包含 Civitai、Chichi-pui、TensorArt 等 AI 专属社区。', side: 'ai', source: 'platform', defaultWeight: 80 },
  { code: 'platform.human.comm', name: '主流手绘约稿/作品平台', description: '外链包含 Skeb、ArtStation、米画师、Pixiv 等常见画师主页。', side: 'human', source: 'platform', defaultWeight: 30 },
  { code: 'social.trusted.follow', name: '被多位可信画师关注', description: '有多位可信画师主动关注了此账号。', side: 'human', source: 'social', defaultWeight: 40 },
  { code: 'social.trusted.rt', name: '作品被可信画师转发', description: '此人原创作品被可信画师转发推荐。', side: 'human', source: 'social', defaultWeight: 25 },
  { code: 'history.pre2022.active', name: '2022 年前已有稳定画作记录', description: '账号创建时间较早且历史活跃与风格连续。', side: 'human', source: 'history', defaultWeight: 25 },
  { code: 'dimensions.sd.grid', name: '常见生图固定分辨率比例', description: '近期多张作品反复出现 832x1216 / 1024x1024 等模型常见尺寸。', side: 'ai', source: 'dimensions', defaultWeight: 18 },
];

export function createSeedDetails(): UserDetail[] {
  const n = MOCK_NOW;
  return [
    {
      user: {
        id: '900001', handle: 'kiri_synthlab', name: 'Kiri AI Studio',
        bio: 'Daily anime illustrations with NovelAI & SDXL. Prompts on request.',
        createdAt: n - 410 * DAY, website: 'https://civitai.example/kiri_synthlab',
        links: ['https://civitai.example/kiri_synthlab'],
        followers: 14820, following: 112, tweets: 2180, media: 1890,
        viewerFollows: false, followsViewer: false, blocking: false, muting: false,
        verified: true, professional: 'Digital creator', pinnedTweetId: '701', avatar: null,
      },
      verdict: {
        userId: '900001', classification: 'ai', aiScore: 145, humanScore: 0, coverage: 0.88,
        by: 'rules', at: n - 2 * HOUR, engineVersion: 1,
        evidence: [
          { code: 'bio.ai.explicit', side: 'ai', strength: 'decisive', weight: 95, source: 'bio', detail: '简介命中 "NovelAI"、"SDXL"', at: n - 2 * HOUR },
          { code: 'platform.ai.site', side: 'ai', strength: 'strong', weight: 80, source: 'platform', detail: '主页链接指向 civitai.example', at: n - 2 * HOUR },
          { code: 'activity.media.burst', side: 'ai', strength: 'weak', weight: 20, source: 'activity', detail: '30 日均媒体增量 4.8 条/天', at: n - 2 * HOUR },
        ],
      },
      override: null,
      snapshots: [
        { userId: '900001', at: n - 28 * DAY, media: 1756, tweets: 2010, followers: 13900 },
        { userId: '900001', at: n - 18 * DAY, media: 1804, tweets: 2070, followers: 14220 },
        { userId: '900001', at: n - 7 * DAY, media: 1858, tweets: 2140, followers: 14610 },
        { userId: '900001', at: n - 1 * DAY, media: 1890, tweets: 2180, followers: 14820 },
      ],
      rate: { d7: 4.6, d30: 4.8, d90: null, spanDays: 27, reliable: true },
      disclosedTweets: 5, seenTweets: 32, seenMedia: 29,
      trustedFollowers: [],
      relations: [{ userId: '900006', handle: 'pastel_prompt', kind: 'retweet', direction: 'out', count: 4, at: n - 3 * DAY }],
      platforms: ['Civitai'],
      aiTask: null,
      isTrusted: false, discovery: NO_DISCOVERY, liked: null, pixivId: null, pixiv: null,
    },
    {
      user: {
        id: '900002', handle: 'haru_inkwork', name: '春野ハル',
        bio: 'フリーイラストレーター / Clip Studio Paint / AI学習禁止 / Skeb募集中',
        createdAt: n - 2100 * DAY, website: 'https://skeb.example/@haru_inkwork',
        links: ['https://skeb.example/@haru_inkwork', 'https://pixiv.example/users/8821'],
        followers: 38400, following: 410, tweets: 5210, media: 612,
        viewerFollows: true, followsViewer: false, blocking: false, muting: false,
        verified: false, professional: 'Illustrator', pinnedTweetId: '702', avatar: null,
      },
      verdict: {
        userId: '900002', classification: 'human', aiScore: 0, humanScore: 130, coverage: 0.94,
        by: 'rules', at: n - 1 * HOUR, engineVersion: 1,
        evidence: [
          { code: 'tweet.process.wip', side: 'human', strength: 'strong', weight: 45, source: 'process', detail: '近期发布了 3 条线稿与图层过程图', at: n - 4 * DAY },
          { code: 'social.trusted.follow', side: 'human', strength: 'strong', weight: 40, source: 'social', detail: '被 3 位可信画师关注', at: n - 1 * HOUR },
          { code: 'platform.human.comm', side: 'human', strength: 'medium', weight: 30, source: 'platform', detail: '外链包含 Skeb、Pixiv', at: n - 1 * HOUR },
          { code: 'history.pre2022.active', side: 'human', strength: 'medium', weight: 25, source: 'history', detail: '账号注册于 2020 年，持续发布手绘作品', at: n - 1 * HOUR },
        ],
      },
      override: null,
      snapshots: [
        { userId: '900002', at: n - 30 * DAY, media: 604, tweets: 5150, followers: 37900 },
        { userId: '900002', at: n - 14 * DAY, media: 608, tweets: 5185, followers: 38120 },
        { userId: '900002', at: n - 1 * DAY, media: 612, tweets: 5210, followers: 38400 },
      ],
      rate: { d7: 0.3, d30: 0.27, d90: 0.25, spanDays: 29, reliable: true },
      disclosedTweets: 0, seenTweets: 24, seenMedia: 11,
      trustedFollowers: [
        { id: '900007', handle: 'mori_watercolor' },
        { id: '900008', handle: 'lin_sketchbook' },
        { id: '900009', handle: 'sora_lineart' },
      ],
      relations: [
        { userId: '900007', handle: 'mori_watercolor', kind: 'follow', direction: 'in', count: 1, at: n - 20 * DAY },
        { userId: '900008', handle: 'lin_sketchbook', kind: 'retweet', direction: 'in', count: 2, at: n - 5 * DAY },
      ],
      platforms: ['Skeb', 'Pixiv'],
      aiTask: null,
      isTrusted: true, discovery: NO_DISCOVERY, liked: null, pixivId: null, pixiv: null,
    },
    {
      user: {
        id: '900003', handle: 'velvet_canvas99', name: 'Velvet Canvas',
        bio: 'Character portraits & fantasy vibes. DMs open.',
        createdAt: n - 260 * DAY, website: null, links: [],
        followers: 6210, following: 95, tweets: 940, media: 810,
        viewerFollows: false, followsViewer: false, blocking: false, muting: false,
        verified: true, professional: null, pinnedTweetId: null, avatar: null,
      },
      verdict: {
        userId: '900003', classification: 'suspected_ai', aiScore: 58, humanScore: 0, coverage: 0.62,
        by: 'rules', at: n - 5 * HOUR, engineVersion: 1,
        evidence: [
          { code: 'dimensions.sd.grid', side: 'ai', strength: 'medium', weight: 28, source: 'dimensions', detail: '近期 8 张作品均为 832x1216 固定尺寸', at: n - 6 * HOUR },
          { code: 'activity.media.burst', side: 'ai', strength: 'weak', weight: 30, source: 'activity', detail: '30 日均媒体增量 3.4 条/天，且无创作过程记录', at: n - 5 * HOUR },
        ],
      },
      override: null,
      snapshots: [
        { userId: '900003', at: n - 20 * DAY, media: 742, tweets: 860, followers: 5710 },
        { userId: '900003', at: n - 2 * DAY, media: 810, tweets: 940, followers: 6210 },
      ],
      rate: { d7: null, d30: 3.4, d90: null, spanDays: 18, reliable: false },
      disclosedTweets: 1, seenTweets: 15, seenMedia: 14,
      trustedFollowers: [],
      relations: [],
      platforms: [],
      aiTask: {
        id: 'task-101', userId: '900003', handle: 'velvet_canvas99', kind: 'vision',
        status: 'queued', attempts: 0, error: null, createdAt: n - 180_000, updatedAt: n - 180_000,
      },
      isTrusted: false, discovery: NO_DISCOVERY, liked: null, pixivId: null, pixiv: null,
    },
    {
      user: {
        id: '900004', handle: 'atelier_hybrid', name: 'Nao / Mixed Media',
        bio: 'Concept artist. Hand-painted characters over AI-assisted backgrounds.',
        createdAt: n - 980 * DAY, website: 'https://artstation.example/atelier_hybrid',
        links: ['https://artstation.example/atelier_hybrid'],
        followers: 9320, following: 310, tweets: 1420, media: 380,
        viewerFollows: false, followsViewer: false, blocking: false, muting: false,
        verified: false, professional: 'Concept Artist', pinnedTweetId: null, avatar: null,
      },
      verdict: {
        userId: '900004', classification: 'mixed', aiScore: 52, humanScore: 55, coverage: 0.78,
        by: 'model', at: n - 12 * HOUR, engineVersion: 1,
        evidence: [
          { code: 'bio.ai.explicit', side: 'mixed', strength: 'strong', weight: 52, source: 'bio', detail: '简介说明背景使用 AI 辅助、人物手绘', at: n - 12 * HOUR },
          { code: 'platform.human.comm', side: 'human', strength: 'medium', weight: 30, source: 'platform', detail: '外链包含 ArtStation', at: n - 12 * HOUR },
          { code: 'social.trusted.follow', side: 'human', strength: 'medium', weight: 25, source: 'social', detail: '被 1 位可信画师关注', at: n - 12 * HOUR },
        ],
      },
      override: null,
      snapshots: [
        { userId: '900004', at: n - 25 * DAY, media: 365, tweets: 1380, followers: 9100 },
        { userId: '900004', at: n - 10 * DAY, media: 373, tweets: 1401, followers: 9220 },
        { userId: '900004', at: n - 1 * DAY, media: 380, tweets: 1420, followers: 9320 },
      ],
      rate: { d7: 0.7, d30: 0.62, d90: null, spanDays: 24, reliable: true },
      disclosedTweets: 2, seenTweets: 18, seenMedia: 9,
      trustedFollowers: [{ id: '900002', handle: 'haru_inkwork' }],
      relations: [{ userId: '900002', handle: 'haru_inkwork', kind: 'follow', direction: 'in', count: 1, at: n - 30 * DAY }],
      platforms: ['ArtStation'],
      aiTask: null,
      isTrusted: false, discovery: NO_DISCOVERY, liked: null, pixivId: null, pixiv: null,
    },
    {
      user: {
        id: '900005', handle: 'daily_cat_reposts', name: 'Cute Anime Archive',
        bio: 'Sharing my favorite art everyday. Credit in replies. DM for removal.',
        createdAt: n - 740 * DAY, website: null, links: [],
        followers: 24100, following: 88, tweets: 4920, media: 4610,
        viewerFollows: false, followsViewer: false, blocking: false, muting: false,
        verified: false, professional: null, pinnedTweetId: null, avatar: null,
      },
      verdict: {
        userId: '900005', classification: 'reposter', aiScore: 12, humanScore: 0, coverage: 0.71,
        by: 'rules', at: n - 8 * HOUR, engineVersion: 1,
        evidence: [
          { code: 'bio.reposter', side: 'context', strength: 'strong', weight: 0, source: 'bio', detail: '简介含搬运/图库常见表述 "Credit in replies / DM for removal"', at: n - 8 * HOUR },
        ],
      },
      override: null,
      snapshots: [
        { userId: '900005', at: n - 15 * DAY, media: 4520, tweets: 4820, followers: 23600 },
        { userId: '900005', at: n - 1 * DAY, media: 4610, tweets: 4920, followers: 24100 },
      ],
      rate: { d7: 6.4, d30: 6.4, d90: null, spanDays: 14, reliable: false },
      disclosedTweets: 0, seenTweets: 40, seenMedia: 38,
      trustedFollowers: [],
      relations: [],
      platforms: [],
      aiTask: null,
      isTrusted: false, discovery: NO_DISCOVERY, liked: null, pixivId: null, pixiv: null,
    },
    {
      user: {
        id: '900006', handle: 'pastel_prompt', name: 'Pastel Dreams AI',
        bio: 'Soft pastel worlds. #AIart #Midjourney',
        createdAt: n - 190 * DAY, website: null, links: [],
        followers: 3120, following: 44, tweets: 610, media: 590,
        viewerFollows: false, followsViewer: false, blocking: false, muting: false,
        verified: false, professional: null, pinnedTweetId: null, avatar: null,
      },
      verdict: {
        userId: '900006', classification: 'ai', aiScore: 100, humanScore: 0, coverage: 0.74,
        by: 'user', at: n - 2 * DAY, engineVersion: 1,
        evidence: [
          { code: 'user.override', side: 'ai', strength: 'decisive', weight: 100, source: 'user', detail: '手动指定为 AI 创作者', at: n - 2 * DAY },
          { code: 'bio.ai.explicit', side: 'ai', strength: 'decisive', weight: 95, source: 'bio', detail: '简介命中 "#AIart"、"#Midjourney"', at: n - 3 * DAY },
        ],
      },
      override: { scope: 'global', userId: '900006', handle: 'pastel_prompt', classification: 'ai', note: '示例黑名单账号', at: n - 2 * DAY },
      snapshots: [
        { userId: '900006', at: n - 10 * DAY, media: 562, tweets: 580, followers: 2980 },
        { userId: '900006', at: n - 1 * DAY, media: 590, tweets: 610, followers: 3120 },
      ],
      rate: { d7: 3.1, d30: 3.1, d90: null, spanDays: 9, reliable: false },
      disclosedTweets: 3, seenTweets: 12, seenMedia: 12,
      trustedFollowers: [],
      relations: [],
      platforms: [],
      aiTask: null,
      isTrusted: false, discovery: NO_DISCOVERY, liked: null, pixivId: null, pixiv: null,
    },
    {
      user: {
        id: '900007', handle: 'mori_watercolor', name: '森の透明水彩',
        bio: '透明水彩とペン画。個展準備中。',
        createdAt: n - 2600 * DAY, website: 'https://pixiv.example/users/3310',
        links: ['https://pixiv.example/users/3310'],
        followers: 52100, following: 290, tweets: 4100, media: 840,
        viewerFollows: true, followsViewer: false, blocking: false, muting: false,
        verified: false, professional: 'Artist', pinnedTweetId: null, avatar: null,
      },
      verdict: {
        userId: '900007', classification: 'human', aiScore: 0, humanScore: 115, coverage: 0.91,
        by: 'user', at: n - 5 * DAY, engineVersion: 1,
        evidence: [
          { code: 'user.override', side: 'human', strength: 'decisive', weight: 100, source: 'user', detail: '手动指定为手绘画师', at: n - 5 * DAY },
          { code: 'social.trusted.follow', side: 'human', strength: 'strong', weight: 40, source: 'social', detail: '被 2 位可信画师关注', at: n - 5 * DAY },
        ],
      },
      override: { scope: 'global', userId: '900007', handle: 'mori_watercolor', classification: 'human', note: '常看水彩画师', at: n - 5 * DAY },
      snapshots: [
        { userId: '900007', at: n - 29 * DAY, media: 834, tweets: 4070, followers: 51700 },
        { userId: '900007', at: n - 1 * DAY, media: 840, tweets: 4100, followers: 52100 },
      ],
      rate: { d7: 0.2, d30: 0.21, d90: 0.22, spanDays: 28, reliable: true },
      disclosedTweets: 0, seenTweets: 19, seenMedia: 8,
      trustedFollowers: [
        { id: '900002', handle: 'haru_inkwork' },
        { id: '900008', handle: 'lin_sketchbook' },
      ],
      relations: [{ userId: '900002', handle: 'haru_inkwork', kind: 'follow', direction: 'out', count: 1, at: n - 20 * DAY }],
      platforms: ['Pixiv'],
      aiTask: null,
      isTrusted: true, discovery: NO_DISCOVERY, liked: null, pixivId: null, pixiv: null,
    },
    {
      user: {
        id: '900008', handle: 'lin_sketchbook', name: '林栖草图本',
        bio: '厚涂练习中，偶尔接头像。',
        createdAt: n - 1250 * DAY, website: null, links: [],
        followers: 11200, following: 360, tweets: 1840, media: 295,
        viewerFollows: false, followsViewer: false, blocking: false, muting: false,
        verified: false, professional: null, pinnedTweetId: null, avatar: null,
      },
      verdict: {
        userId: '900008', classification: 'unknown', aiScore: 0, humanScore: 25, coverage: 0.38,
        by: 'rules', at: n - 1 * DAY, engineVersion: 1,
        evidence: [
          { code: 'social.trusted.follow', side: 'human', strength: 'medium', weight: 25, source: 'social', detail: '被 1 位可信画师关注', at: n - 1 * DAY },
        ],
      },
      override: null,
      snapshots: [{ userId: '900008', at: n - 1 * DAY, media: 295, tweets: 1840, followers: 11200 }],
      rate: { d7: null, d30: null, d90: null, spanDays: 0, reliable: false },
      disclosedTweets: 0, seenTweets: 6, seenMedia: 3,
      trustedFollowers: [{ id: '900002', handle: 'haru_inkwork' }],
      relations: [],
      platforms: [],
      aiTask: null,
      isTrusted: true, discovery: NO_DISCOVERY, liked: null, pixivId: null, pixiv: null,
    },
  ];
}

export function createSeedTrusted(): TrustedArtist[] {
  const n = MOCK_NOW;
  return [
    { userId: '900002', handle: 'haru_inkwork', note: '插画师，常分享线稿过程', at: n - 40 * DAY, followingKnown: 68 },
    { userId: '900007', handle: 'mori_watercolor', note: '透明水彩画师', at: n - 25 * DAY, followingKnown: 42 },
    { userId: '900008', handle: 'lin_sketchbook', note: '', auto: true, at: n - 12 * DAY, followingKnown: 19 },
  ];
}

export function createSeedOverrides(): Override[] {
  const n = MOCK_NOW;
  return [
    { scope: 'global', userId: '900006', handle: 'pastel_prompt', classification: 'ai', note: '示例黑名单账号', at: n - 2 * DAY },
    { scope: 'global', userId: '900007', handle: 'mori_watercolor', classification: 'human', note: '常看水彩画师', at: n - 5 * DAY },
  ];
}

export function createSeedTasks(): AiTaskView[] {
  const n = MOCK_NOW;
  return [
    { id: 'task-101', userId: '900003', handle: 'velvet_canvas99', kind: 'vision', status: 'queued', attempts: 0, error: null, createdAt: n - 180_000, updatedAt: n - 180_000 },
    { id: 'task-100', userId: '900004', handle: 'atelier_hybrid', kind: 'text', status: 'done', attempts: 1, error: null, createdAt: n - 12 * HOUR, updatedAt: n - 12 * HOUR + 2400 },
    { id: 'task-099', userId: '900008', handle: 'lin_sketchbook', kind: 'text', status: 'failed', attempts: 2, error: 'HTTP 429 rate limit exceeded', createdAt: n - 18 * HOUR, updatedAt: n - 18 * HOUR + 8000 },
  ];
}

export function createSeedUsage(): AiUsageDay[] {
  const today = new Date().toISOString().slice(0, 10);
  const yest = new Date(MOCK_NOW - DAY).toISOString().slice(0, 10);
  return [
    { day: today, profileId: 'prof-default', requests: 12, promptTokens: 14820, completionTokens: 2140, errors: 1 },
    { day: yest, profileId: 'prof-default', requests: 27, promptTokens: 31900, completionTokens: 4820, errors: 0 },
  ];
}

export function createSeedDiagnostics(): Diagnostics {
  const n = MOCK_NOW;
  return {
    startedAt: n - 6 * HOUR,
    sources: {
      xhr: { batches: 42, users: 186, tweets: 612 },
      fetch: { batches: 19, users: 84, tweets: 215 },
      ssr: { batches: 3, users: 12, tweets: 28 },
      fiber: { batches: 0, users: 0, tweets: 0 },
    },
    ops: [
      { op: 'HomeLatestTimeline', batches: 28, users: 140, tweets: 480, edges: 35, lastAt: n - 120_000 },
      { op: 'UserTweets', batches: 14, users: 36, tweets: 190, edges: 22, lastAt: n - 450_000 },
      { op: 'Following', batches: 6, users: 98, tweets: 0, edges: 98, lastAt: n - 1_800_000 },
    ],
    userFields: [
      { field: 'id', present: 282, total: 282 },
      { field: 'handle', present: 282, total: 282 },
      { field: 'bio', present: 264, total: 282 },
      { field: 'media', present: 279, total: 282 },
      { field: 'followers', present: 280, total: 282 },
      { field: 'createdAt', present: 271, total: 282 },
    ],
    tweetFields: [
      { field: 'id', present: 855, total: 855 },
      { field: 'text', present: 855, total: 855 },
      { field: 'media', present: 612, total: 855 },
      { field: 'aiDisclosed', present: 11, total: 855 },
    ],
    disclosureSources: { UserDeclared: 7, C2paClient: 3, GrokSignature: 1 },
    parse: { errors: 1, totalMs: 148, maxMs: 14, bytes: 4_820_100 },
  };
}

function emptyMatrix(): Record<Classification, Record<Classification, number>> {
  return Object.fromEntries(
    CLASSES.map((row) => [row, Object.fromEntries(CLASSES.map((col) => [col, 0]))]),
  ) as Record<Classification, Record<Classification, number>>;
}

function makeRate(count: number, total: number): number | null {
  return total >= ACCURACY_MIN_SAMPLE ? count / total : null;
}

export function createMockAccuracyReport(includeImported: boolean): AccuracyReport {
  const matrix = emptyMatrix();

  // Base (without imported): human = 26 (>= 20), ai = 14 (< 20), mixed = 2, reposter = 1 => total = 43
  matrix.human.human = 18;
  matrix.human.ai = 1;
  matrix.human.suspected_ai = 3;
  matrix.human.unknown = 4;

  matrix.ai.ai = 11;
  matrix.ai.human = 1;
  matrix.ai.unknown = 2;

  matrix.mixed.mixed = 1;
  matrix.mixed.human = 1;

  matrix.reposter.ai = 1;

  if (includeImported) {
    // Imported adds 12 profiled accounts: +4 human (total 30), +8 ai (total 22 >= 20) => total = 55
    matrix.human.human += 3;
    matrix.human.suspected_ai += 1;

    matrix.ai.ai += 6;
    matrix.ai.human += 1;
    matrix.ai.unknown += 1;
  }

  const humanTotal = Object.values(matrix.human).reduce((s, n) => s + n, 0);
  const aiTotal = Object.values(matrix.ai).reduce((s, n) => s + n, 0);
  const total = CLASSES.reduce(
    (sum, r) => sum + CLASSES.reduce((rowSum, c) => rowSum + matrix[r][c], 0),
    0,
  );

  const baseMismatches: AccuracyReport['mismatches'] = [
    {
      userId: '900003',
      handle: 'velvet_canvas99',
      name: 'Velvet Canvas',
      manual: 'human',
      auto: 'suspected_ai',
      by: 'rules',
      aiScore: 58,
      humanScore: 15,
      coverage: 0.62,
      codes: ['dimensions.sd.grid', 'activity.media.burst', 'custom.custom-mock-1'],
      imported: false,
      focus: true,
    },
    {
      userId: '900007',
      handle: 'mori_watercolor',
      name: '森の透明水彩',
      manual: 'human',
      auto: 'ai',
      by: 'rules',
      aiScore: 72,
      humanScore: 25,
      coverage: 0.91,
      codes: ['activity.media.burst', 'dimensions.sd.grid'],
      imported: false,
      focus: true,
    },
    {
      userId: '900008',
      handle: 'lin_sketchbook',
      name: '林栖草图本',
      manual: 'human',
      auto: 'unknown',
      by: 'rules',
      aiScore: 0,
      humanScore: 25,
      coverage: 0.38,
      codes: ['social.trusted.follow'],
      imported: false,
      focus: true,
    },
    {
      userId: '900001',
      handle: 'kiri_synthlab',
      name: 'Kiri AI Studio',
      manual: 'ai',
      auto: 'human',
      by: 'rules',
      aiScore: 18,
      humanScore: 55,
      coverage: 0.88,
      codes: ['social.trusted.follow', 'platform.human.comm'],
      imported: false,
      focus: true,
    },
    {
      userId: '900004',
      handle: 'atelier_hybrid',
      name: 'Nao / Mixed Media',
      manual: 'mixed',
      auto: 'human',
      by: 'model',
      aiScore: 42,
      humanScore: 55,
      coverage: 0.78,
      codes: ['platform.human.comm', 'social.trusted.follow'],
      imported: false,
      focus: false,
    },
    {
      userId: '900005',
      handle: 'daily_cat_reposts',
      name: 'Cute Anime Archive',
      manual: 'reposter',
      auto: 'ai',
      by: 'rules',
      aiScore: 66,
      humanScore: 0,
      coverage: 0.71,
      codes: ['activity.media.burst'],
      imported: false,
      focus: false,
    },
  ];

  const importedMismatches: AccuracyReport['mismatches'] = includeImported
    ? [
        {
          userId: '900002',
          handle: 'haru_inkwork',
          name: '春野ハル',
          manual: 'human',
          auto: 'suspected_ai',
          by: 'rules',
          aiScore: 48,
          humanScore: 20,
          coverage: 0.94,
          codes: ['dimensions.sd.grid', 'custom.custom-mock-1'],
          imported: true,
          focus: true,
        },
        {
          userId: '900006',
          handle: 'pastel_prompt',
          name: 'Pastel Dreams AI',
          manual: 'ai',
          auto: 'unknown',
          by: 'rules',
          aiScore: 20,
          humanScore: 10,
          coverage: 0.74,
          codes: ['custom.custom-legacy'],
          imported: true,
          focus: true,
        },
      ]
    : [];

  const mismatches = [...baseMismatches, ...importedMismatches].sort(
    (a, b) => Number(b.focus) - Number(a.focus),
  );

  return {
    at: MOCK_NOW,
    engineVersion: 1,
    viewer: 'preview_viewer',
    includeImported,
    total,
    imported: 12,
    noProfile: 5,
    pending: 9,
    matrix,
    misses: [
      { manual: 'human', auto: 'ai', count: matrix.human.ai, total: humanTotal, rate: makeRate(matrix.human.ai, humanTotal) },
      { manual: 'human', auto: 'suspected_ai', count: matrix.human.suspected_ai, total: humanTotal, rate: makeRate(matrix.human.suspected_ai, humanTotal) },
      { manual: 'human', auto: 'unknown', count: matrix.human.unknown, total: humanTotal, rate: makeRate(matrix.human.unknown, humanTotal) },
      { manual: 'ai', auto: 'human', count: matrix.ai.human, total: aiTotal, rate: makeRate(matrix.ai.human, aiTotal) },
      { manual: 'ai', auto: 'unknown', count: matrix.ai.unknown, total: aiTotal, rate: makeRate(matrix.ai.unknown, aiTotal) },
    ],
    mismatches,
    mismatchTotal: CLASSES.reduce(
      (sum, r) => sum + CLASSES.reduce((rowSum, c) => rowSum + (r === c ? 0 : matrix[r][c]), 0),
      0,
    ),
    rules: {
      humanAsAi: [
        { code: 'dimensions.sd.grid', side: 'ai', mismatched: includeImported ? 4 : 3, matched: 1 },
        { code: 'activity.media.burst', side: 'ai', mismatched: 2, matched: 2 },
        { code: 'custom.custom-mock-1', side: 'ai', mismatched: includeImported ? 2 : 1, matched: 0 },
        { code: 'social.trusted.follow', side: 'human', mismatched: 1, matched: 9 },
        { code: 'tweet.process.wip', side: 'human', mismatched: 0, matched: 12 },
      ],
      aiAsHuman: [
        { code: 'social.trusted.follow', side: 'human', mismatched: includeImported ? 2 : 1, matched: 0 },
        { code: 'platform.human.comm', side: 'human', mismatched: 1, matched: 1 },
        { code: 'custom.custom-legacy', side: 'human', mismatched: includeImported ? 1 : 0, matched: 0 },
      ],
    },
  };
}

export function createMockAccuracyExport(includeImported: boolean): string {
  const report = createMockAccuracyReport(includeImported);
  const weightByCode: Record<string, { side: Evidence['side']; weight: number }> = {
    'dimensions.sd.grid': { side: 'ai', weight: 28 },
    'activity.media.burst': { side: 'ai', weight: 20 },
    'social.trusted.follow': { side: 'human', weight: 40 },
    'platform.human.comm': { side: 'human', weight: 30 },
  };
  const samples = report.mismatches.map((m) => ({
    manual: m.manual,
    auto: m.auto,
    by: m.by,
    aiScore: m.aiScore,
    humanScore: m.humanScore,
    coverage: m.coverage,
    evidence: m.codes.map((code) => {
      const normalized = code.startsWith('custom.') ? 'custom' : code;
      const meta = weightByCode[code] ?? { side: 'ai' as const, weight: 25 };
      return { code: normalized, side: meta.side, weight: meta.weight };
    }),
  }));
  return JSON.stringify(
    {
      format: 'art-filter-accuracy/1',
      engineVersion: report.engineVersion,
      includeImported: report.includeImported,
      samples,
    },
    null,
    2,
  );
}
