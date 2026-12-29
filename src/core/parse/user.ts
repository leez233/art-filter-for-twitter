import type { XUser } from '../types';
import { accountTime, bool, dict, HANDLE, id, num, str, type Dict } from './read';

/** 同时兼容旧版 legacy.* 和 2025 年后拆开的 core / profile_bio / tweet_counts 等结构。认不出返回 null */
export function parseUser(n: Dict): XUser | null {
  const legacy = dict(n.legacy) ?? {};
  const core = dict(n.core);
  // 精简过的旧对象直接平铺字段，没有 legacy 外壳
  const flat = n.legacy === undefined && n.core === undefined ? n : legacy;
  const handle = str(core?.screen_name, legacy.screen_name, flat.screen_name);
  const uid = id(n.rest_id, legacy.id_str, flat.id_str);
  if (!handle || !HANDLE.test(handle) || !uid) return null;

  const bio = dict(n.profile_bio);
  const rel = dict(n.relationship_perspectives);
  const counts = dict(n.tweet_counts);
  const social = dict(n.relationship_counts);
  const pinned = dict(n.pinned_items)?.tweet_ids_str ?? flat.pinned_tweet_ids_str;
  const entities = [dict(bio?.entities), dict(flat.entities)];

  const websiteRaw = str(dict(n.website)?.url, flat.url);
  const siteUrls = [...entities.flatMap((e) => urlsOf(e?.url)), ...urlsOf(n.website)];
  const website = siteUrls[0] ?? (websiteRaw || null);
  const links = [...new Set([...(website ? [website] : []), ...siteUrls, ...entities.flatMap((e) => urlsOf(e?.description))])].slice(0, 20);

  return {
    id: uid,
    handle,
    name: str(core?.name, flat.name),
    bio: str(bio?.description, flat.description),
    createdAt: num(core?.created_at_ms) ?? date(str(core?.created_at, flat.created_at)) ?? accountTime(uid),
    website,
    links,
    followers: num(social?.followers, flat.followers_count),
    following: num(social?.following, flat.friends_count),
    tweets: num(counts?.tweets, flat.statuses_count),
    media: num(counts?.media_tweets, flat.media_count),
    viewerFollows: bool(rel?.following, flat.following),
    followsViewer: bool(rel?.followed_by, flat.followed_by),
    blocking: bool(rel?.blocking, flat.blocking),
    muting: bool(rel?.muting, flat.muting),
    verified: bool(dict(n.verification)?.is_blue_verified, n.is_blue_verified, dict(n.verification)?.verified, flat.verified),
    professional: professionalOf(dict(n.professional)),
    pinnedTweetId: Array.isArray(pinned) ? id(pinned[0]) : null,
    avatar: str(dict(n.avatar)?.image_url, flat.profile_image_url_https),
    communities: communitiesOf(n.profilemodules),
    location: str(dict(n.location)?.location, n.location, flat.location),
  };
}

/** 主页模块里展示的群组：profilemodules.v1[].profile_module.config.community_results.result。层级可能变，所以在模块内按类型找 */
function communitiesOf(modules: unknown): string[] | null {
  if (!dict(modules)) return null;
  const names: string[] = [];
  const walk = (v: unknown, depth: number) => {
    if (v === null || typeof v !== 'object' || depth > 9 || names.length >= 5) return;
    const d = dict(v);
    if (d?.__typename === 'Community') { const name = str(d.name); if (name) names.push(`${name} ${str(d.description) ?? ''}`.trim().slice(0, 300)); return; }
    for (const x of Object.values(v)) walk(x, depth + 1);
  };
  walk(modules, 0);
  return names;
}
function urlsOf(holder: unknown): string[] {
  const list = dict(holder)?.urls;
  if (!Array.isArray(list)) return [];
  return list.map((u) => str(dict(u)?.expanded_url)).filter((u): u is string => !!u);
}
function professionalOf(p: Dict | null): string | null {
  if (!p) return null;
  const category = Array.isArray(p.category) ? str(dict(p.category[0])?.name) : null;
  return category ?? str(p.professional_type);
}
const date = (s: string | null) => {
  const t = s ? Date.parse(s) : NaN;
  return Number.isNaN(t) ? null : t;
};

/** 合并同一人的两份资料：新值优先，但读不到（null）不覆盖已知值 */
export function mergeUser<T extends XUser>(old: T, next: XUser): T {
  const out = { ...old } as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(next)) {
    if (v === null || (k === 'links' && (v as string[]).length === 0 && next.bio === null)) continue;
    out[k] = v;
  }
  return out as unknown as T;
}
