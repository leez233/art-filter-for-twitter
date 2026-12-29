import type { Dossier, Verdict } from '@/core/types';
import { loadDossiers } from '@/db/dossier';
import type { AppDb } from '@/db/schema';

/**
 * 自动加入可信画师。只看此人自己的证据：社交关系和模型的看法都不算，免得 A 靠 B、B 靠 A 互相抬。
 * 你关注的人已经挑过一遍，够判手绘就行；其他人要更多分，且来自至少两种来源。
 */
const FOLLOWED = 45, OTHERS = 60, MAX_AI = 20, MIN_IMAGES = 5;
const AGAINST = ['ai', 'suspected_ai', 'mixed', 'non_artist', 'reposter'];
export function earnsTrust(v: Pick<Verdict, 'classification' | 'aiScore' | 'evidence'>, d: Dossier): boolean {
  const images = d.tweets.filter((t) => !t.isRetweet && t.authorId === d.user.id && t.media.some((m) => m.type === 'photo')).length;
  if (d.override) return d.override.classification === 'human' && images >= 3;
  if (v.classification !== 'human' || v.aiScore >= MAX_AI || images < MIN_IMAGES) return false;
  const own = v.evidence.filter((e) => e.side === 'human' && e.weight > 0 && !['social', 'model', 'user'].includes(e.source));
  const points = own.reduce((a, e) => a + e.weight, 0);
  return d.user.viewerFollows ? points >= FOLLOWED : points >= OTHERS && new Set(own.map((e) => e.source)).size >= 2;
}

/** 按最新结论增减自动名单，返回因此要重算的人。你手动加的、手动移除过的都不碰 */
export async function syncTrust(db: AppDb, list: { verdict: Verdict; dossier: Dossier }[], viewer: string | null, now: number): Promise<string[]> {
  if (!list.length) return [];
  const ids = list.map((x) => x.dossier.user.id);
  const [have, skip] = await Promise.all([db.trusted_artists.bulkGet(ids), db.trust_skip.bulkGet(ids)]);
  const add: string[] = [], drop: string[] = [];
  list.forEach(({ verdict, dossier }, i) => {
    const h = have[i];
    // 资料会过期变少，分数略降不移除；出现相反的结论才移除
    if (h) { if (h.auto && AGAINST.includes(verdict.classification)) drop.push(h.userId); } else if (!skip[i] && dossier.user.handle.toLowerCase() !== viewer && earnsTrust(verdict, dossier)) add.push(ids[i]!);
  });
  if (!add.length && !drop.length) return [];
  const handles = new Map(list.map((x) => [x.dossier.user.id, x.dossier.user.handle]));
  await db.trusted_artists.bulkPut(add.map((userId) => ({ userId, handle: handles.get(userId)!, note: '', at: now, auto: true })));
  await db.trusted_artists.bulkDelete(drop);
  return touchedBy(db, [...add, ...drop]);
}

/** 从已存的结论里补齐名单：刚打开开关、规则升级后，以及每天一次 */
export async function sweepTrust(db: AppDb, viewer: string | null, now: number): Promise<string[]> {
  const ids = [...new Set([
    ...(await db.verdicts.where('classification').equals('human').primaryKeys()),
    ...(await db.trusted_artists.filter((t) => t.auto === true).primaryKeys()),
  ])];
  const out = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    const [dossiers, verdicts] = await Promise.all([loadDossiers(db, part, viewer, now), db.verdicts.bulkGet(part)]);
    const rows = verdicts.flatMap((verdict) => { const dossier = verdict && dossiers.get(verdict.userId); return dossier ? [{ verdict, dossier }] : []; });
    for (const id of await syncTrust(db, rows, viewer, now)) out.add(id);
  }
  return [...out];
}

/** 关掉开关：自动加的全部撤下，手动加的留着 */
export async function clearAutoTrust(db: AppDb): Promise<string[]> {
  const ids = await db.trusted_artists.filter((t) => t.auto === true).primaryKeys();
  await db.trusted_artists.bulkDelete(ids);
  return touchedBy(db, ids);
}
/** 被这些人关注、转发过的人 */
async function touchedBy(db: AppDb, ids: string[]): Promise<string[]> {
  return [...new Set((await db.relationships.where('from').anyOf(ids).filter((e) => e.kind !== 'quote').toArray()).map((e) => e.to))];
}
