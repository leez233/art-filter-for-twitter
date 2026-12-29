import type { CaptureBatch, FollowList, SocialEdge, XTweet, XUser } from '../types';
import { dict, HANDLE, id, str, type Dict } from './read';
import { parseTweet } from './tweet';
import { mergeUser, parseUser } from './user';

export interface HarvestContext {
  op: string;
  /** 请求变量里的 userId 或 screenName：关注 / 粉丝名单属于谁 */
  subject: Subject;
  now: number;
}
export interface Subject { id: string | null; handle: string | null }
export const NO_SUBJECT: Subject = { id: null, handle: null };
export type Harvest = Omit<CaptureBatch, 'source'>;

const MAX_NODES = 150_000;
/** 推荐模块里的人不是列表成员 */
const SKIP_COMPONENTS = new Set(['suggest_who_to_follow', 'related_tweet']);

/**
 * 不依赖接口名和层级，按对象自身的形状认出用户和推文，X 改接口名也能用。
 * 用显式栈遍历并限制节点数，避免超大响应卡住页面。
 */
export function harvest(root: unknown, ctx: HarvestContext): Harvest {
  const users = new Map<string, XUser>();
  const tweets = new Map<string, XTweet>();
  const listed = new Set<string>();
  const stack: unknown[] = [root];
  const seen = new Set<object>();

  for (let budget = MAX_NODES; stack.length && budget > 0; budget--) {
    const n = stack.pop();
    if (n === null || typeof n !== 'object' || seen.has(n)) continue;
    seen.add(n);
    if (Array.isArray(n)) {
      for (const v of n) if (v !== null && typeof v === 'object') stack.push(v);
      continue;
    }
    const d = n as Dict;
    const component = dict(d.clientEventInfo ?? d.client_event_info)?.component;
    if (typeof component === 'string' && SKIP_COMPONENTS.has(component)) continue;

    if (d.__typename === 'TimelineUser' || d.itemType === 'TimelineUser') {
      const uid = id(dict(dict(d.user_results)?.result)?.rest_id);
      if (uid) listed.add(uid);
    }
    const tweet = parseTweet(d);
    if (tweet) {
      const old = tweets.get(tweet.id);
      // 同一条推文可能先遇到残缺版本
      if (!old || old.media.length < tweet.media.length || (old.aiDisclosed === null && tweet.aiDisclosed !== null)) tweets.set(tweet.id, tweet);
    } else {
      const user = parseUser(d);
      if (user) users.set(user.id, users.has(user.id) ? mergeUser(users.get(user.id)!, user) : user);
    }
    for (const v of Object.values(d)) if (v !== null && typeof v === 'object') stack.push(v);
  }
  const list = [...tweets.values()];
  return { op: ctx.op, users: [...users.values()], tweets: list, edges: tweetEdges(list, ctx.now), list: followList(ctx, listed) };
}

function tweetEdges(tweets: XTweet[], now: number): SocialEdge[] {
  return tweets.flatMap((t) =>
    t.refAuthorId && t.refAuthorId !== t.authorId && (t.isRetweet || t.isQuote)
      ? [{ from: t.authorId, to: t.refAuthorId, kind: t.isRetweet ? ('retweet' as const) : ('quote' as const), tweetId: t.id, at: t.createdAt ?? now }]
      : [],
  );
}

/** 旧版 Following / Followers / FollowersYouKnow / BlueVerifiedFollowers，新版 followingQuery / followersQuery / verifiedFollowersQuery / followersYouFollowQuery（2026-12-29 实测）。userFollowers 是页头资料，不是名单 */
function followList({ op, subject }: HarvestContext, listed: Set<string>): FollowList | null {
  const outgoing = /^following/i.test(op);
  if (/^userFollowers$/i.test(op)) return null;
  if ((!outgoing && !/followers/i.test(op)) || (!subject.id && !subject.handle) || !listed.size) return null;
  return { ownerId: subject.id, ownerHandle: subject.handle, outgoing, known: /you_?(?:know|follow)/i.test(op), ids: [...listed].filter((u) => u !== subject.id) };
}

/** https://x.com/i/api/graphql/<hash>/Following 或 https://api.x.com/graphql/<hash>/followingQuery */
export function operationOf(url: string): string {
  return (/\/graphql\/[^/]+\/([^/?#]+)/.exec(url)?.[1] ?? '').replace(/Query$/, '');
}
/** 只取名单主人的 ID 或用户名，请求里的其他内容一概不看 */
export function subjectOf(url: string, body?: unknown): Subject {
  const read = (s: string | null): Subject => {
    if (!s) return NO_SUBJECT;
    try {
      const v = dict(JSON.parse(s));
      const vars = dict(v?.variables) ?? v;
      const handle = str(vars?.screenName, vars?.screen_name);
      return { id: id(vars?.userId, vars?.user_id, vars?.rest_id), handle: handle && HANDLE.test(handle) ? handle.toLowerCase() : null };
    } catch { return NO_SUBJECT; }
  };
  const q = url.indexOf('variables=');
  const fromUrl = q < 0 ? NO_SUBJECT : read(new URL(url, 'https://x.com').searchParams.get('variables'));
  return fromUrl.id || fromUrl.handle ? fromUrl : typeof body === 'string' && body.length < 20_000 ? read(body) : NO_SUBJECT;
}
