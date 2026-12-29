import { creativeSigns, readEvent } from './detect/signs';
import type { Classification, Dossier, Verdict, XTweet } from './types';

/**
 * 找值得看的非 AI 画师。只看公开数据能说明的事：作品有没有超出粉丝量的反响、是不是带着经历新来 X 的。
 * 画得好不好靠数据判断不准，由模型看图打分（quality），没看过图就不评。
 */
export const TIERS = ['newcomer', 'established', 'rising'] as const;
export type Tier = (typeof TIERS)[number];
export interface Discovery {
  tier: Tier | null;
  /** 排序用，0–100。不是质量分 */
  score: number;
  /** 模型看图给的 0–10；没看过为 null */
  quality: number | null;
  /** 中国画师 */
  chinese: boolean;
  /** 有依据认为不是 AI；false 只表示没有 AI 迹象 */
  nonAi: boolean;
  medianLikes: number | null;
  reasons: string[];
}
export const NO_DISCOVERY: Discovery = { tier: null, score: 0, quality: null, chinese: false, nonAi: false, medianLikes: null, reasons: [] };

const HOUR = 36e5, DAY = 24 * HOUR;
const SKIP: readonly Classification[] = ['ai', 'suspected_ai', 'mixed', 'non_artist', 'reposter'];
/** 粉丝数 → 好画师作品的点赞中位数。来自用户收藏过的 377 位画师（2026-12-28），收藏的多是热门图，所以只当上限参照 */
const EXPECTED: readonly [number, number][] = [[500, 1700], [1700, 2300], [5500, 2450], [17000, 3400], [55000, 5800], [250000, 15600]];
export function expectedLikes(followers: number): number {
  const x = Math.log(Math.max(1, followers));
  let prev = EXPECTED[0]!;
  if (followers <= prev[0]) return prev[1];
  for (const p of EXPECTED.slice(1)) {
    if (followers <= p[0]) { const a = Math.log(prev[0]), b = Math.log(p[0]); return prev[1] + ((x - a) / (b - a)) * (p[1] - prev[1]); }
    prev = p;
  }
  return prev[1];
}
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), i = s.length >> 1; return s.length % 2 ? s[i]! : (s[i - 1]! + s[i]!) / 2; };
const short = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)} 万` : String(Math.round(n)));

const CN_SITE = /bilibili|b23\.tv|weibo|lofter|mihuashi|米画师|微博|哔哩|b站|小红书|xiaohongshu|半次元|QQ ?群|爱发电|afdian/i;
const OFFSITE = /pixiv|bilibili|b23\.tv|weibo|lofter|mihuashi|artstation|instagram|tumblr|bsky|deviantart|小红书|xiaohongshu|米画师|微博|b站|afdian|爱发电/i;
const KANA = /[ぁ-んァ-ヶ]/, HAN = /[\u4e00-\u9fff]/, HANGUL = /[가-힣]/;

export function discover(d: Dossier, v: Pick<Verdict, 'classification' | 'aiScore' | 'by'>): Discovery {
  const { user: u, now } = d;
  const quality = d.model?.quality ?? null;
  // 有任何 AI 迹象的都不推荐
  if (SKIP.includes(v.classification) || (v.by !== 'user' && v.aiScore >= 20)) return { ...NO_DISCOVERY, quality };
  const pics = d.tweets.filter((t) => !t.isRetweet && !t.isReply && t.authorId === u.id && t.media.some((m) => m.type === 'photo'));
  const about = `${u.name ?? ''}\n${u.bio ?? ''}\n${u.links.join(' ')}`;
  if (pics.length < 3 || !(creativeSigns(d).any || v.classification === 'human')) return { ...NO_DISCOVERY, quality };

  // 刚发几小时的图赞数还没涨起来，不算
  const liked = pics.filter((t): t is XTweet & { likes: number } => (t.likes ?? null) !== null && (t.createdAt === null || now - t.createdAt > 6 * HOUR));
  const med = liked.length >= 3 ? median(liked.map((t) => t.likes)) : null;
  const f = u.followers;
  const reach = med !== null && f !== null ? med / expectedLikes(f) : null;

  const texts = `${u.bio ?? ''} ${pics.slice(0, 10).map((t) => t.text).join(' ')}`;
  const chinese = CN_SITE.test(about) || (HAN.test(texts) && !KANA.test(texts) && !HANGUL.test(texts));
  const event = readEvent(`${u.name ?? ''}\n${u.bio ?? ''}`)?.kind === 'booth';
  const offsite = OFFSITE.exec(about)?.[0] ?? null;
  const age = u.createdAt === null ? null : (now - u.createdAt) / DAY;
  const fresh = (age !== null && age <= 365) || (u.tweets !== null && u.tweets <= 150) || (u.media !== null && u.media <= 40);
  // 新来的，但不是新手：别处有主页、出过展，或作品一来就有反响
  const experienced = !!offsite || event || (reach !== null && reach >= 0.25);

  // 可信画师关注或转发过：同行认可，值得先看
  const backers = new Set([...d.social.trustedFollowers, ...d.social.trustedRetweeters].map((l) => l.id)).size;

  const reasons: string[] = [];
  if (f !== null && f >= 30000) reasons.push(`粉丝 ${short(f)}`);
  if (med !== null) reasons.push(`作品点赞中位数 ${short(med)}${reach !== null && reach >= 0.5 && f !== null && f < 30000 ? `，粉丝只有 ${short(f)}` : ''}`);
  if (fresh) reasons.push(age !== null && age <= 365 ? `来 X ${Math.max(1, Math.round(age / 30))} 个月` : `在 X 只发过 ${u.media ?? u.tweets} 条${u.media !== null ? '媒体推文' : '推文'}`);
  if (offsite) reasons.push(`另有 ${offsite}`);
  if (event) reasons.push('有同人展摊位');
  if (backers) reasons.unshift(`${backers} 位可信画师关注或转发过`);
  if (quality !== null) reasons.unshift(`模型看图 ${quality}/10`);

  // 盲评 24 张图：Haiku 的分集中在 5–8，好图 12 张里 11 张 ≥7，普通图 12 张里 2 张 ≥7
  const good = quality === null || quality >= 7;
  let tier: Tier | null = null;
  if (good && fresh && experienced) tier = 'newcomer';
  else if (good && f !== null && med !== null && ((f >= 30000 && med >= 800) || (f >= 10000 && reach! >= 0.8))) tier = 'established';
  else if (good && f !== null && f < 30000 && reach !== null && reach >= 0.25) tier = 'rising';
  // 看过图觉得很好的，数据平平也值得一看
  else if (quality !== null && quality >= 8 && (f === null || f < 30000)) tier = 'rising';

  const score = Math.round(Math.min(100, 40 * Math.min(1, reach ?? 0) + (quality === null ? 10 : 4 * quality) + (event ? 6 : 0) + Math.min(15, backers * 5) + (offsite ? 4 : 0) + (v.classification === 'human' ? 10 : 0)));
  return { tier, score, quality, chinese, nonAi: v.classification === 'human', medianLikes: med, reasons };
}
