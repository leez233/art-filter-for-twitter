import { mergeUser } from '@/core/parse';
import type { CaptureBatch, XTweet, XUser } from '@/core/types';
import type { AppDb, TweetRecord, UserRecord } from './schema';

const HOUR = 36e5;
const SNAPSHOT_GAP = 20 * HOUR;
/** 短时间内大幅变化（例如批量删帖）也记一次 */
const SNAPSHOT_JUMP = 20;
const TOUCH_GAP = HOUR;

const identity = (u: Pick<XUser, 'handle' | 'name' | 'bio' | 'website' | 'links' | 'createdAt' | 'professional' | 'communities' | 'location'>) =>
  JSON.stringify([u.handle, u.name, u.bio, u.website, u.links, u.createdAt, u.professional, u.communities ?? null, u.location ?? null]);
/** 各渠道读到的完整程度不同：空的不覆盖已有的，正文和图片取更全的那份 */
export function mergeTweet(a: XTweet, b: XTweet): XTweet {
  const old = new Map(a.media.map((m) => [m.key, m])), add = new Map(b.media.map((m) => [m.key, m]));
  const media = (b.media.length >= a.media.length ? b.media : a.media).map(({ key }) => {
    const x = old.get(key), y = add.get(key);
    return x && y ? { ...y, width: y.width ?? x.width, height: y.height ?? x.height, alt: y.alt ?? x.alt } : (y ?? x)!;
  });
  const said = b.aiDisclosed !== null ? b : a, words = b.text.length >= a.text.length ? b : a;
  return {
    ...b, media, text: words.text, hashtags: words.hashtags, links: words.links, aiDisclosed: said.aiDisclosed, aiSource: said.aiSource,
    createdAt: b.createdAt ?? a.createdAt, lang: b.lang ?? a.lang, likes: b.likes ?? a.likes, views: b.views ?? a.views, refTweetId: b.refTweetId ?? a.refTweetId, refAuthorId: b.refAuthorId ?? a.refAuthorId,
  };
}
/** 影响判断的内容。图片网址、浏览数变了不算 */
const substance = (t: XTweet) => JSON.stringify([t.text, t.hashtags, t.links, t.aiDisclosed, t.aiSource, t.createdAt, t.refAuthorId, t.media.map((m) => [m.key, m.width, m.height])]);
const richer = (a: XTweet, b: XTweet) => substance(a) !== substance(b) || (b.likes !== null && b.likes > (a.likes ?? -1) * 1.2 + 5);

export interface IngestResult {
  /** 这批里出现过的作者 */
  seen: string[];
  /** 证据有变化、需要重新判断的 */
  changed: Set<string>;
}

/** 合并、去重、批量写入。没有变化的不写，减少磁盘压力 */
export async function ingest(db: AppDb, viewer: string | null, batches: CaptureBatch[], now: number): Promise<IngestResult> {
  const users = new Map<string, XUser>();
  const tweets = new Map<string, XTweet>();
  for (const b of batches) {
    for (const u of b.users) users.set(u.id, users.has(u.id) ? mergeUser(users.get(u.id)!, u) : u);
    for (const t of b.tweets) { const old = tweets.get(t.id); tweets.set(t.id, old ? mergeTweet(old, t) : t); }
  }
  const edges = batches.flatMap((b) => b.edges);
  const changed = new Set<string>();

  await db.transaction('rw', [db.users, db.viewer_relations, db.user_snapshots, db.tweets, db.relationships, db.manual_overrides, db.trusted_artists, db.trust_skip, db.pending_list], async () => {
    const list = [...users.values()];
    const olds = await db.users.bulkGet(list.map((u) => u.id));
    const put: UserRecord[] = [];
    list.forEach((u, i) => {
      const { viewerFollows: _a, followsViewer: _b, blocking: _c, muting: _d, ...pub } = u;
      const old = olds[i];
      const next: UserRecord = old
        ? { ...mergeUser(old as UserRecord & XUser, { ...pub, viewerFollows: null, followsViewer: null, blocking: null, muting: null }) }
        : { ...pub, handleLower: '', firstSeen: now, lastSeen: now, previousHandles: [], lastSnapshot: null, model: null };
      next.handleLower = next.handle.toLowerCase();
      if (old && old.handle !== next.handle) next.previousHandles = [...new Set([old.handle, ...old.previousHandles])].filter((h) => h !== next.handle).slice(0, 10);
      if (old && old.bio !== next.bio) next.model = null;
      const isNew = !old || identity(old) !== identity(next);
      const last = old?.lastSnapshot ?? null;
      const snap = u.media !== null && (!last || now - last.at >= SNAPSHOT_GAP || (now - last.at >= HOUR && Math.abs(u.media - last.media) >= SNAPSHOT_JUMP));
      if (snap) next.lastSnapshot = { at: now, media: u.media! };
      if (isNew || snap) changed.add(u.id);
      if (isNew || snap || now - old!.lastSeen > TOUCH_GAP) { next.lastSeen = now; put.push(next); }
    });
    await db.users.bulkPut(put);
    await db.user_snapshots.bulkPut(put.filter((u) => u.lastSnapshot?.at === now).map((u) => ({ userId: u.id, at: now, media: u.lastSnapshot!.media, tweets: u.tweets, followers: u.followers })));

    if (viewer) {
      const rel = list.filter((u) => u.viewerFollows !== null || u.followsViewer !== null || u.blocking !== null || u.muting !== null);
      const before = await db.viewer_relations.bulkGet(rel.map((u) => [viewer, u.id] as [string, string]));
      await db.viewer_relations.bulkPut(rel.map((u, i) => ({
        viewer, userId: u.id, at: now,
        viewerFollows: u.viewerFollows ?? before[i]?.viewerFollows ?? null, followsViewer: u.followsViewer ?? before[i]?.followsViewer ?? null,
        blocking: u.blocking ?? before[i]?.blocking ?? null, muting: u.muting ?? before[i]?.muting ?? null,
      })));
    }

    const tw = [...tweets.values()];
    const known = await db.tweets.bulkGet(tw.map((t) => t.id));
    const fresh: TweetRecord[] = tw.flatMap((raw, i) => {
      const old = known[i], t = old ? mergeTweet(old, raw) : raw;
      return old && !richer(old, t) ? [] : [{ ...t, mediaKeys: t.media.map((m) => m.key), seenAt: old?.seenAt ?? now }];
    });
    await db.tweets.bulkPut(fresh);
    for (const t of fresh) changed.add(t.authorId);

    for (const { list: l } of batches) {
      if (!l) continue;
      // 此时本批用户已入库；主人还没见过就先放弃，下次再看这个名单会补上
      const owner = l.ownerId ?? (await db.users.where('handleLower').equals(l.ownerHandle!).sortBy('lastSeen')).at(-1)?.id;
      if (owner) for (const x of l.ids) if (x !== owner) edges.push({ from: l.outgoing ? owner : x, to: l.outgoing ? x : owner, kind: 'follow', tweetId: '', at: now });
    }
    if (edges.length) {
      const have = await db.relationships.bulkGet(edges.map((e) => [e.from, e.to, e.kind, e.tweetId] as [string, string, string, string]));
      await db.relationships.bulkPut(edges);
      edges.forEach((e, i) => { if (!have[i]) { changed.add(e.to); if (e.kind === 'retweet') changed.add(e.from); } });
    }

    // 只有用户名的名单条目，见到本人后换成数字 ID
    const pending = put.length ? await db.pending_list.where('handleLower').anyOf(put.map((u) => u.handleLower)).toArray() : [];
    for (const p of pending) {
      const u = put.find((x) => x.handleLower === p.handleLower)!;
      if (p.target === 'trusted') await db.trusted_artists.put({ userId: u.id, handle: u.handle, note: '导入', at: p.at });
      if (p.target === 'trusted') await db.trust_skip.delete(u.id);
      // 可信只是可信，不顺带指定成手绘，否则移出可信后还锁着
      if (p.target !== 'trusted' && !(await db.manual_overrides.get(['global', u.id]))) await db.manual_overrides.put({ scope: 'global', userId: u.id, handle: u.handle, classification: p.target === 'ai' ? 'ai' : 'human', note: '导入', at: p.at });
      await db.pending_list.delete([p.handleLower, p.target]);
      changed.add(u.id);
      if (p.target === 'trusted') for (const e of await db.relationships.where('from').equals(u.id).toArray()) changed.add(e.to);
    }
  });
  return { seen: list(users, tweets), changed };
}
const list = (users: Map<string, XUser>, tweets: Map<string, XTweet>) => [...new Set([...users.keys(), ...[...tweets.values()].map((t) => t.authorId)])];
