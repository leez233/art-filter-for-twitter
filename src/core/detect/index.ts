import type { Settings } from '@/core/settings';
import type { Classification, Dossier, Evidence, TrustedLink, Verdict, XTweet } from '@/core/types';
import { mediaRate, withoutDump } from './activity';
import { compileRule } from './custom';
import { readEvent, readEventTweet } from './events';
import { areaTier, isGeneratorSize, isNeutral, isRoundCanvas } from './dimensions';
import { creativeSigns } from './signs';
import { deliveredOn, readPlatforms } from './platforms';
import { BUILTIN_RULES, RULES, type RuleCode } from './rules';
import { AI_HANDLE, CAREER, ILLUSTRATOR, isTechBio, isAiTag, isAntiAiTag, isFanBio, normalize, PROCESS, readAiTalk } from './text';

export { compileRule, matchCustomRule } from './custom';
export { briefOf } from './brief';
export { platformsOf } from './platforms';
export { mediaRate, BUILTIN_RULES };

export const ENGINE_VERSION = 28;

const DAY = 864e5;
/** Stable Diffusion 公开发布 */
const AI_ERA = Date.UTC(2022, 7, 22);
const MAX_TWEET_TEXT = 600;
/** 说明发的是以前的作品 */
const OLD_WORK = /過去絵|過去作|旧作|再掲|まとめ|旧图|舊圖|存货|库存|補檔|补档|搬家|old (?:art|works?|drawings?)|throwback|\brepost\b/i;
/** 自称在分享喜欢的作品，而不是自己画 */
const SHARES = /分享[^，。,.\n]{0,6}(?:喜欢|喜爱|好看|收藏)(?!画|畫)[^，。,.\n]{0,10}(?:作品|图|圖|画|畫|艺术|藝術|壁纸|壁紙)|(?:美图|美圖|壁纸|壁紙|图片|圖片)分享|\bshar(?:e|ing) (?:my )?favou?rite (?:anime|art|illust)/i;

type Strength = Evidence['strength'];
const pct = (x: number) => `${Math.round(x * 100)}%`;
const num = (x: number) => (x >= 10 ? String(Math.round(x)) : x.toFixed(1));
const clamp = (x: number) => (Number.isFinite(x) ? Math.min(100, Math.max(0, x)) : 0);
const latest = (ts: XTweet[]) => ts.reduce<number | null>((m, t) => (t.createdAt !== null && (m === null || t.createdAt > m) ? t.createdAt : m), null);

/** AI 标签 / 平台标记按条数和占比分档。只有一条时永远是弱证据 */
function repeated(n: number, seen: number): { weight: number; strength: Strength } {
  const share = n / seen;
  if (n === 1) return { weight: 20, strength: 'weak' };
  if (n >= 5 && share >= 0.6) return { weight: 85, strength: 'strong' };
  if (n >= 3 && share >= 0.5) return { weight: 65, strength: 'strong' };
  if (share >= 0.5 || (n >= 5 && share >= 0.2) || n >= 10) return { weight: 45, strength: 'medium' };
  return { weight: 30, strength: 'medium' };
}

/** 直接说明"图是 AI 做的"的证据。产量、用户名只能帮腔，没有这些就不会判疑似 */
const DIRECT = new Set<string>(['bio.ai.explicit', 'bio.ai.mixed', 'bio.ai.weak', 'tweet.ai_hashtag', 'tweet.ai_text', 'tweet.disclosed', 'dimensions.generator', 'platform.ai_site', 'pixiv.ai', 'pixiv.mixed', 'model.ai'] satisfies RuleCode[]);
const TWEET_LEVEL = new Set<string>(['tweet.ai_hashtag', 'tweet.ai_text', 'tweet.disclosed'] satisfies RuleCode[]);
const isDirect = (e: Evidence) => DIRECT.has(e.code) || (e.code.startsWith('custom.') && e.side !== 'human');

export function evaluate(d: Dossier, s: Settings): Verdict {
  const { user: u, now } = d;
  const evidence: Evidence[] = [];
  const push = (e: Evidence) => {
    const k = s.ruleWeights[e.code] ?? 1;
    if (k === 0) return;
    // 调低过权重的规则不再一票定论，改为参与累加
    evidence.push({ ...e, weight: Math.round(Math.min(100, e.weight * k)), strength: e.strength === 'decisive' && k < 1 ? 'strong' : e.strength });
  };
  const add = (code: RuleCode, weight: number, strength: Strength, detail: string, tweets?: XTweet[], at: number | null = null) => push({
    code, side: RULES[code].side, source: RULES[code].source, weight, strength, detail,
    at: tweets ? latest(tweets) : at, ...(tweets && { tweetIds: tweets.map((t) => t.id) }),
  });
  const note = (code: RuleCode, detail: string, at: number | null = null) => add(code, 0, 'weak', detail, undefined, at);

  // ---- 简介 ----
  const said = readAiTalk(u.bio ?? '', u.name ?? '');
  // 所在地栏常被拿来写「AI学習禁止」。只认说得明确的，简介已有明确说法时以简介为准
  const place = said && !['weak', 'topic'].includes(said.kind) ? null : readAiTalk(u.location ?? '');
  const talk = place && ['anti', 'explicit', 'mixed'].includes(place.kind) ? place : said, spot = talk && talk === place ? '所在地栏' : '简介';
  if (talk) {
    const hit = `「${talk.hit}」`;
    if (talk.kind === 'explicit') add('bio.ai.explicit', 100, 'decisive', `${talk === place ? spot : '昵称或简介'}自述用 AI 出图：${hit}`);
    else if (talk.kind === 'mixed') add('bio.ai.mixed', 90, 'decisive', `${spot}自述部分使用 AI 或 AI 加手绘：${hit}`);
    else if (talk.kind === 'weak') add('bio.ai.weak', 35, 'medium', `简介提到 AI，没写清怎么用：${hit}`);
    else if (talk.kind === 'anti') add('bio.anti_ai', 30, 'medium', `${spot}声明反对或不用 AI：${hit}`);
    // 简介没写画画，但挂着约稿、作品站链接的，也当画师看
    else if (readPlatforms(u).some((p) => p.kind !== 'ai') && !isTechBio(`${u.name ?? ''}\n${u.bio ?? ''}`) && !isFanBio(u.bio ?? '')) add('bio.ai.weak', 35, 'medium', `简介提到 AI，没写清怎么用：${hit}`);
    else note('bio.ai.topic', `简介谈到 AI，但不像画师：${hit}`);
  }
  if (AI_HANDLE.test(u.handle)) add('bio.ai.handle', 15, 'weak', `用户名 @${u.handle} 含 AI 绘画字样`);
  const club = (u.communities ?? []).find((c) => { const k = readAiTalk(c)?.kind; return !!k && k !== 'anti' && k !== 'topic'; });
  if (club) add('bio.ai.community', 25, 'medium', `主页展示了 AI 绘画群组：「${club.slice(0, 40)}」`);
  const career = CAREER.exec(`${u.name ?? ''}\n${u.bio ?? ''}`);
  if (career) add('bio.career', 20, 'weak', `简介提到出版或设计经历：「${career[0]}」`);
  const event = readEvent(`${u.name ?? ''}\n${u.bio ?? ''}\n${u.location ?? ''}`);
  if (event?.kind === 'booth') add('event.booth', 45, 'medium', `昵称或简介写着同人展摊位：「${event.hit}」`);
  else if (event) add('event.mention', 15, 'weak', `昵称或简介提到同人展：「${event.hit}」`);

  // ---- 平台 ----
  const platforms = readPlatforms(u);
  const named = (kind: string) => platforms.filter((p) => p.kind === kind);
  const commission = named('bans_ai'), aiSites = named('ai'), sponsor = named('neutral'), fanbox = named('fan_no_ai');
  const names = (ps: typeof platforms) => ps.map((p) => p.name).join('、');
  if (commission.length) add('platform.commission', commission.some((p) => p.viaLink) ? 25 : 18, 'medium', `主页挂有禁止 AI 作品的约稿平台：${names(commission)}`);
  // AI 作者也会自称画师，所以只有同时在禁 AI 的平台接稿才算
  const job = commission.length && !['explicit', 'mixed', 'weak'].includes(talk?.kind ?? '') ? ILLUSTRATOR.exec(`${u.name ?? ''}\n${u.bio ?? ''}`) : null;
  if (job) add('bio.illustrator', 12, 'weak', `自称「${job[0]}」，并在禁止 AI 作品的平台接稿`);
  if (aiSites.length) add('platform.ai_site', 35, 'medium', `主页链接到 AI 绘图站：${names(aiSites)}`);
  // 规则禁止，但不审核入驻，分数比约稿平台低
  if (fanbox.length) add('platform.fanbox', fanbox.some((p) => p.viaLink) ? 18 : 12, 'medium', '主页挂有 FANBOX，该平台禁止 AI 生成作品');
  if (sponsor.length) note('platform.sponsor', `主页有 ${names(sponsor)}，真人和 AI 作者都在用`);

  // ---- Pixiv：作者自己填的标注，最直接 ----
  const px = d.pixiv;
  if (px && px.checked > 0) {
    const of = `抽查 Pixiv 上 ${px.checked} 件作品（共 ${px.total} 件）`;
    // 是作者自己填的标注，两件以上、占一半就定论；只查到一件时留一点余地
    if (px.ai >= 1 && px.ai / px.checked >= 0.5) add('pixiv.ai', px.ai >= 2 ? 100 : 70, px.ai >= 2 ? 'decisive' : 'strong', `${of}，${px.ai} 件由作者自己标为 AI 生成`, undefined, px.at);
    else if (px.ai >= 2) add('pixiv.mixed', 70, 'strong', `${of}，${px.ai} 件由作者标为 AI 生成`, undefined, px.at);
    else if (px.nonAi >= 3 && px.nonAi / px.checked >= 0.5) add('pixiv.non_ai', px.nonAi >= 10 ? 45 : 30, 'medium', `${of}，${px.nonAi} 件由作者标为不是 AI`, undefined, px.at);
    // 只有一小部分标了 AI 的，早年的作品照样算数
    if ((!px.ai || px.ai / px.checked < 0.5) && px.early >= 1) add('pixiv.early', px.early >= 5 ? 55 : 25, px.early >= 5 ? 'strong' : 'medium', `${of}，${px.early} 件投稿于 AI 绘画流行之前`, undefined, px.at);
  }

  // ---- 推文：转推从不说明本人的作品 ----
  const own = d.tweets.filter((t) => !t.isRetweet && t.authorId === u.id);
  const pics = own.filter((t) => t.media.length > 0);
  const disclosed: XTweet[] = [], tagged: XTweet[] = [], stated: XTweet[] = [], anti: XTweet[] = [], wip: XTweet[] = [], wipText: XTweet[] = [], delivered: XTweet[] = [], stall: XTweet[] = [], fair: XTweet[] = [], old: XTweet[] = [];
  const tags = new Set<string>();
  let statedHit = '', wipHit = '', venue = '', fairHit = '';
  for (const t of own) {
    const text = normalize(t.text.slice(0, MAX_TWEET_TEXT)).replace(/#[^\s#]+/g, ' ');
    if (!t.media.length) {
      if (PROCESS.test(text)) wipText.push(t);
      continue;
    }
    let ai = false;
    if (t.aiDisclosed === true) { disclosed.push(t); ai = true; }
    const tag = t.hashtags.find(isAiTag);
    if (tag) { tagged.push(t); tags.add('#' + tag.replace(/^#/, '')); ai = true; }
    const say = readAiTalk(text);
    if (say?.kind === 'explicit' || say?.kind === 'mixed') { stated.push(t); statedHit ||= say.hit; ai = true; }
    else if (say?.kind === 'anti' || t.hashtags.some(isAntiAiTag)) anti.push(t);
    if (!ai) {
      const p = PROCESS.exec(text) ?? PROCESS.exec(t.hashtags.join(' '));
      if (p) { wip.push(t); wipHit ||= p[0]; }
      const v = deliveredOn(text + ' ' + t.hashtags.join(' '));
      if (v) { delivered.push(t); venue ||= v; }
      const ev = readEventTweet(text, t.hashtags);
      if (ev) { (ev.kind === 'booth' ? stall : fair).push(t); if (ev.kind === 'booth' || !fairHit) fairHit = ev.hit; }
    }
    if (t.createdAt !== null && t.createdAt < AI_ERA && t.media.some((m) => m.type === 'photo')) old.push(t);
  }
  const seen = pics.length;
  const ofSeen = (n: number) => `见到的 ${seen} 条原创媒体推文中有 ${n} 条（${pct(n / seen)}）`;
  if (disclosed.length) {
    const { weight, strength } = repeated(disclosed.length, seen);
    const src = [...new Set(disclosed.map((t) => t.aiSource).filter(Boolean))].join('、');
    add('tweet.disclosed', weight, strength, `${ofSeen(disclosed.length)}被 X 标记含 AI 内容${src ? `，来源 ${src}` : ''}`, disclosed);
  }
  if (tagged.length) {
    const { weight, strength } = repeated(tagged.length, seen);
    add('tweet.ai_hashtag', weight, strength, `${ofSeen(tagged.length)}带 AI 标签：${[...tags].slice(0, 3).join(' ')}`, tagged);
  }
  if (stated.length) {
    const { weight, strength } = repeated(stated.length, seen);
    add('tweet.ai_text', Math.round(weight * 0.7), strength, `${ofSeen(stated.length)}正文写明用 AI：「${statedHit}」`, stated);
  }
  if (anti.length) add('tweet.anti_ai', anti.length > 1 ? 15 : 8, 'weak', `${anti.length} 条原创媒体推文声明不用 AI 或禁止 AI 学习`, anti);
  if (wip.length) {
    const n = wip.length;
    add('process.wip', n >= 5 ? 50 : n >= 3 ? 40 : n === 2 ? 28 : 15, n >= 3 ? 'strong' : n === 2 ? 'medium' : 'weak', `${n} 条带媒体的原创推文提到草稿或作画过程：「${wipHit}」`, wip);
  }
  if (wipText.length >= 2) add('process.mention', 5, 'weak', `${wipText.length} 条纯文字推文提到草稿或作画过程`, wipText);
  if (delivered.length) {
    const n = delivered.length;
    add('platform.delivered', n >= 3 ? 50 : n === 2 ? 35 : 20, n >= 3 ? 'strong' : 'medium', `${n} 条带图推文写明在 ${venue} 交付了约稿`, delivered);
  }

  if (stall.length + fair.length) {
    const n = stall.length, all = [...stall, ...fair];
    add('event.tweets', n >= 3 ? 35 : n >= 1 ? 25 : all.length >= 3 ? 15 : 8, n ? 'medium' : 'weak', `${all.length} 条带媒体的原创推文与同人展有关${n ? `，其中 ${n} 条像出展方发的` : ''}：「${fairHit}」`, all);
  }

  // ---- 图片尺寸 ----
  let sized = 0, gen = 0, example = '', areaImages = 0, genBulk = false;
  /** 每一档固定面积各有哪些图，横竖算同一种 */
  const tiers = new Map<number, string[]>();
  // 同一张图反复发只算一次
  const counted = new Set<string>();
  const genTweets: XTweet[] = [];
  for (const t of pics) {
    let hit = false;
    for (const m of t.media) {
      if (m.type !== 'photo' || m.width === null || m.height === null || isNeutral(m.width, m.height) || counted.has(m.key)) continue;
      counted.add(m.key);
      sized++;
      const tier = areaTier(m.width, m.height);
      if (tier !== null) tiers.set(tier, [...(tiers.get(tier) ?? []), [m.width, m.height].sort((a, b) => b - a).join('×')]);
      if (isGeneratorSize(m.width, m.height)) { gen++; hit = true; example ||= `${m.width}×${m.height}`; }
    }
    if (hit) genTweets.push(t);
  }
  if (gen >= 3 && genTweets.length >= 2 && gen / sized >= 0.6) {
    const many = gen >= 5 && genTweets.length >= 3;
    // 多种长宽比、同一个像素总数：几乎只会是模型出图。仍只判疑似，等别的证据来确认
    const area = [...tiers.values()].find((l) => l.length >= 5 && new Set(l).size >= 3);
    if (many && area) {
      areaImages = area.length;
      add('dimensions.generator', 70, 'strong', `${area.length} 张原创图长宽比不同，总像素却几乎一样，是模型按固定面积出图的特征，例如 ${[...new Set(area)].slice(0, 3).join('、')}`, genTweets);
    } else if (gen >= 20 && genTweets.length >= 10 && gen / sized >= 0.7) {
      // 几十张图绝大多数落在出图尺寸上：用户图库里 20 张以上的 41 位非 AI 画师没有一位如此
      genBulk = true;
      add('dimensions.generator', 80, 'strong', `${sized} 张原创图中有 ${gen} 张（${pct(gen / sized)}）是 AI 出图的尺寸或比例，分布在 ${genTweets.length} 条推文里，例如 ${example}`, genTweets);
    } else add('dimensions.generator', many ? 45 : 30, 'medium', `${sized} 张原创图中有 ${gen} 张（${pct(gen / sized)}）是 AI 出图的尺寸或比例，例如 ${example}`, genTweets);
  }

  const canvases = [...new Map(pics.flatMap((t) => t.media.filter((m) => m.type === 'photo' && m.width !== null && m.height !== null)).map((m) => [m.key, m])).values()];
  const round = canvases.filter((m) => isRoundCanvas(m.width!, m.height!));
  const roundShapes = new Set(round.map((m) => `${m.width}×${m.height}`));
  if (round.length >= 5 && round.length / canvases.length >= 0.6 && roundShapes.size >= 2) {
    add('dimensions.canvas', 30, 'medium', `${canvases.length} 张原创图中有 ${round.length} 张（${pct(round.length / canvases.length)}）是人手填的整数画布，例如 ${[...roundShapes].slice(0, 3).join('、')}`);
  }

  // ---- 历史 ----
  // 一年半以上，月月都有几张、从不猛发：像长期画画的人。AI 也可能发得慢，所以只算弱证据
  const dated = pics.filter((t) => t.createdAt !== null && t.media.some((m) => m.type === 'photo'));
  if (dated.length >= 25) {
    const at = dated.map((t) => t.createdAt!), first = Math.min(...at), span = (Math.max(...at) - first) / DAY;
    const months = new Set(at.map((x) => Math.floor((x - first) / (30 * DAY))));
    if (span >= 540 && months.size / Math.ceil((span + 1) / 30) >= 0.7 && dated.length / (span / 30) <= 8) add('history.steady', 12, 'weak', `${Math.round(span / 30)} 个月里几乎月月发图，平均每月 ${num(dated.length / (span / 30))} 条，节奏稳定`);
  }
  if (old.length) add('history.pre_ai_images', old.length >= 5 ? 55 : old.length >= 2 ? 40 : 25, old.length >= 5 ? 'strong' : 'medium', `2022-08-22 之前就有 ${old.length} 条原创图片推文`, old);
  if (u.createdAt !== null && u.createdAt < AI_ERA) add('history.account_age', 8, 'weak', `账号注册于 ${new Date(u.createdAt).toISOString().slice(0, 10)}，早于 AI 绘画流行`, undefined, u.createdAt);

  // ---- 产量 ----
  // 一口气搬来的库存不算产量。新号的平均数最容易被库存撑高，所以至少按 90 天摊
  const rate = mediaRate(withoutDump(d.snapshots), now);
  const age = u.createdAt === null ? null : (now - u.createdAt) / DAY;
  const perDay = rate.reliable ? rate.d30 : u.media !== null && age !== null ? u.media / Math.max(age, 90) : null;
  const steady = perDay !== null && perDay >= 1.5;
  if (steady) {
    add('activity.high_output', perDay >= 6 ? 40 : perDay >= 4 ? 25 : 12, perDay >= 4 ? 'medium' : 'weak', `${rate.reliable ? '近 30 天' : age! < 90 ? '新号按 90 天摊，' : '注册以来'}日均 ${num(perDay)} 条媒体推文`);
  }
  if (rate.reliable && rate.d90 !== null && rate.d90 >= 2 && rate.spanDays >= 60) add('activity.sustained', 15, 'weak', `近 90 天日均 ${num(rate.d90)} 条媒体推文，持续高产`);
  if (rate.reliable && rate.d7 !== null && rate.d90 !== null && rate.spanDays >= 60 && rate.d7 >= 2 && rate.d7 >= rate.d90 * 3) {
    add('activity.sudden_change', 8, 'weak', `近 7 天日均 ${num(rate.d7)} 条媒体推文，近 90 天平均只有 ${num(rate.d90)} 条`);
  }
  // 新版 X 只在主页给媒体总数，多数人算不出上面的频率。改数实际见到的发图日期，只会少算，不会多算
  // 按天数不按张数：差分、线稿、库存一次发再多也只算一天；过程图和旧作不算新图
  const skip = new Set([...wip, ...delivered].map((t) => t.id));
  const fresh = pics.filter((t) => !t.isReply && t.createdAt !== null && !skip.has(t.id) && !OLD_WORK.test(`${t.text} ${t.hashtags.join(' ')}`) && t.media.some((m) => m.type === 'photo'));
  const dayOf = (t: XTweet) => Math.floor(t.createdAt! / DAY);
  const lastDay = fresh.reduce((m, t) => Math.max(m, dayOf(t)), 0);
  const daysIn = (n: number) => new Set(fresh.map(dayOf).filter((x) => lastDay - x < n)).size;
  const month = daysIn(30), recent = daysIn(10);
  // 按见到的最后一条算，可能是很久以前
  const asOf = now / DAY - lastDay > 30 ? `截至 ${new Date(lastDay * DAY).toISOString().slice(0, 10)} 的 ` : '';
  // 老账号很晚才开始发图时，按注册时间平均会把频率摊没。改看最近一个月实际见到的条数；每天最多算 10 条，要有 15 天以上，搬库存不会被算进来
  const perDayOf = (n: number) => { const c = new Map<number, number>(); for (const t of fresh) if (lastDay - dayOf(t) < n) c.set(dayOf(t), Math.min(10, (c.get(dayOf(t)) ?? 0) + 1)); return [...c.values()].reduce((a, b) => a + b, 0); };
  const inMonth = perDayOf(30), inTen = perDayOf(10), seenRate = month >= 15 ? inMonth / 30 : 0;
  if (!steady && seenRate >= 1.5) add('activity.high_output', seenRate >= 6 ? 40 : seenRate >= 4 ? 25 : 12, seenRate >= 4 ? 'medium' : 'weak', `${asOf}30 天里 ${month} 天发了至少 ${inMonth} 条新图，日均 ${num(seenRate)} 条`);
  if (month >= 20) add('activity.daily_posts', month >= 26 ? 20 : 12, 'weak', `${asOf}30 天里至少有 ${month} 天发了新图`);
  // 刚打开主页时只加载了最近一段，先按这一段算
  else if (recent >= 8) add('activity.daily_posts', 8, 'weak', `${asOf}10 天里至少有 ${recent} 天发了新图`);
  else if (recent >= 6 && inTen >= recent * 2) add('activity.daily_posts', 12, 'weak', `${asOf}10 天里有 ${recent} 天发了至少 ${inTen} 条新图，几乎每次都连发几条`);
  const dense = month >= 20 || recent >= 8 || (recent >= 6 && inTen >= recent * 2) || seenRate >= 1.5 || (perDay !== null && perDay >= 4);
  const mediaShare = u.media !== null && u.tweets !== null && u.tweets > 0 ? Math.min(1, u.media / u.tweets) : null;
  if (mediaShare !== null) note('activity.media_share', `${u.tweets} 条推文中 ${u.media} 条带媒体（${pct(mediaShare)}）`);

  // ---- 社交：只看一跳 ----
  const trust = (l: TrustedLink) => {
    const f = l.followingCount;
    const selective = f === null ? 0.5 : f <= 300 ? 1 : f <= 1000 ? 0.7 : f <= 3000 ? 0.4 : 0.15;
    return selective * (l.auto ? 0.6 : 1) * 0.5 ** (Math.max(0, now - l.at) / (365 * DAY));
  };
  const who = (ls: TrustedLink[]) => ls.slice(0, 3).map((l) => (l.handle ? '@' + l.handle : l.id)).join('、') + (ls.length > 3 ? ' 等' : '');
  const { trustedRetweeters: tr, retweetedAi } = d.social;
  // 自动加入的可信画师，如果你自己也关注，算在“你关注的画师”那一项里，分量更合适
  const mine = new Set(d.known?.artists ?? []);
  const tf = d.social.trustedFollowers.filter((l) => !(l.auto && mine.has(l.id)));
  if (tf.length) {
    const sum = tf.reduce((a, l) => a + trust(l), 0);
    add('social.trusted_followers', 40 * (1 - Math.exp(-sum / 1.5)), sum >= 2 ? 'strong' : sum >= 0.6 ? 'medium' : 'weak', `${tf.length} 位可信画师关注了此人：${who(tf)}`, undefined, Math.max(...tf.map((l) => l.at)));
  }
  if (tr.length) {
    // 自动可信、你也关注的人上面算在“你认识的”里，同样算已经计过
    const ids = new Set(d.social.trustedFollowers.map((l) => l.id));
    const sum = tr.reduce((a, l) => a + trust(l) * Math.min(2, 1 + Math.log2(Math.max(1, l.count)) / 3) * (ids.has(l.id) ? 0.5 : 1), 0);
    const times = tr.reduce((a, l) => a + l.count, 0);
    add('social.trusted_retweeters', 45 * (1 - Math.exp(-sum / 1.5)), sum >= 2 ? 'strong' : sum >= 0.6 ? 'medium' : 'weak', `${tr.length} 位可信画师共 ${times} 次转发过此人作品：${who(tr)}`, undefined, Math.max(...tr.map((l) => l.at)));
  }
  // 关注此人的是谁：想关注谁自己说了算，被真人画师关注却很难造假，所以只看这一边。没被画师关注不扣分
  const fans = d.fans;
  if (fans && fans.n >= 15) {
    // 可信画师和你认识的画师另外算，这里扣掉
    const counted = [...new Set([...tf.map((l) => l.id), ...mine])];
    // 有名单就按人扣，扣的是他实际占的分量；旧记录没有名单，只能按出现过就扣
    const inFans = new Set(fans.ids), hits = fans.who ? counted.filter((x) => x in fans.who!) : counted.filter((x) => inFans.has(x));
    const artists = Math.max(0, fans.artists - hits.length), left = fans.points - (fans.who ? hits.reduce((a, x) => a + fans.who![x]!, 0) : hits.length * 1.5);
    const art = artists / fans.n, of = `抽看关注此人的 ${fans.n} 位`;
    const many = art >= 0.3 || left >= 6;
    if (artists >= 3 && art >= 0.12) add('social.fans_artists', many ? 25 : 15, many ? 'medium' : 'weak', `${of}，其中 ${artists} 位（${pct(art)}）是接稿或反 AI 的画师`, undefined, fans.at);
  }
  // 你关注的画师里有谁也关注了此人。这些人你挑过一遍，比陌生关注者可信。已设为可信画师的上面算过，不重复
  if (d.known) {
    const counted = new Set(tf.map((l) => l.id)), k = d.known.artists.filter((x) => !counted.has(x)).length;
    if (k) add('social.known_artists', k >= 5 ? 40 : k >= 3 ? 32 : k === 2 ? 22 : 12, k >= 2 ? 'medium' : 'weak', `你关注的画师里，有 ${k} 位也关注了此人`, undefined, d.known.at);
  }
  if (retweetedAi.length) note('social.retweeted_ai', `转发过 ${retweetedAi.length} 位已确认的 AI 创作者：${who(retweetedAi)}`, Math.max(...retweetedAi.map((l) => l.at)));

  // ---- 自定义规则 ----
  for (const rule of s.customRules) {
    if (!rule.enabled || rule.weight === 0) continue;
    const { match } = compileRule(rule);
    if (!match) continue;
    let hit: string | null = null;
    const hits: XTweet[] = [];
    const strip = (x: string) => x.replace(/^#/, '');
    if (rule.target === 'bio') hit = match(`${u.name ?? ''}\n${u.bio ?? ''}`);
    else if (rule.target === 'link') for (const l of [...u.links, u.website ?? '']) hit ??= l ? match(l) : null;
    else for (const t of own) {
      let m: string | null = null;
      if (rule.target === 'tweet') m = match(t.text);
      else for (const h of t.hashtags) m ??= match('#' + strip(h)) ?? match(strip(h));
      if (m) { hits.push(t); hit ??= m; }
    }
    if (hit === null) continue;
    push({
      code: `custom.${rule.id}`, side: rule.side, weight: rule.weight, strength: rule.weight >= 60 ? 'strong' : rule.weight >= 25 ? 'medium' : 'weak',
      source: rule.target === 'bio' ? 'bio' : rule.target === 'link' ? 'platform' : 'tweet',
      detail: `自定义规则「${rule.name}」命中「${hit}」${hits.length ? `，共 ${hits.length} 条推文` : ''}`,
      at: latest(hits), ...(hits.length && { tweetIds: hits.map((t) => t.id) }),
    });
  }

  // 同一条推文又有标记、又有标签、又写了说明，仍只是一条：从最重的算起，后面的只按新增的推文计分，全重复的留 5 分作补充
  const seenIn = new Set<string>();
  for (const e of evidence.filter((x) => TWEET_LEVEL.has(x.code)).sort((a, b) => b.weight - a.weight)) {
    const ids = e.tweetIds ?? [], added = ids.filter((x) => !seenIn.has(x));
    if (seenIn.size && ids.length) e.weight = Math.max(Math.min(5, e.weight), Math.round((e.weight * added.length) / ids.length));
    added.forEach((x) => seenIn.add(x));
  }

  // ---- 模型 ----
  const m = d.model;
  if (m) {
    const c = m.classification, why = m.evidence.slice(0, 2).join('；');
    const leansAi = c === 'ai' || c === 'suspected_ai' || c === 'mixed', leansHuman = c === 'human';
    if (leansAi) add('model.ai', clamp(m.aiScore) / 2, 'medium', `模型 ${m.model} ${c === 'mixed' ? '认为是 AI 与手绘混合' : '倾向 AI'}（AI 评分 ${Math.round(clamp(m.aiScore))}，不是概率）${why ? '：' + why : ''}`, undefined, m.at);
    if (leansHuman) add('model.human', clamp(m.humanScore) / 2, 'medium', `模型 ${m.model} 倾向真人（评分 ${Math.round(clamp(m.humanScore))}，不是概率）${why ? '：' + why : ''}`, undefined, m.at);
    // 模型不敢下结论，但自己打的分明显偏一边：算弱证据，让人看得见，单独不会改变结论
    const ma = clamp(m.aiScore), mh = clamp(m.humanScore);
    if (c === 'unknown' && ma >= 30 && ma - mh >= 15) add('model.lean_ai', Math.min(15, ma / 4), 'weak', `模型 ${m.model} 没有下结论，但偏向 AI（AI ${Math.round(ma)}，手绘 ${Math.round(mh)}）${why ? '：' + why : ''}`, undefined, m.at);
    else if (c === 'unknown' && mh >= 30 && mh - ma >= 15) add('model.lean_human', Math.min(15, mh / 4), 'weak', `模型 ${m.model} 没有下结论，但偏向手绘（手绘 ${Math.round(mh)}，AI ${Math.round(ma)}）${why ? '：' + why : ''}`, undefined, m.at);
    else if (!leansAi && !leansHuman) note('model.other', `模型 ${m.model} 认为是${LABEL[c]}${why ? '：' + why : ''}`, m.at);
  }

  // ---- 结论 ----
  // 几乎没有原创图的账号
  let quiet: Classification | null = null;
  const reposts = d.tweets.filter((t) => t.isRetweet).length;
  if (d.tweets.length >= 20 && reposts / d.tweets.length >= 0.8 && seen <= 2) {
    quiet = 'reposter';
    note('activity.reposter', `见到的 ${d.tweets.length} 条推文中 ${reposts} 条是转推，原创媒体推文只有 ${seen} 条`);
  } else if (seen <= 2 && u.tweets !== null && u.media !== null && u.tweets >= 100 && u.media / u.tweets < 0.03 && u.media < 60 && !creativeSigns(d).any && !pics.some((t) => (t.likes ?? 0) >= 100)) {
    // 爱聊天的画师带图占比也很低（可以低到 3% 左右），所以还要看绝对数量、创作迹象和反响
    quiet = 'non_artist';
    note('activity.rarely_media', `${u.tweets} 条推文中只有 ${u.media} 条带媒体`);
  }

  // 图多是截图、表情包，又没有任何创作迹象和反响：日常账号。低清本身不说明问题，很多画师也只发小图，所以要几条同时满足
  if (!quiet && seen >= 8 && !old.length && !wip.length) {
    const small = pics.filter((t) => t.media.every((m) => m.type !== 'photo' || Math.max(m.width ?? 0, m.height ?? 0) <= 1350)).length;
    const known = pics.flatMap((t) => ((t.likes ?? null) === null ? [] : [t.likes!])).sort((a, b) => a - b);
    const mid = known[known.length >> 1];
    if (small / seen >= 0.6 && known.length >= 5 && mid! < 60 && !creativeSigns(d).any) {
      quiet = 'non_artist';
      note('activity.casual_images', `见到的 ${seen} 条图片推文多是截图或小图，点赞中位数 ${mid}，也没有创作相关的说明`);
    }
  }

  // 图多由手机截屏裁成（宽 1070–1079，高度各异），又自称在分享喜欢的作品：不是自己画的。单看截屏会误伤画师，要两条同时满足
  if (!quiet && seen >= 8 && !wip.length && !commission.length && creativeSigns(d).tweets < 2) {
    const share = SHARES.exec(normalize(u.bio ?? ''));
    const photos = pics.flatMap((t) => t.media.filter((m) => m.type === 'photo' && m.width !== null && m.height !== null));
    const crops = photos.filter((m) => m.width! >= 1070 && m.width! <= 1079);
    if (share && crops.length >= 5 && crops.length / photos.length >= 0.5 && new Set(crops.map((m) => m.height)).size >= 4) {
      quiet = 'reposter';
      note('activity.sharer', `简介说是在分享作品：「${share[0]}」，${photos.length} 张图中有 ${crops.length} 张像手机截屏裁出来的`);
    }
  }

  // 兜底提示：发图明显偏密的画师。和日常账号分开：图要够大、不是截屏，还要有创作迹象或像样的反响
  if (dense && !quiet && seen >= 8) {
    const photos = pics.flatMap((t) => t.media.filter((m) => m.type === 'photo' && m.width !== null && m.height !== null));
    const proper = photos.filter((m) => Math.max(m.width!, m.height!) >= 1200 && !(m.width! >= 1070 && m.width! <= 1080)).length;
    const likes = pics.flatMap((t) => ((t.likes ?? null) === null ? [] : [t.likes!])).sort((a, b) => a - b);
    if (photos.length > 0 && proper / photos.length >= 0.6 && (creativeSigns(d).any || (likes.length >= 5 && likes[likes.length >> 1]! >= 100))) note('activity.prolific', '发图频率明显偏高，但没有别的线索能说明是不是 AI');
  }

  const byRules = conclude(evidence.filter((e) => e.source !== 'model'), s, quiet);
  let { classification, aiScore, humanScore } = conclude(evidence, s, quiet);
  if (m && classification !== byRules.classification && (classification === 'ai' || classification === 'mixed')
    && !evidence.some((e) => isDirect(e) && e.source !== 'model')) classification = 'suspected_ai';
  // 直接证据只有尺寸时最多疑似，产量不能帮它定论。文字模型看到的尺寸统计和规则是同一份，不算印证；看过图的才算。
  // 例外：10 张以上、长宽比各异而总像素相同，这种指纹真人画布凑不出来（用户图库 8587 张非 AI 图里没有一位画师以它为主），加上高产就够定论
  const direct = evidence.filter((e) => isDirect(e) && (e.source !== 'model' || m?.usedVision));
  if (classification === 'ai' && areaImages < 10 && !genBulk && direct.length && direct.every((e) => e.code === 'dimensions.generator')) { classification = 'suspected_ai'; if (byRules.classification === 'ai') byRules.classification = 'suspected_ai'; }
  // 没看图的模型手里只有简介和统计，规则都读过了：它单独不能把人判成手绘，也不能把规则的疑似抹掉。看过图的模型算新证据，可以
  const ownHuman = evidence.reduce((a, e) => a + (e.side === 'human' && e.source !== 'model' ? e.weight : 0), 0);
  if (m && classification !== byRules.classification && ((classification === 'human' && !m.usedVision && ownHuman < 15) || (classification === 'unknown' && ['ai', 'suspected_ai', 'mixed'].includes(byRules.classification) && !m.usedVision && ownHuman < 15))) classification = byRules.classification;
  if (m && classification === 'unknown' && (m.classification === 'non_artist' || m.classification === 'reposter')
    // 只见过一两条就说不是画师，太草率
    && seen + reposts >= 5 && !creativeSigns(d).any && s.ruleWeights['model.other'] !== 0) classification = m.classification;
  let by: Verdict['by'] = classification === byRules.classification ? 'rules' : 'model';

  if (d.override) {
    classification = d.override.classification;
    by = 'user';
    // 手动指定不受 ruleWeights 影响
    evidence.push({
      code: 'user.override', side: RULES['user.override'].side, source: 'user', strength: 'decisive', weight: 0, at: d.override.at,
      detail: `你手动指定为${LABEL[classification]}${d.override.note ? `：${d.override.note}` : ''}`,
    });
  }

  const rank = (e: Evidence) => (e.source === 'user' ? 2000 : 0) + (e.strength === 'decisive' ? 1000 : 0) + (e.side === 'context' ? -1 : 0) + e.weight;
  evidence.sort((a, b) => rank(b) - rank(a));
  return { userId: u.id, classification, aiScore, humanScore, coverage: coverage(d, own.length, seen, rate.reliable), evidence, by, at: now, engineVersion: ENGINE_VERSION };
}

const LABEL: Record<Classification, string> = {
  human: '真人', ai: 'AI', suspected_ai: '疑似 AI', mixed: '混合', unknown: '无法判断', non_artist: '非画师', reposter: '搬运或转发号',
};

function conclude(ev: Evidence[], s: Settings, quiet: Classification | null): Pick<Verdict, 'classification' | 'aiScore' | 'humanScore'> {
  const T = s.thresholds;
  // 混合证据：AI 部分全计，真人部分计一半（加笔不等于手绘）
  const total = (side: 'ai' | 'human') => Math.round(Math.min(100, ev.reduce((a, e) => a + (e.side === side ? e.weight : e.side === 'mixed' ? e.weight * (side === 'ai' ? 1 : 0.5) : 0), 0)));
  const aiScore = total('ai'), humanScore = total('human');
  const done = (classification: Classification) => ({ classification, aiScore, humanScore });

  const decisive = ev.find((e) => e.strength === 'decisive' && e.side !== 'context');
  if (decisive) return done(decisive.side === 'human' ? 'human' : decisive.side === 'mixed' ? 'mixed' : 'ai');

  const direct = ev.filter(isDirect);
  const marked = new Set(direct.filter((e) => TWEET_LEVEL.has(e.code)).flatMap((e) => e.tweetIds ?? []));
  const sources = new Set(direct.map((e) => e.source));
  // 判 AI 需要一条强证据，或至少两种独立来源；全靠推文标记时至少 3 条不同推文
  const enough = direct.some((e) => e.strength === 'strong')
    || (sources.size >= 2 && (marked.size >= 3 || direct.some((e) => !TWEET_LEVEL.has(e.code) && e.source !== 'model')));
  const ai = aiScore >= T.ai && enough;
  const suspected = direct.length > 0 && aiScore >= T.suspected;
  const human = humanScore >= T.human;

  // 最硬的依据说的是“部分用 AI”，就别说成全是 AI
  if (ai && direct.some((e) => e.side === 'mixed' && e.strength === 'strong') && !direct.some((e) => e.side === 'ai' && e.strength === 'strong')) return done('mixed');
  // 真人证据足够，同时反复发 AI 图：混合。否则证据冲突，不下结论
  if (human && (ai || (suspected && marked.size >= 2))) return done('mixed');
  if (human && suspected) return done('unknown');
  // 只靠摊位号，而简介又提到 AI（例如「AI製」）：出展的人里也有用 AI 的，不下结论
  const booth = ev.find((e) => e.code === 'event.booth')?.weight ?? 0;
  if (human && humanScore - booth < T.human && ev.some((e) => e.code === 'bio.ai.weak' || e.code === 'bio.ai.topic')) return done('unknown');
  if (human) return done('human');
  if (quiet && marked.size < 2) return done(quiet);
  if (ai) return done('ai');
  if (suspected) return done('suspected_ai');
  return done('unknown');
}

/** 手头资料有多全：简介、计数、见过的原创图、采样跨度、社交关系 */
function coverage(d: Dossier, own: number, seen: number, reliable: boolean): number {
  const u = d.user;
  const c = (u.bio !== null ? 0.2 : 0) + (u.createdAt !== null ? 0.05 : 0) + (u.media !== null && u.tweets !== null ? 0.1 : 0)
    + 0.35 * Math.min(1, seen / 10) + 0.1 * Math.min(1, own / 20) + (reliable ? 0.15 : 0)
    + (d.social.trustedFollowers.length || d.social.trustedRetweeters.length ? 0.05 : 0);
  return Math.round(c * 100) / 100;
}
