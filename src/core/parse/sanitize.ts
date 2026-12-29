import { z } from 'zod';
import type { CaptureBatch, FollowList, SocialEdge, XTweet, XUser } from '../types';

/** 页面传来的和用户导入的数据都不可信：逐条校验、限长，不合格的丢掉 */
const uid = z.string().regex(/^\d{1,25}$/);
const text = (max: number) => z.string().transform((s) => s.slice(0, max));
const count = z.number().finite().nonnegative().nullable();
const time = z.number().finite().nullable();
const flag = z.boolean().nullable();
const list = <T extends z.ZodType>(item: T, max: number) => z.array(item).transform((a) => a.slice(0, max));

export const userSchema = z.object({
  id: uid, handle: z.string().regex(/^[A-Za-z0-9_]{1,15}$/), name: text(200).nullable(), bio: text(1000).nullable(), createdAt: time,
  website: text(500).nullable(), links: list(text(500), 20), followers: count, following: count, tweets: count, media: count,
  viewerFollows: flag, followsViewer: flag, blocking: flag, muting: flag, verified: flag,
  professional: text(80).nullable(), pinnedTweetId: uid.nullable(), avatar: text(500).nullable(),
  communities: list(text(300), 5).nullable().default(null), location: text(200).nullable().default(null),
}) satisfies z.ZodType<XUser, unknown>;
export const tweetSchema = z.object({
  id: uid, authorId: uid, createdAt: time, text: text(4000), lang: text(12).nullable(), hashtags: list(text(140), 40), links: list(text(500), 20),
  isRetweet: z.boolean(), isQuote: z.boolean(), isReply: z.boolean(), refTweetId: uid.nullable(), refAuthorId: uid.nullable(),
  media: list(z.object({ key: text(200), type: z.enum(['photo', 'video', 'gif']), url: text(500), width: count, height: count, alt: text(1000).nullable() }), 8),
  aiDisclosed: flag, aiSource: text(60).nullable(),
  // 旧版导出的文件没有这两项
  likes: count.default(null), views: count.default(null),
}) satisfies z.ZodType<XTweet, unknown>;
export const edgeSchema = z.object({
  from: uid, to: uid, kind: z.enum(['follow', 'retweet', 'quote']), tweetId: z.string().regex(/^\d{0,25}$/), at: z.number().finite(),
}) satisfies z.ZodType<SocialEdge, unknown>;

const listSchema = z.object({
  ownerId: uid.nullable(), ownerHandle: z.string().regex(/^[a-z0-9_]{1,15}$/).nullable(), outgoing: z.boolean(), known: z.boolean().optional(), ids: list(uid, 3000),
}) satisfies z.ZodType<FollowList, unknown>;
export function keepValid<T>(schema: z.ZodType<T, unknown>, items: unknown, max: number): T[] {
  if (!Array.isArray(items)) return [];
  return items.slice(0, max).flatMap((x) => { const r = schema.safeParse(x); return r.success ? [r.data] : []; });
}
const SOURCES = ['xhr', 'fetch', 'ssr', 'fiber'] as const;
export function sanitizeBatch(b: unknown): CaptureBatch | null {
  if (b === null || typeof b !== 'object') return null;
  const x = b as Partial<Record<keyof CaptureBatch, unknown>>;
  const source = SOURCES.find((s) => s === x.source);
  if (!source) return null;
  return {
    source, op: typeof x.op === 'string' ? x.op.replace(/[^\w-]/g, '').slice(0, 60) : '',
    users: keepValid(userSchema, x.users, 3000), tweets: keepValid(tweetSchema, x.tweets, 3000), edges: keepValid(edgeSchema, x.edges, 6000),
    list: listSchema.safeParse(x.list).data ?? null,
  };
}
