import type { MediaType, XMedia, XTweet } from '../types';
import { bool, dict, id, num, snowflakeTime, str, type Dict } from './read';

const MEDIA_TYPES: Record<string, MediaType> = { photo: 'photo', video: 'video', animated_gif: 'gif' };

/** 去掉 TweetWithVisibilityResults 外壳 */
export const unwrapTweet = (v: unknown): Dict | null => {
  const n = dict(v);
  return n ? (dict(n.tweet) ?? n) : null;
};
const authorNode = (n: Dict): Dict | null => {
  const core = dict(n.core);
  return dict(dict(core?.user_results)?.result) ?? dict(dict(core?.user_result)?.result);
};

export function parseTweet(n: Dict): XTweet | null {
  const legacy = dict(n.legacy) ?? {};
  const details = dict(n.details);
  const tid = id(n.rest_id, legacy.id_str);
  const base = str(details?.full_text, legacy.full_text);
  if (!tid || base === null) return null;
  const authorId = id(authorNode(n)?.rest_id, legacy.user_id_str);
  if (!authorId) return null;

  const note = dict(dict(dict(n.note_tweet)?.note_tweet_results)?.result);
  const rt = unwrapTweet(dict(legacy.retweeted_status_result)?.result ?? dict(legacy.retweeted_status_results)?.result ?? dict(n.retweeted_status_results)?.result);
  const quoteBox = dict(n.quoted_tweet_results) ?? dict(n.quoted_status_result);
  const qt = unwrapTweet(quoteBox?.result);
  const isRetweet = !!rt;
  const quoteId = id(qt?.rest_id, quoteBox?.rest_id, legacy.quoted_status_id_str);
  const isQuote = !isRetweet && quoteId !== null;
  const ref = isRetweet ? rt : isQuote ? qt : null;
  const refLegacy = dict(ref?.legacy);

  const entities = dict(legacy.entities);
  const noteEntities = dict(note?.entity_set);
  const text = str(note?.text) ?? base;
  const tags = [details?.hashtag_entities, noteEntities?.hashtags, entities?.hashtags].find((l) => Array.isArray(l) && l.length) as unknown[] | undefined;
  const hashtags = tags ? tags.map((t) => str(dict(t)?.text)).filter((t): t is string => !!t) : hashtagsIn(text);
  const urls = [n.url_entities, noteEntities?.urls, entities?.urls].flatMap((l) => (Array.isArray(l) ? l : []));
  const disclosure = dict(dict(n.content_disclosure ?? legacy.content_disclosure)?.ai_generated_disclosure);
  // 实测（2026-12-28）：新版接口每条推文都带 content_disclosure，没有披露时为 null。字段在但为空 = 没标记；字段不在 = 不知道
  const disclosureKnown = 'content_disclosure' in n || 'content_disclosure' in legacy;

  return {
    id: tid,
    authorId,
    createdAt: num(details?.created_at_ms) ?? parseDate(str(legacy.created_at)) ?? snowflakeTime(tid),
    text,
    lang: str(legacy.lang, details?.lang),
    hashtags: [...new Set(hashtags)],
    links: [...new Set(urls.map((u) => str(dict(u)?.expanded_url)).filter((u): u is string => !!u))].slice(0, 20),
    isRetweet,
    isQuote,
    isReply: !!id(dict(n.reply_to_results)?.rest_id, legacy.in_reply_to_status_id_str),
    refTweetId: isRetweet ? id(rt?.rest_id) : quoteId,
    refAuthorId: ref ? id(authorNode(ref)?.rest_id, refLegacy?.user_id_str) : null,
    // 转推外壳上的媒体属于原作者，不记在转发者名下
    media: isRetweet ? [] : mediaOf(n, legacy, entities),
    aiDisclosed: isRetweet ? null : (bool(disclosure?.has_ai_generated_media) ?? (disclosureKnown ? false : null)),
    aiSource: isRetweet ? null : str(disclosure?.ai_generated_detection_source),
    likes: isRetweet ? null : num(dict(n.counts)?.favorite_count, legacy.favorite_count),
    views: isRetweet ? null : viewCount(dict(n.views)?.count),
  };
}

/** 浏览数是字符串 */
const viewCount = (v: unknown) => (typeof v === 'string' && /^\d{1,15}$/.test(v) ? Number(v) : num(v));
function mediaOf(n: Dict, legacy: Dict, entities: Dict | null): XMedia[] {
  const list = [n.media_entities2, dict(legacy.extended_entities)?.media, entities?.media].find((l) => Array.isArray(l) && l.length) as unknown[] | undefined;
  if (!list) return [];
  const out = new Map<string, XMedia>();
  for (const raw of list) {
    const m = dict(raw);
    const type = MEDIA_TYPES[str(m?.type) ?? ''];
    const url = str(m?.media_url_https);
    if (!m || !type || !url) continue;
    // 新版接口只有 id_str，旧版 media_key 是 "3_<id_str>"；统一成数字部分，两边才能去重
    const key = str(m.id_str) ?? str(m.media_key, dict(dict(m.media_results)?.result)?.media_key)?.replace(/^\d+_/, '') ?? url;
    const size = dict(m.original_info);
    out.set(key, { key, type, url, width: num(size?.width), height: num(size?.height), alt: str(m.ext_alt_text) });
  }
  return [...out.values()];
}
const hashtagsIn = (text: string) => [...text.matchAll(/[#＃]([\p{L}\p{N}_ー・]+)/gu)].map((m) => m[1]!);
const parseDate = (s: string | null) => {
  const t = s ? Date.parse(s) : NaN;
  return Number.isNaN(t) ? null : t;
};
