/** 合成数据，字段结构按 2026-12-28 在公开页面实测的新版接口，以及参考项目记录的旧版接口编写。不含真实用户 */
type Json = Record<string, unknown>;
interface U { id: string; handle: string; bio?: string; media?: number; url?: string }

export const newUser = ({ id, handle, bio, media = 120, url }: U): Json => ({
  __typename: 'User', rest_id: id, id: 'VXNlcg==', core: { screen_name: handle, name: `${handle} name`, created_at_ms: 1609459200000 },
  legacy: { withheld_scope: '', withheld_in_countries: null },
  relationship_perspectives: { muting: false, following: true, followed_by: false },
  ...(bio === undefined ? {} : { profile_bio: { description: bio, entities: { description: { urls: [{ url: 'https://t.co/a', expanded_url: 'https://skeb.jp/@example' }] }, url: url ? { urls: [{ url: 'https://t.co/b', expanded_url: url }] } : null } } }),
  tweet_counts: { tweets: 900, media_tweets: media }, relationship_counts: { followers: 5000, following: 120 },
  verification: { is_blue_verified: false }, avatar: { image_url: 'https://pbs.twimg.com/profile_images/1/a.jpg' }, professional: null,
});
export const oldUser = ({ id, handle, bio = '', media = 120, url }: U): Json => ({
  __typename: 'User', rest_id: id, is_blue_verified: true,
  legacy: {
    screen_name: handle, name: `${handle} name`, description: bio, created_at: 'Fri Jan 01 00:00:00 +0000 2021', followers_count: 5000, friends_count: 120, media_count: media, statuses_count: 900,
    entities: { description: { urls: [] }, url: { urls: url ? [{ expanded_url: url }] : [] } }, url: 'https://t.co/b', following: false, pinned_tweet_ids_str: ['1700000000000000001'],
  },
});
interface T { id: string; user: Json; text?: string; photos?: number; ai?: string | false; size?: [number, number]; rt?: Json; quote?: Json; replyTo?: string; likes?: number }
const photo = (tid: string, i: number, [width, height]: [number, number]) => ({ id_str: `${tid}${i}`, type: 'photo', media_url_https: `https://pbs.twimg.com/media/${tid}_${i}.jpg`, original_info: { width, height }, ext_alt_text: null });

export const newTweet = ({ id, user, text = 'テスト #オリジナル', photos = 1, ai, size = [1000, 1400], rt, quote, replyTo, likes = 10 }: T): Json => ({
  counts: { favorite_count: likes, retweet_count: 1, reply_count: 0, quote_count: 0 }, views: { count: '12345' },
  __typename: 'Tweet', rest_id: id, core: { user_results: { result: user } },
  details: { full_text: text, created_at_ms: 1798000000000, hashtag_entities: [...text.matchAll(/#(\S+)/g)].map((m) => ({ text: m[1] })) },
  legacy: { entities: { urls: null, media: null }, lang: 'ja', retweeted_status_results: rt ? { result: rt } : null },
  media_entities2: Array.from({ length: photos }, (_, i) => photo(id, i, size)), url_entities: [],
  content_disclosure: ai ? { ai_generated_disclosure: { can_edit: false, has_ai_generated_media: true, ai_generated_detection_source: ai } } : null,
  reply_to_results: replyTo ? { rest_id: replyTo } : null, quoted_tweet_results: quote ? { rest_id: quote.rest_id, result: quote } : null,
});
export const oldTweet = ({ id, user, text = 'テスト', photos = 1, ai, rt, quote, size = [1000, 1400], likes = 10 }: T): Json => ({
  __typename: 'Tweet', rest_id: id, core: { user_results: { result: user } },
  legacy: {
    id_str: id, user_id_str: user.rest_id, full_text: text, created_at: 'Mon Dec 01 10:00:00 +0000 2025', lang: 'ja', favorite_count: likes,
    entities: { hashtags: [...text.matchAll(/#(\S+)/g)].map((m) => ({ text: m[1] })), urls: [] }, extended_entities: photos ? { media: Array.from({ length: photos }, (_, i) => ({ ...photo(id, i, size), media_key: `3_${id}${i}` })) } : undefined,
    ...(rt ? { retweeted_status_result: { result: rt } } : {}), ...(quote ? { is_quote_status: true, quoted_status_id_str: quote.rest_id } : {}),
  },
  ...(quote ? { quoted_status_result: { result: quote } } : {}),
  ...(ai ? { content_disclosure: { ai_generated_disclosure: { has_ai_generated_media: true, ai_generated_detection_source: ai } } } : {}),
});
export const timeline = (...tweets: Json[]): Json => ({ data: { home: { instructions: [{ entries: tweets.map((t, i) => ({ sort_index: String(100 - i), content: { __typename: 'TimelineTimelineItem', content: { __typename: 'TimelineTweet', tweet_results: { result: t } } } })) }] } } });
export const userList = (...users: Json[]): Json => ({ data: { user: { result: { timeline: { instructions: [{ entries: users.map((u) => ({ content: { itemContent: { __typename: 'TimelineUser', itemType: 'TimelineUser', user_results: { result: u } } } })) }] } } } } });
