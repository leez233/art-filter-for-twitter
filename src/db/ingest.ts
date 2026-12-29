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
const richer = (a: XTweet, b: XTweet) => (a.aiDisclosed === null && b.aiDisclosed !== null) || (!a.aiDisclosed && b.aiDisclosed === true) || b.media.length > a.media.length || (b.likes !== null && b.likes > (a.likes ?? -1) * 1.2 + 5) || b.text.length > a.text.length;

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
    for (const t of b.tweets) { const old = tweets.get(t.id); if (!old || richer(old, t)) tweets.set(t.id, t); }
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
    const fresh: TweetRecord[] = tw.flatMap((t, i) => (known[i] && !richer(known[i]!, t) ? [] : [{ ...t, mediaKeys: t.media.map((m) => m.key), seenAt: known[i]?.seenAt ?? now }]));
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
      if (!(await db.manual_overrides.get(['global', u.id]))) await db.manual_overrides.put({ scope: 'global', userId: u.id, handle: u.handle, classification: p.target === 'ai' ? 'ai' : 'human', note: '导入', at: p.at });
      await db.pending_list.delete([p.handleLower, p.target]);
      changed.add(u.id);
    }
  });
  return { seen: list(users, tweets), changed };
}
const list = (users: Map<string, XUser>, tweets: Map<string, XTweet>) => [...new Set([...users.keys(), ...[...tweets.values()].map((t) => t.authorId)])];
