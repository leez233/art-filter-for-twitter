import type { Classification, Evidence, Verdict } from '../types';
import type { RuleCode } from './rules';

/** 接在 @id 后面的极短依据，几个字说清是什么证据；完整理由在浮窗里。没列出的只作说明，不显示 */
const SHORT: Partial<Record<RuleCode, string>> = {
  'bio.ai.explicit': '简介自述', 'bio.ai.mixed': '自述 AI＋手绘', 'bio.ai.weak': '简介提到 AI', 'bio.ai.handle': '用户名含 AI', 'bio.ai.community': 'AI 群组',
  'tweet.ai_hashtag': 'AI 话题', 'tweet.ai_text': '推文自述', 'tweet.disclosed': 'X 标记', 'dimensions.generator': 'AI 尺寸', 'platform.ai_site': 'AI 绘图站',
  'activity.high_output': '高产', 'activity.sustained': '持续高产', 'activity.sudden_change': '产量突增', 'activity.daily_posts': '几乎日更', 'model.ai': '模型判断', 'pixiv.ai': 'Pixiv 标 AI', 'pixiv.mixed': 'Pixiv 部分 AI',
  'bio.anti_ai': '反对 AI', 'bio.career': '出版经历', 'event.booth': '同人展摊位', 'event.mention': '提到同人展', 'event.tweets': '出展', 'tweet.anti_ai': '推文反对 AI',
  'process.wip': '过程图', 'process.mention': '提到过程', 'dimensions.canvas': '整数画布', 'history.steady': '长期稳定', 'history.pre_ai_images': '早期作品', 'history.account_age': '老账号',
  'platform.commission': '约稿平台', 'platform.fanbox': 'FANBOX', 'bio.illustrator': '接稿插画师', 'social.fans_artists': '被画师关注', 'social.known_artists': '你关注的画师也关注', 'platform.delivered': '约稿交付', 'social.trusted_followers': '可信画师关注', 'social.trusted_retweeters': '可信画师转发', 'model.human': '模型判断', 'model.lean_ai': '模型略偏 AI', 'model.lean_human': '模型略偏手绘', 'pixiv.non_ai': 'Pixiv 标非 AI', 'pixiv.early': 'Pixiv 早期作品',
};
/** 判为搬运、非画师的原因 */
const QUIET: Partial<Record<RuleCode, string>> = { 'activity.sharer': '分享他人作品', 'activity.reposter': '以转推为主', 'activity.casual_images': '多是截图', 'activity.rarely_media': '很少发图' };
/** 条数有意义的才带上 */
const COUNTED = new Set<string>(['tweet.ai_hashtag', 'tweet.ai_text', 'tweet.disclosed', 'process.wip', 'event.tweets', 'platform.delivered', 'history.pre_ai_images'] satisfies RuleCode[]);
const SIDES: Partial<Record<Classification, Evidence['side'][]>> = { ai: ['ai', 'mixed'], suspected_ai: ['ai', 'mixed'], mixed: ['mixed', 'ai'], human: ['human'] };

/** 只取支持该结论的最强两条。未知没有支持方，由分数说明 */
export function briefOf(v: Pick<Verdict, 'classification' | 'evidence'>): string {
  if (v.classification === 'reposter' || v.classification === 'non_artist') return v.evidence.map((e) => QUIET[e.code as RuleCode]).find(Boolean) ?? '';
  const sides = SIDES[v.classification];
  if (!sides) return '';
  return v.evidence
    .filter((e) => sides.includes(e.side) && e.weight > 0)
    .sort((a, b) => Number(b.strength === 'decisive') - Number(a.strength === 'decisive') || b.weight - a.weight)
    .flatMap((e) => {
      const s = e.code.startsWith('custom.') ? '自定义规则' : SHORT[e.code as RuleCode];
      const n = e.tweetIds?.length ?? 0;
      return s ? [COUNTED.has(e.code) && n > 1 ? `${s} ×${n}` : s] : [];
    })
    .filter((s, i, a) => a.indexOf(s) === i)
    .slice(0, 2)
    .join(' · ');
}
