import { z } from 'zod';
import type { ImportResult } from '@/app/api';
import { reviveSettings, type Settings } from '@/core/settings';
import { edgeSchema, keepValid, tweetSchema, userSchema } from '@/core/parse/sanitize';
import { CLASSES } from '@/core/types';
import type { AppDb } from './schema';

const DAY = 864e5;
const AI_ERA = Date.UTC(2022, 7, 22);

/** 删一个人时连带删掉所有相关记录，不留孤儿 */
export async function removeUsers(db: AppDb, ids: string[]) {
  if (!ids.length) return;
  await db.transaction('rw', [db.users, db.viewer_relations, db.user_snapshots, db.tweets, db.relationships, db.verdicts, db.ai_cache, db.ai_tasks], async () => {
    await Promise.all([
      db.users.bulkDelete(ids), db.verdicts.bulkDelete(ids),
      db.viewer_relations.where('userId').anyOf(ids).delete(), db.user_snapshots.where('userId').anyOf(ids).delete(), db.tweets.where('authorId').anyOf(ids).delete(),
      db.relationships.where('from').anyOf(ids).delete(), db.relationships.where('to').anyOf(ids).delete(),
      db.ai_cache.where('userId').anyOf(ids).delete(), db.ai_tasks.where('userId').anyOf(ids).delete(),
    ]);
  });
}

/** 清掉一个人读到的内容和分析结果，好从头再读。手动指定、可信、口味和别人与此人的关注转发关系都留着 */
export async function resetUser(db: AppDb, id: string) {
  await db.transaction('rw', [db.users, db.viewer_relations, db.user_snapshots, db.tweets, db.verdicts, db.ai_cache, db.ai_tasks], async () => {
    await Promise.all([
      db.users.delete(id), db.verdicts.delete(id), db.viewer_relations.where('userId').equals(id).delete(), db.user_snapshots.where('userId').equals(id).delete(),
      db.tweets.where('authorId').equals(id).delete(), db.ai_cache.where('userId').equals(id).delete(), db.ai_tasks.where('userId').equals(id).delete(),
    ]);
  });
}

export async function cleanup(db: AppDb, s: Pick<Settings, 'retentionDays' | 'maxUsers'>, now: number) {
  const limit = now - s.retentionDays * DAY;
  const keep = new Set([...(await db.trusted_artists.toCollection().primaryKeys()), ...(await db.manual_overrides.toArray()).map((o) => o.userId), ...(await db.taste.toCollection().primaryKeys())]);
  // AI 绘画流行前的作品是难得的手绘证据，不按时间清
  const removedTweets = await db.tweets.where('seenAt').below(limit).filter((t) => !keep.has(t.authorId) && !(t.createdAt !== null && t.createdAt < AI_ERA && t.media.length > 0)).delete();

  const old = (await db.users.where('lastSeen').below(limit).primaryKeys()).filter((id) => !keep.has(id));
  const over = (await db.users.count()) - old.length - s.maxUsers;
  if (over > 0) {
    const gone = new Set(old);
    old.push(...(await db.users.orderBy('lastSeen').filter((u) => !keep.has(u.id) && !gone.has(u.id)).limit(over).primaryKeys()));
  }
  for (let i = 0; i < old.length; i += 500) await removeUsers(db, old.slice(i, i + 500));
  await db.relationships.where('at').below(limit).filter((e) => !keep.has(e.from)).delete();
  await db.ai_cache.where('expiresAt').below(now).delete();
  await thinSnapshots(db, now);
  return { removedUsers: old.length, removedTweets };
}
/** 降采样：90 天以前每周留一个，一年以前每月留一个 */
async function thinSnapshots(db: AppDb, now: number) {
  const drop: [string, number][] = [];
  let prev: { userId: string; bucket: number } | null = null;
  await db.user_snapshots.orderBy('[userId+at]').each((x) => {
    const age = now - x.at;
    if (age < 90 * DAY) return;
    const bucket = Math.floor(x.at / ((age > 365 * DAY ? 30 : 7) * DAY)) * (age > 365 * DAY ? -1 : 1);
    if (prev && prev.userId === x.userId && prev.bucket === bucket) drop.push([x.userId, x.at]);
    else prev = { userId: x.userId, bucket };
  });
  await db.user_snapshots.bulkDelete(drop);
}

// ---- 导入导出 ----
/** 改名前就在用，不能改：改了旧备份就导不进来 */
const FORMAT = 'x-art-filter';
const id = z.string().regex(/^\d{1,25}$/);
const nullable = z.number().finite().nullable();
const flag = z.boolean().nullable();
const userRow = userSchema.omit({ viewerFollows: true, followsViewer: true, blocking: true, muting: true }).extend({ firstSeen: z.number(), lastSeen: z.number(), previousHandles: z.array(z.string().max(15)).max(10) });
const snapshotRow = z.object({ userId: id, at: z.number().finite(), media: nullable, tweets: nullable, followers: nullable });
const relationRow = z.object({ viewer: z.string().regex(/^[a-z0-9_]{1,15}$/), userId: id, viewerFollows: flag, followsViewer: flag, blocking: flag, muting: flag, at: z.number() });
const overrideRow = z.object({ scope: z.string().regex(/^(?:global|[a-z0-9_]{1,15})$/), userId: id, handle: z.string().max(15), classification: z.enum(CLASSES), note: z.string().max(500), at: z.number() });
const trustedRow = z.object({ userId: id, handle: z.string().max(15), note: z.string().max(500), at: z.number(), auto: z.boolean().optional() });
const skipRow = z.object({ userId: id, at: z.number() });
const pendingRow = z.object({ handleLower: z.string().regex(/^[a-z0-9_]{1,15}$/), target: z.enum(['ai', 'human', 'trusted']), at: z.number() });
const tasteRow = z.object({ userId: id, liked: z.boolean(), at: z.number() });
const MAX = 2_000_000;

/** 导出不含 API 密钥（密钥从不进设置），也不含 AI 缓存和可重算的结论 */
export async function exportData(db: AppDb, settings: Settings, opts: { includeTweets: boolean }): Promise<string> {
  const [taste, trustSkip] = await Promise.all([db.taste.toArray(), db.trust_skip.toArray()]);
  const [users, snapshots, relations, overrides, trusted, pending, edges, tweets] = await Promise.all([
    db.users.toArray(), db.user_snapshots.toArray(), db.viewer_relations.toArray(), db.manual_overrides.toArray(), db.trusted_artists.toArray(), db.pending_list.toArray(),
    db.relationships.toArray(), opts.includeTweets ? db.tweets.toArray() : Promise.resolve([]),
  ]);
  return JSON.stringify({
    format: FORMAT, version: 1, exportedAt: new Date().toISOString(), settings,
    users: users.map(({ model: _m, pixiv: _x, fans: _f, known: _k, lastSnapshot: _s, handleLower: _h, ...u }) => u), snapshots, relations, overrides, trusted, trustSkip, taste, pending, edges, tweets: tweets.map(({ mediaKeys: _k, ...t }) => t),
  });
}

export async function importData(db: AppDb, json: string, mode: 'merge' | 'replace'): Promise<ImportResult & { settings: Settings | null }> {
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(json) as Record<string, unknown>; } catch { throw new Error('文件不是有效的 JSON'); }
  if (raw?.format !== FORMAT) throw new Error('这不是 Art Filter for Twitter 导出的文件');
  if (raw.version !== 1) throw new Error('这个文件来自更新的版本，请先更新扩展');
  const size = (k: string) => (Array.isArray(raw[k]) ? (raw[k] as unknown[]).length : 0);
  const users = keepValid(userRow, raw.users, MAX), snapshots = keepValid(snapshotRow, raw.snapshots, MAX), relations = keepValid(relationRow, raw.relations, MAX);
  const overrides = keepValid(overrideRow, raw.overrides, MAX), trusted = keepValid(trustedRow, raw.trusted, MAX), pending = keepValid(pendingRow, raw.pending, MAX);
  const taste = keepValid(tasteRow, raw.taste, MAX), trustSkip = keepValid(skipRow, raw.trustSkip, MAX);
  const edges = keepValid(edgeSchema, raw.edges, MAX), tweets = keepValid(tweetSchema.extend({ seenAt: z.number() }), raw.tweets, MAX);
  const total = ['users', 'snapshots', 'relations', 'overrides', 'trusted', 'taste', 'pending', 'edges', 'tweets'].reduce((n, k) => n + size(k), 0);
  const valid = users.length + snapshots.length + relations.length + overrides.length + trusted.length + taste.length + pending.length + edges.length + tweets.length;
  if (total > 0 && valid === 0) throw new Error('文件里没有一条能识别的数据，没有做任何改动');
  let updated = 0;

  await db.transaction('rw', db.tables, async () => {
    if (mode === 'replace') await Promise.all(db.tables.map((t) => t.clear()));
    const have = await db.users.bulkGet(users.map((u) => u.id));
    // 合并时保留较新的一份
    const put = users.filter((u, i) => !have[i] || have[i]!.lastSeen < u.lastSeen);
    updated += have.filter(Boolean).length;
    const lastSnap = new Map<string, { at: number; media: number }>();
    for (const x of snapshots) if (x.media !== null && x.at > (lastSnap.get(x.userId)?.at ?? 0)) lastSnap.set(x.userId, { at: x.at, media: x.media });
    await db.users.bulkPut(put.map((u) => ({ ...u, handleLower: u.handle.toLowerCase(), lastSnapshot: lastSnap.get(u.id) ?? null, model: null })));
    await db.user_snapshots.bulkPut(snapshots);
    await db.viewer_relations.bulkPut(relations);
    const mine = await db.manual_overrides.bulkGet(overrides.map((o) => [o.scope, o.userId] as [string, string]));
    await db.manual_overrides.bulkPut(overrides.filter((o, i) => !mine[i] || mine[i]!.at < o.at));
    // 本机手动加的，不被备份里自动加的盖掉
    const listed = await db.trusted_artists.bulkGet(trusted.map((t) => t.userId));
    await db.trusted_artists.bulkPut(trusted.filter((t, i) => !t.auto || !listed[i]));
    await db.trust_skip.bulkPut(trustSkip);
    await db.pending_list.bulkPut(pending);
    await db.taste.bulkPut(taste);
    await db.relationships.bulkPut(edges);
    await db.tweets.bulkPut(tweets.map((t) => ({ ...t, mediaKeys: t.media.map((m) => m.key) })));
  });
  // 旧备份缺少后来新增的设置，用默认值补，不整份丢掉
  const settings = mode === 'replace' && raw.settings !== null && typeof raw.settings === 'object' ? reviveSettings(raw.settings) : null;
  return { added: valid - updated, updated, skipped: total - valid, settings };
}
