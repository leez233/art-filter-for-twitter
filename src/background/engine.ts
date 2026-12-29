import type { UserDetail, VerdictView } from '@/app/api';
import { briefOf, ENGINE_VERSION, evaluate, mediaRate, platformsOf } from '@/core/detect';
import { discover, type Discovery } from '@/core/discover';
import type { Settings } from '@/core/settings';
import type { Dossier, Verdict } from '@/core/types';
import { loadDossiers, overridesFor } from '@/db/dossier';
import { pixivIdOf } from './pixiv';
import type { AppDb, VerdictRecord } from '@/db/schema';

const DAY = 864e5;
const STALE = 7 * DAY;
const CHUNK = 200;

const toRecord = (v: Verdict, d: Dossier, viewer: string | null): VerdictRecord => ({
  ...v, viewer, sources: [...new Set(v.evidence.map((e) => e.source))], mediaPerDay30: mediaRate(d.snapshots, d.now).d30, trustedFollowers: d.social.trustedFollowers.length,
  ...discoveryFields(discover(d, v)),
});
const discoveryFields = (x: Discovery) => ({ tier: x.tier, discoverScore: x.score, discovery: x });
export const reasonsOf = (v: Verdict) =>
  v.evidence.filter((e) => e.side !== 'context').sort((a, b) => b.weight - a.weight).slice(0, 3).map((e) => e.detail);

/** 重算并保存结论。返回档案，供自动 AI 分析复用 */
export async function recompute(db: AppDb, ids: string[], viewer: string | null, s: Settings, now: number): Promise<{ verdict: Verdict; dossier: Dossier }[]> {
  const out: { verdict: Verdict; dossier: Dossier }[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const dossiers = await loadDossiers(db, ids.slice(i, i + CHUNK), viewer, now);
    const part = [...dossiers.values()].map((dossier) => ({ verdict: evaluate(dossier, s), dossier }));
    await db.verdicts.bulkPut(part.map((p) => toRecord(p.verdict, p.dossier, viewer)));
    out.push(...part);
  }
  return out;
}

/** 给页面用的结论。缺失、过期或规则升级过的当场重算 */
export async function viewsFor(db: AppDb, ids: string[], viewer: string | null, s: Settings, now: number): Promise<VerdictView[]> {
  const unique = [...new Set(ids)];
  let saved = await db.verdicts.bulkGet(unique);
  const overrides = await overridesFor(db, unique, viewer);
  const stale = unique.filter((id, i) => {
    const v = saved[i], o = overrides.get(id);
    // 换了登录账号时，名单和认识的人也跟着换
    return !v || v.viewer !== viewer || v.engineVersion !== ENGINE_VERSION || now - v.at > STALE || (v.by === 'user') !== !!o || (o && o.classification !== v.classification);
  });
  if (stale.length) { await recompute(db, stale, viewer, s, now); saved = await db.verdicts.bulkGet(unique); }
  // 等额度、等重试的带着说明，不算正在分析
  const pending = new Set((await db.ai_tasks.where('status').anyOf('queued', 'running').toArray()).flatMap((t) => (t.error ? [] : [t.userId])));
  const [users, relations] = await Promise.all([db.users.bulkGet(unique), viewer ? db.viewer_relations.bulkGet(unique.map((id) => [viewer, id] as [string, string])) : Promise.resolve([])]);
  return unique.flatMap((id, i) => {
    const v = saved[i], u = users[i];
    return v && u ? [{ userId: id, handle: u.handle, classification: v.classification, by: v.by, aiScore: v.aiScore, humanScore: v.humanScore, reasons: reasonsOf(v), brief: briefOf(v), coverage: v.coverage, prolific: v.classification === 'unknown' && v.evidence.some((e) => e.code === 'activity.prolific'), pending: pending.has(id), tier: v.tier ?? null, viewerFollows: relations[i]?.viewerFollows ?? null }] : [];
  });
}

export async function findUserId(db: AppDb, idOrHandle: string): Promise<string | null> {
  const q = idOrHandle.trim().replace(/^@/, '');
  if (/^\d{1,25}$/.test(q) && (await db.users.get(q))) return q;
  // 用户名可能换过主人，取最近见到的
  const hits = await db.users.where('handleLower').equals(q.toLowerCase()).sortBy('lastSeen');
  return hits.at(-1)?.id ?? null;
}
export async function userDetail(db: AppDb, id: string, viewer: string | null, s: Settings, now: number): Promise<UserDetail | null> {
  const d = (await loadDossiers(db, [id], viewer, now)).get(id);
  if (!d) return null;
  const verdict = evaluate(d, s);
  const [incoming, outgoing, tasks, trusted] = await Promise.all([
    db.relationships.where('to').equals(id).toArray(), db.relationships.where('from').equals(id).limit(3000).toArray(),
    db.ai_tasks.where('userId').equals(id).sortBy('updatedAt'), db.trusted_artists.get(id),
  ]);
  const groups = new Map<string, UserDetail['relations'][number]>();
  for (const [e, direction] of [...incoming.map((x) => [x, 'in'] as const), ...outgoing.map((x) => [x, 'out'] as const)]) {
    const other = direction === 'in' ? e.from : e.to;
    const key = `${direction}${e.kind}${other}`;
    const g = groups.get(key);
    if (g) { g.count++; g.at = Math.max(g.at, e.at); } else groups.set(key, { userId: other, handle: null, kind: e.kind, direction, count: 1, at: e.at });
  }
  const relations = [...groups.values()].sort((a, b) => b.count - a.count || b.at - a.at).slice(0, 100);
  (await db.users.bulkGet(relations.map((r) => r.userId))).forEach((u, i) => { relations[i]!.handle = u?.handle ?? null; });
  const own = d.tweets.filter((t) => !t.isRetweet);
  const task = tasks.at(-1);
  return {
    user: d.user, verdict, override: d.override, snapshots: d.snapshots, rate: mediaRate(d.snapshots, now),
    disclosedTweets: own.filter((t) => t.aiDisclosed).length, seenTweets: own.length, seenMedia: new Set(own.flatMap((t) => t.media.map((m) => m.key))).size,
    trustedFollowers: d.social.trustedFollowers.map(({ id: uid, handle }) => ({ id: uid, handle })), relations, platforms: platformsOf(d.user), isTrusted: !!trusted, discovery: discover(d, verdict), liked: (await db.taste.get(id))?.liked ?? null, pixivId: pixivIdOf(d.user) ?? d.pixiv?.id ?? null, pixiv: d.pixiv ?? null,
    aiTask: task ? { id: task.id, userId: task.userId, handle: task.handle, kind: task.kind, status: task.status, attempts: task.attempts, error: task.error, createdAt: task.createdAt, updatedAt: task.updatedAt } : null,
  };
}
