import type { Overview, UserQuery, UserRow } from '@/app/api';
import { CLASSES, type Classification } from '@/core/types';
import type { AppDb, UserRecord, VerdictRecord } from '@/db/schema';
import { reasonsOf } from './engine';

const USER_SORTS = { lastSeen: 'lastSeen', followers: 'followers', handle: 'handleLower' } as const;

/** 符合条件的所有人，按排序。只取 ID，不把整库读进内存 */
export async function queryIds(db: AppDb, q: UserQuery): Promise<string[]> {
  const sort = q.sort ?? 'lastSeen';
  const desc = q.desc ?? true;
  const search = q.search?.trim().replace(/^@/, '').toLowerCase() ?? '';
  const matchUser = (u: UserRecord) => !search || u.handleLower.includes(search) || !!u.name?.toLowerCase().includes(search) || !!u.bio?.toLowerCase().includes(search);
  const matchVerdict = (v: VerdictRecord) =>
    (!q.classification || q.classification === 'all' || v.classification === q.classification) && (!q.by || q.by === 'all' || v.by === q.by) && (!q.evidence || q.evidence === 'all' || v.sources.includes(q.evidence)) && (!q.tier || (q.tier === 'any' ? !!v.tier : v.tier === q.tier)) && (!q.chinese || !!v.discovery?.chinese) && (!q.nonAi || !!v.discovery?.nonAi);
  const verdictFilter = [q.classification, q.by, q.evidence].some((x) => x && x !== 'all') || !!q.tier || !!q.chinese || !!q.nonAi;

  let ids: string[];
  if (sort in USER_SORTS) {
    const allowed = verdictFilter ? new Set(await db.verdicts.filter(matchVerdict).primaryKeys()) : null;
    const base = db.users.orderBy(USER_SORTS[sort as keyof typeof USER_SORTS]);
    ids = await (desc ? base.reverse() : base).filter((u) => matchUser(u) && (!allowed || allowed.has(u.id))).primaryKeys();
  } else {
    const allowed = search ? new Set(await db.users.filter(matchUser).primaryKeys()) : null;
    const base = db.verdicts.orderBy(sort);
    ids = await (desc ? base.reverse() : base).filter((v) => matchVerdict(v) && (!allowed || allowed.has(v.userId))).primaryKeys();
  }
  // 索引里没有空值（粉丝数、日均发图未知的人），补在最后，免得人从列表里消失
  if (sort !== 'handle' && sort !== 'lastSeen') {
    const have = new Set(ids);
    const [us, vs] = await Promise.all([search ? db.users.filter(matchUser).primaryKeys() : db.users.toCollection().primaryKeys(), verdictFilter ? db.verdicts.filter(matchVerdict).primaryKeys().then((l) => new Set(l)) : null]);
    if (us.length > have.size || vs) ids = [...ids, ...us.filter((id) => !have.has(id) && (!vs || vs.has(id)))];
  }
  if (!q.tier) return ids;
  // 发现页：标过"不合口味"的不再出现
  const no = new Set(await db.taste.filter((t) => !t.liked).primaryKeys());
  return ids.filter((id) => !no.has(id));
}
export async function queryUsers(db: AppDb, q: UserQuery): Promise<{ rows: UserRow[]; total: number }> {
  const ids = await queryIds(db, q);
  const offset = Math.max(0, q.offset ?? 0), limit = Math.min(200, Math.max(1, q.limit ?? 50));
  const page = ids.slice(offset, offset + limit);
  const [users, verdicts] = await Promise.all([db.users.bulkGet(page), db.verdicts.bulkGet(page)]);
  const taste = await db.taste.bulkGet(page);
  const rows = page.flatMap((id, i): UserRow[] => {
    const u = users[i], v = verdicts[i];
    if (!u) return [];
    return [{
      id, handle: u.handle, name: u.name, avatar: u.avatar, classification: v?.classification ?? 'unknown', by: v?.by ?? 'rules', aiScore: v?.aiScore ?? 0, humanScore: v?.humanScore ?? 0,
      coverage: v?.coverage ?? 0, mediaPerDay30: v?.mediaPerDay30 ?? null, media: u.media, followers: u.followers, trustedFollowers: v?.trustedFollowers ?? 0, reasons: v ? reasonsOf(v) : [], lastSeen: u.lastSeen, discovery: v?.discovery ?? null, liked: taste[i]?.liked ?? null,
    }];
  });
  return { rows, total: ids.length };
}

export async function overview(db: AppDb, aiToday: Overview['aiToday']): Promise<Overview> {
  const [users, tweets, snapshots, edges, trusted, overrides, queued, running, failed, usage, ...counts] = await Promise.all([
    db.users.count(), db.tweets.count(), db.user_snapshots.count(), db.relationships.count(), db.trusted_artists.count(), db.manual_overrides.count(),
    ...(['queued', 'running', 'failed'] as const).map((s) => db.ai_tasks.where('status').equals(s).count()),
    navigator.storage.estimate().then((e) => e.usage ?? null, () => null),
    ...CLASSES.map((c) => db.verdicts.where('classification').equals(c).count()),
  ]);
  return {
    users: users!, tweets: tweets!, snapshots: snapshots!, edges: edges!, trusted: trusted!, overrides: overrides!, aiToday, dbBytes: usage ?? null,
    queue: { queued: queued!, running: running!, failed: failed! }, byClass: Object.fromEntries(CLASSES.map((c, i) => [c, counts[i] ?? 0])) as Record<Classification, number>,
  };
}
