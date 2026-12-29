/**
 * 全项目共用的数据类型。约定：
 * - 数字 ID 一律用字符串，避免精度损失。
 * - 没读到的字段是 null，绝不用 0 / false 顶替。
 * - 时间一律是毫秒时间戳。
 */

export interface XUser {
  id: string;
  handle: string;
  name: string | null;
  bio: string | null;
  createdAt: number | null;
  website: string | null;
  /** 简介和网站里展开后的链接 */
  links: string[];
  followers: number | null;
  following: number | null;
  tweets: number | null;
  /** 累计媒体推文数。不等于原创插画数 */
  media: number | null;
  viewerFollows: boolean | null;
  followsViewer: boolean | null;
  blocking: boolean | null;
  muting: boolean | null;
  verified: boolean | null;
  professional: string | null;
  pinnedTweetId: string | null;
  avatar: string | null;
  /** 主页上展示的群组名。没打开过主页为 null；旧记录没有这一项 */
  communities?: string[] | null;
  /** 所在地栏。很多画师把「AI学習禁止」写在这里；旧记录没有这一项 */
  location?: string | null;
}

export type MediaType = 'photo' | 'video' | 'gif';
export interface XMedia {
  key: string;
  type: MediaType;
  url: string;
  width: number | null;
  height: number | null;
  alt: string | null;
}

export interface XTweet {
  id: string;
  authorId: string;
  createdAt: number | null;
  text: string;
  lang: string | null;
  hashtags: string[];
  links: string[];
  isRetweet: boolean;
  isQuote: boolean;
  isReply: boolean;
  /** 被转发或被引用的推文及其作者 */
  refTweetId: string | null;
  refAuthorId: string | null;
  media: XMedia[];
  /** X 的 AI 内容披露。只说明这条推文，不说明作者 */
  aiDisclosed: boolean | null;
  /** 已知取值 UserDeclared / C2paClient / GrokSignature，X 可能新增 */
  aiSource: string | null;
  /** 见到时的点赞和浏览数 */
  likes: number | null;
  views: number | null;
}

export type EdgeKind = 'follow' | 'retweet' | 'quote';
/** 有方向：from 关注 / 转发 / 引用了 to */
export interface SocialEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  /** 转发和引用按推文去重；关注为 '' */
  tweetId: string;
  at: number;
}

export interface CaptureBatch {
  source: 'xhr' | 'fetch' | 'ssr' | 'fiber';
  /** GraphQL 操作名，读不到为 '' */
  op: string;
  users: XUser[];
  tweets: XTweet[];
  edges: SocialEdge[];
  /** 关注 / 粉丝名单。新版接口只给主人的用户名，入库时再换成数字 ID */
  list: FollowList | null;
}
export interface FollowList {
  ownerId: string | null;
  ownerHandle: string | null;
  /** true：主人关注了这些人；false：这些人关注了主人 */
  outgoing: boolean;
  /** “你认识的关注者”：只含当前登录账号关注的人 */
  known?: boolean;
  ids: string[];
}

/** media_count / statuses_count 的一次采样 */
export interface Snapshot {
  userId: string;
  at: number;
  media: number | null;
  tweets: number | null;
  followers: number | null;
}

// ---- 证据与结论 ----

export const CLASSES = ['human', 'ai', 'suspected_ai', 'mixed', 'unknown', 'non_artist', 'reposter'] as const;
export type Classification = (typeof CLASSES)[number];

export type EvidenceSource =
  | 'bio' | 'tweet' | 'disclosure' | 'activity' | 'platform' | 'social' | 'pixiv' | 'process' | 'history' | 'dimensions' | 'model' | 'user';

export interface Evidence {
  /** 稳定代码，例如 'bio.ai.explicit'，用于筛选和按规则调权重 */
  code: string;
  /** context 只作说明，不计分 */
  side: 'ai' | 'human' | 'mixed' | 'context';
  /** decisive 单条即可定论；其余只能累加 */
  strength: 'decisive' | 'strong' | 'medium' | 'weak';
  /** 0–100，已乘用户权重 */
  weight: number;
  source: EvidenceSource;
  /** 给人看的中文理由，具体到命中了什么 */
  detail: string;
  /** 证据对应的时间；不适用为 null */
  at: number | null;
  tweetIds?: string[];
}

export interface Verdict {
  userId: string;
  classification: Classification;
  /** 两个分数独立累计，互不抵扣。是评分，不是概率 */
  aiScore: number;
  humanScore: number;
  /** 0–1，手头资料有多全 */
  coverage: number;
  evidence: Evidence[];
  by: 'user' | 'rules' | 'model';
  at: number;
  engineVersion: number;
}

export interface TrustedLink { id: string; handle: string | null; followingCount: number | null; at: number; count: number; /** 插件自动加入的可信画师，分量打折 */ auto?: boolean }
export interface SocialSummary {
  /** 主动关注了此人的可信画师 */
  trustedFollowers: TrustedLink[];
  /** 转发过此人作品的可信画师（引用可能是批评，不计入） */
  trustedRetweeters: TrustedLink[];
  /** 已确认的 AI 创作者里，此人转发过谁 */
  retweetedAi: TrustedLink[];
}

export interface ModelResult {
  classification: Classification;
  aiScore: number;
  humanScore: number;
  evidence: string[];
  counterEvidence: string[];
  missingInformation: string[];
  requiresVisualReview: boolean;
  /** 看图时给的作品水平 0–10；没看图为 null。旧结果没有这一项 */
  quality?: number | null;
  usedVision: boolean;
  model: string;
  at: number;
}

/** checked 是抽查的件数；ai / nonAi 是作者自己标的；early 是 2022-08-22 之前的作品数 */
export interface PixivCheck { id: string; total: number; checked: number; ai: number; nonAi: number; early: number; at: number }

/** 关注此人的抽样。ids 只用来累计去重 */
export interface Fans { ids: string[]; n: number; artists: number; /** 按分量加起来的人数 */ points: number; at: number; /** 算作画师的是谁、各占多少分量，去重时按人扣。0.6.5 之前的记录没有 */ who?: Record<string, number> }
/** 你关注的人里，有谁也关注了此人。换了登录账号就不作数 */
export interface Known { viewer: string; ids: string[]; artists: string[]; at: number }
export interface Override {
  /** 'global' 或 X 登录账号的小写用户名 */
  scope: string;
  userId: string;
  handle: string;
  classification: Classification;
  note: string;
  at: number;
}

/** 检测引擎的全部输入。引擎是纯函数，不碰数据库、网络和页面 */
export interface Dossier {
  user: XUser;
  /** 本机见过的此人推文，含转推 */
  tweets: XTweet[];
  snapshots: Snapshot[];
  social: SocialSummary;
  model: ModelResult | null;
  override: Override | null;
  /** Pixiv 上作者自己标的 AI 与否；没核对过为空 */
  pixiv?: PixivCheck | null;
  /** 关注此人的人里有多少画师；没看过关注者列表为空 */
  fans?: Fans | null;
  known?: Known | null;
  now: number;
}
