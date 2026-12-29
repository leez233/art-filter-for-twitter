import type { VerdictView } from '@/app/api';
import type { Action, Settings } from './settings';
import type { Classification } from './types';

export interface PostContext {
  isRetweet: boolean;
  isReply: boolean;
  /** 带不带图片，视频不算。null：没读到，按没图处理 */
  hasImages: boolean | null;
  disclosed: boolean;
  /** 用户正在看这条推文的详情，或正在看此人的主页 */
  visiting: boolean;
  isSelf: boolean;
  /** 用户点过"看一眼" */
  revealed: boolean;
}
export interface Decision { action: Action; reason: 'author' | 'account' | 'disclosed' | 'none' }

/** 策略只需要这部分设置，页面脚本也拿不到其余的 */
export type PolicySettings = Omit<Settings, 'ai' | 'customRules' | 'ruleWeights'>;

const RANK: Record<Action, number> = { none: 0, badge: 1, fold: 2, hide: 3 };
const RISK: readonly Classification[] = ['ai', 'suspected_ai', 'mixed'];
export const isActive = (s: PolicySettings, now: number) => s.enabled && s.pausedUntil <= now;

/** 这个账号到没到处理线。只看 AI 分数，手动指定为 AI 的直接算；指定为别的、已关注且豁免的不算 */
export function accountHit(view: VerdictView | null, s: PolicySettings): boolean {
  if (!view || s.accountAction === 'none') return false;
  if (view.by === 'user') return view.classification === 'ai';
  if (s.exemptFollowed && view.viewerFollows) return false;
  return RISK.includes(view.classification) && view.aiScore >= s.accountThreshold;
}

/** 一条推文最终怎么处理。纯函数，隐藏随时可逆 */
export function decide(view: VerdictView | null, post: PostContext, s: PolicySettings, now: number): Decision {
  if (!isActive(s, now) || post.isSelf) return { action: 'none', reason: 'none' };
  let best: Decision = { action: 'none', reason: 'none' };
  // 账号处理管这个人的全部推文，不分有没有图。正在看此人时不挡
  if (accountHit(view, s) && !post.visiting && !post.revealed) return { action: s.accountAction === 'hide' ? 'hide' : 'fold', reason: 'account' };
  // 纯文字、纯视频的推文不判断，连标记也不放。详情页和主页的结论另外显示，不受影响
  if (s.onlyWithImages && !post.hasImages) return best;

  if (view) {
    let a = s.actions[view.classification];
    const byUser = view.by === 'user';
    // 手动指定的不受豁免影响
    if (RANK[a] > 1 && !byUser && s.exemptFollowed && view.viewerFollows) a = 'badge';
    if (RANK[a] > 1 && ((post.isRetweet && !s.filterRetweets) || (post.isReply && !s.filterReplies))) a = 'badge';
    // 手绘、未知等不算风险标记，是否显示结论由 showsLabel 决定
    if (a === 'badge' && !RISK.includes(view.classification)) a = 'none';
    best = { action: a, reason: 'author' };
  }
  // 单条推文的 AI 标记与作者结论无关；用户信任的作者除外
  if (post.disclosed && !(view?.by === 'user' && view.classification === 'human') && RANK[s.disclosedTweetAction] > RANK[best.action]) {
    best = { action: s.disclosedTweetAction, reason: 'disclosed' };
  }
  if (RANK[best.action] > 1 && (post.visiting || post.revealed)) best = { ...best, action: 'badge' };
  return best;
}
/** 没有风险时，要不要在时间线上给出结论 */
export const showsLabel = (view: VerdictView | null, post: Pick<PostContext, 'hasImages' | 'isSelf'>, d: Decision, s: PolicySettings, now: number) =>
  !!view && s.allLabels && d.action === 'none' && isActive(s, now) && !post.isSelf && (!s.onlyWithImages || !!post.hasImages);
/** 引用框没有地方放标记，只在该隐藏时隐藏 */
export function hideQuote(view: VerdictView | null, s: PolicySettings, now: number): boolean {
  if (!view || !s.filterQuotes || !isActive(s, now)) return false;
  if (s.exemptFollowed && view.viewerFollows && view.by !== 'user') return false;
  return RANK[s.actions[view.classification]] > 1 || (s.accountAction === 'hide' && accountHit(view, s));
}
