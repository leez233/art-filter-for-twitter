import { readPlatforms } from '@/core/detect/platforms';
import { AI_HANDLE, ILLUSTRATOR, readAiTalk } from '@/core/detect/text';
import type { Fans, Known } from '@/core/types';
import type { AppDb, UserRecord } from '@/db/schema';

const SAMPLE = 300;
/** 不靠社交关系也能判成手绘的分数线。只认这种，免得 A 靠 B、B 靠 A 互相抬 */
const SOLID = 45;
/** 判成这些的都不当画师看，不管是规则还是模型判的 */
const AI_SIDE = new Set<string>(['ai', 'suspected_ai', 'mixed']);
type Person = { u: UserRecord; ai: boolean; artist: boolean; says: boolean; solid: boolean };
async function people(db: AppDb, ids: string[]): Promise<Person[]> {
  const [users, verdicts] = await Promise.all([db.users.bulkGet(ids), db.verdicts.bulkGet(ids)]);
  return users.flatMap((u, i) => {
    if (!u) return [];
    const v = verdicts[i], mine = v?.by === 'user' ? v.classification : null;
    const talk = readAiTalk(u.bio ?? '', u.name ?? '')?.kind, sites = readPlatforms({ ...u, viewerFollows: null, followsViewer: null, blocking: null, muting: null });
    const ai = mine !== 'human' && ((mine !== null && AI_SIDE.has(mine)) || talk === 'explicit' || talk === 'mixed' || AI_HANDLE.test(u.handle) || sites.some((p) => p.kind === 'ai') || (!!v && v.by !== 'user' && AI_SIDE.has(v.classification)));
    const solid = !ai && (mine === 'human' || (v?.by === 'rules' && v.classification === 'human' && v.evidence.reduce((a, e) => a + (e.side === 'human' && e.source !== 'social' && e.source !== 'model' ? e.weight : 0), 0) >= SOLID));
    return [{ u, ai, solid, artist: !ai && (solid || talk === 'anti' || sites.some((p) => p.kind === 'bans_ai' || p.kind === 'fan_no_ai')), says: !ai && ILLUSTRATOR.test(`${u.name ?? ''}\n${u.bio ?? ''}`) }];
  });
}
/**
 * 关注此人的是谁（follower）。ids 只收此人自己的关注者列表里的人。只自称插画师的不算：没说用 AI 的 AI 作者也会这么写。
 * 2026-12-29：各看 20 位认证关注者，接稿画师在 3 位 AI 那里是 0、0、0，4 位真人是 0、1、3、3。
 */
export async function readFans(db: AppDb, ids: string[], now: number): Promise<Fans | null> {
  const list = await people(db, ids.slice(0, SAMPLE)), artists = list.filter((x) => x.artist);
  // 有名气的、本身已有扎实手绘证据的，分量更重
  const points = artists.reduce((a, x) => a + 1 + ((x.u.followers ?? 0) >= 10_000 ? 0.5 : 0) + (x.solid ? 0.5 : 0), 0);
  return list.length ? { ids: ids.slice(0, SAMPLE), n: list.length, artists: artists.length, points, at: now } : null;
}
/** 你关注的人里谁也关注了此人。你已经挑过一遍，所以自称画师的也算 */
export async function readKnown(db: AppDb, viewer: string, ids: string[], now: number): Promise<Known> {
  const list = await people(db, ids.slice(0, SAMPLE));
  return { viewer, ids: ids.slice(0, SAMPLE), artists: list.filter((x) => x.artist || x.says).map((x) => x.u.id), at: now };
}
