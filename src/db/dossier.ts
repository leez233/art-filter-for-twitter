import type { Dossier, Override, SocialSummary, TrustedLink, XUser } from '@/core/types';
import { pixivIdOf } from '@/core/pixiv';
import type { AppDb, EdgeRecord } from './schema';

/** 看过的推文太多时，取最新的和最早的：早期作品是最硬的手绘证据，不能被新图挤掉 */
const NEWEST = 160, OLDEST = 40;
const bothEnds = <T>(sorted: T[]) => (sorted.length <= NEWEST + OLDEST ? sorted : [...sorted.slice(0, NEWEST), ...sorted.slice(-OLDEST)]);
const MODEL_TTL = 180 * 864e5;
/** 关注者抽样放久了不作数：人会换号、会改用 AI */
const CIRCLE_TTL = 365 * 864e5;
const group = <T>(items: T[], key: (x: T) => string) => {
  const m = new Map<string, T[]>();
  for (const x of items) { const k = key(x); const l = m.get(k); if (l) l.push(x); else m.set(k, [x]); }
  return m;
};

/** 某登录账号自己的指定优先，其次是全局指定 */
export async function overridesFor(db: AppDb, ids: string[], viewer: string | null): Promise<Map<string, Override>> {
  const out = new Map<string, Override>();
  for (const o of await db.manual_overrides.where('userId').anyOf(ids).toArray()) {
    if (o.scope === viewer || (o.scope === 'global' && !out.has(o.userId))) out.set(o.userId, o);
  }
  return out;
}

/** 一次查齐一批人的全部证据 */
export async function loadDossiers(db: AppDb, ids: string[], viewer: string | null, now: number): Promise<Map<string, Dossier>> {
  const [users, relations, overrides, tweets, snapshots, incoming, outgoing, trusted, confirmedAi] = await Promise.all([
    db.users.bulkGet(ids),
    viewer ? db.viewer_relations.bulkGet(ids.map((id) => [viewer, id] as [string, string])) : Promise.resolve([]),
    overridesFor(db, ids, viewer),
    db.tweets.where('authorId').anyOf(ids).toArray(),
    db.user_snapshots.where('userId').anyOf(ids).toArray(),
    db.relationships.where('to').anyOf(ids).toArray(),
    db.relationships.where('from').anyOf(ids).filter((e) => e.kind === 'retweet').toArray(),
    db.trusted_artists.toArray().then((l) => new Map(l.map((t) => [t.userId, t.auto === true]))),
    // 和 overridesFor 一样：自己账号的指定优先，别的账号的不看
    db.manual_overrides.filter((o) => o.scope === viewer || o.scope === 'global').toArray().then((l) => { const m = new Map<string, string>(); for (const o of l) if (o.scope === viewer || !m.has(o.userId)) m.set(o.userId, o.classification); return new Set([...m].flatMap(([k, c]) => (c === 'ai' ? [k] : []))); }),
  ]);
  // 画师转发的不一定是作品，也可能是公告、抽奖、闲聊。查得到原帖又没有图的，不算认可；原帖已经不在本机的照旧算
  const shares = incoming.filter((e) => e.kind === 'retweet' && trusted.has(e.from));
  const reposts = new Map((await db.tweets.bulkGet(shares.map((e) => e.tweetId))).flatMap((t) => (t?.refTweetId ? [[t.id, t.refTweetId] as const] : [])));
  const originals = new Map((await db.tweets.bulkGet([...new Set(reposts.values())])).flatMap((t) => (t ? [[t.id, t] as const] : [])));
  const notArt = new Set(shares.filter((e) => { const o = originals.get(reposts.get(e.tweetId) ?? ''); return !!o && !o.media.some((m) => m.type === 'photo'); }).map((e) => e.tweetId));
  const byAuthor = group(tweets, (t) => t.authorId), snaps = group(snapshots, (s) => s.userId), into = group(incoming, (e) => e.to), out = group(outgoing, (e) => e.from);
  const people = [...new Set([...incoming.filter((e) => trusted.has(e.from)).map((e) => e.from), ...outgoing.filter((e) => confirmedAi.has(e.to)).map((e) => e.to)])];
  const info = new Map((await db.users.bulkGet(people)).flatMap((u) => (u ? [[u.id, u] as const] : [])));

  const links = (edges: EdgeRecord[], who: (e: EdgeRecord) => string): TrustedLink[] =>
    [...group(edges, who)].map(([id, es]) => ({ id, handle: info.get(id)?.handle ?? null, followingCount: info.get(id)?.following ?? null, at: Math.max(...es.map((e) => e.at)), count: es.length, ...(trusted.get(id) && { auto: true }) }));

  const result = new Map<string, Dossier>();
  users.forEach((u, i) => {
    if (!u) return;
    const inc = (into.get(u.id) ?? []).filter((e) => trusted.has(e.from) && e.from !== u.id);
    const social: SocialSummary = {
      trustedFollowers: links(inc.filter((e) => e.kind === 'follow'), (e) => e.from),
      trustedRetweeters: links(inc.filter((e) => e.kind === 'retweet' && !notArt.has(e.tweetId)), (e) => e.from),
      retweetedAi: links((out.get(u.id) ?? []).filter((e) => confirmedAi.has(e.to)), (e) => e.to),
    };
    const r = relations[i];
    const { handleLower: _h, firstSeen: _f, lastSeen: _l, previousHandles: _p, lastSnapshot: _s, model, pixiv, fans, known, ...pub } = u;
    const user: XUser = { ...pub, viewerFollows: r?.viewerFollows ?? null, followsViewer: r?.followsViewer ?? null, blocking: r?.blocking ?? null, muting: r?.muting ?? null };
    result.set(u.id, {
      user, social, now,
      tweets: bothEnds((byAuthor.get(u.id) ?? []).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))),
      snapshots: (snaps.get(u.id) ?? []).sort((a, b) => a.at - b.at),
      model: model && now - model.at < MODEL_TTL ? model : null,
      override: overrides.get(u.id) ?? null,
      pixiv: pixiv && (pixivIdOf(user) ?? pixiv.id) === pixiv.id ? pixiv : null, fans: fans && now - fans.at < CIRCLE_TTL ? fans : null, known: known && known.viewer === viewer && now - known.at < CIRCLE_TTL ? known : null,
    });
  });
  return result;
}
