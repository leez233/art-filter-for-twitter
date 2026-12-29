import Dexie, { type EntityTable, type Table } from 'dexie';
import type { AiTaskView, AiUsageDay } from '@/app/api';
import type { Discovery, Tier } from '@/core/discover';
import type { ModelResult, PixivCheck, Fans, Known, Override, SocialEdge, Snapshot, Verdict, XTweet, XUser } from '@/core/types';

/** 与登录账号无关的公开资料；关注、屏蔽等状态在 viewer_relations */
export type UserRecord = Omit<XUser, 'viewerFollows' | 'followsViewer' | 'blocking' | 'muting'> & {
  handleLower: string;
  firstSeen: number;
  lastSeen: number;
  previousHandles: string[];
  /** 上次计数快照，免得每次入库都去查 */
  lastSnapshot: { at: number; media: number } | null;
  /** 最近一次模型结果；简介变化后作废 */
  model: ModelResult | null;
  pixiv?: PixivCheck | null;
  fans?: Fans | null;
  known?: Known | null;
};
export interface ViewerRelation {
  viewer: string; userId: string;
  viewerFollows: boolean | null; followsViewer: boolean | null; blocking: boolean | null; muting: boolean | null;
  at: number;
}
export type TweetRecord = XTweet & { mediaKeys: string[]; seenAt: number };
export type EdgeRecord = SocialEdge;
/** 列表页要排序筛选的字段平铺在外面；sources 供按证据筛选 */
export type VerdictRecord = Verdict & {
  /** 按哪个登录账号算的：“你认识的关注者”等因人而异。0.6.3 之前的记录没有 */
  viewer?: string | null;
  sources: string[]; mediaPerDay30: number | null; trustedFollowers: number;
  /** 发现标签；0.2.0 之前的记录没有，重算后补上 */
  tier?: Tier | null; discoverScore?: number; discovery?: Discovery;
};
/** auto：插件按证据自动加入的；你手动加的没有这一项 */
export interface TrustedRecord { userId: string; handle: string; note: string; at: number; auto?: boolean }
/** 你从可信名单里移除过的人，不再自动加回来 */
export interface TrustSkip { userId: string; at: number }
/** 你对画师的口味：喜欢，或不合口味（发现页不再推荐） */
export interface TasteRecord { userId: string; liked: boolean; at: number }
/** 只有用户名、还没见过数字 ID 的名单条目；见到本人后转成正式记录 */
export interface PendingListEntry { handleLower: string; target: 'ai' | 'human' | 'trusted'; at: number }

export interface AiTaskRecord extends AiTaskView {
  /** userId + kind + 缓存键，用于去重 */
  dedupeKey: string;
  profileId: string;
  priority: number;
  notBefore: number;
  auto: boolean;
  /** 不用旧结果。拿到新结果并存好后清除，中断重跑时不会重复花钱 */
  force?: boolean;
  /** 分析时手头有多少条此人的原创推文，用来判断资料是不是多了很多 */
  seen?: number;
}
export interface AiCacheRecord {
  /** 配置、模型、提示词版本、输入摘要共同决定 */
  key: string;
  userId: string;
  kind: 'text' | 'vision';
  result: ModelResult;
  createdAt: number;
  expiresAt: number;
}

export class AppDb extends Dexie {
  users!: EntityTable<UserRecord, 'id'>;
  viewer_relations!: Table<ViewerRelation, [string, string]>;
  user_snapshots!: Table<Snapshot, [string, number]>;
  tweets!: EntityTable<TweetRecord, 'id'>;
  relationships!: Table<EdgeRecord, [string, string, string, string]>;
  verdicts!: EntityTable<VerdictRecord, 'userId'>;
  manual_overrides!: Table<Override, [string, string]>;
  trusted_artists!: EntityTable<TrustedRecord, 'userId'>;
  trust_skip!: EntityTable<TrustSkip, 'userId'>;
  taste!: EntityTable<TasteRecord, 'userId'>;
  pending_list!: Table<PendingListEntry, [string, string]>;
  ai_cache!: EntityTable<AiCacheRecord, 'key'>;
  ai_tasks!: EntityTable<AiTaskRecord, 'id'>;
  ai_usage!: Table<AiUsageDay, [string, string]>;

  /** 数据库名沿用改名前的，不能改：改了用户的数据就读不到 */
  constructor(name = 'x-art-filter') {
    super(name);
    this.version(1).stores({
      users: 'id, handleLower, lastSeen, followers',
      viewer_relations: '[viewer+userId], userId',
      user_snapshots: '[userId+at], at',
      tweets: 'id, authorId, seenAt, refAuthorId, *mediaKeys',
      relationships: '[from+to+kind+tweetId], from, to, at',
      verdicts: 'userId, classification, aiScore, humanScore, mediaPerDay30, by, *sources',
      manual_overrides: '[scope+userId], userId, at',
      trusted_artists: 'userId, at',
      pending_list: '[handleLower+target], handleLower',
      ai_cache: 'key, userId, expiresAt',
      ai_tasks: 'id, status, userId, dedupeKey, updatedAt',
      ai_usage: '[day+profileId], day',
    });
    this.version(2).stores({
      verdicts: 'userId, classification, aiScore, humanScore, mediaPerDay30, by, *sources, tier, discoverScore',
      taste: 'userId, at',
    });
    this.version(3).stores({ trust_skip: 'userId' });
  }
}
export const db = new AppDb();
