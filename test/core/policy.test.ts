import { describe, expect, it } from 'vitest';
import type { VerdictView } from '@/app/api';
import { decide, hideQuote, showsLabel, type PostContext } from '@/core/policy';
import { DEFAULT_SETTINGS, type Settings } from '@/core/settings';

const view = (o: Partial<VerdictView> = {}): VerdictView => ({ userId: '1', handle: 'a', classification: 'ai', by: 'rules', aiScore: 100, humanScore: 0, reasons: [], brief: '', coverage: 0, prolific: false, pending: false, tier: null, viewerFollows: false, ...o });
const post = (o: Partial<PostContext> = {}): PostContext => ({ isRetweet: false, isReply: false, hasImages: true, disclosed: false, visiting: false, isSelf: false, revealed: false, ...o });
const set = (o: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, actions: { ...DEFAULT_SETTINGS.actions, ai: 'hide' }, ...o });
const act = (v: VerdictView | null, p = post(), s = set()) => decide(v, p, s, 1000).action;

describe('处理策略', () => {
  it('默认设置只标记，从不隐藏', () => {
    for (const c of ['ai', 'suspected_ai', 'mixed', 'human', 'unknown', 'non_artist', 'reposter'] as const) expect(['none', 'badge']).toContain(act(view({ classification: c }), post(), DEFAULT_SETTINGS));
    expect(DEFAULT_SETTINGS.ai.mode).toBe('off');
  });
  it('没有结论就不动', () => expect(act(null)).toBe('none'));
  it('总开关和暂停', () => { expect(act(view(), post(), set({ enabled: false }))).toBe('none'); expect(act(view(), post(), set({ pausedUntil: 2000 }))).toBe('none'); expect(act(view(), post(), set({ pausedUntil: 999 }))).toBe('hide'); });
  it('点开过、正在看主页或详情时只标记', () => { expect(act(view(), post({ revealed: true }))).toBe('badge'); expect(act(view(), post({ visiting: true }))).toBe('badge'); });
  it('自己的推文不处理', () => expect(act(view(), post({ isSelf: true }))).toBe('none'));
  it('没图或不确定有没有图时不判断，也不放标记；关掉设置后照常', () => {
    expect(act(view(), post({ hasImages: false }))).toBe('none'); expect(act(view(), post({ hasImages: null }))).toBe('none');
    expect(act(view(), post({ hasImages: false, disclosed: true }))).toBe('none'); expect(act(view({ by: 'user' }), post({ hasImages: false }))).toBe('none');
    expect(act(view(), post({ hasImages: false }), set({ onlyWithImages: false }))).toBe('hide');
  });
  it('豁免已关注，但手动指定的仍然生效', () => {
    const s = set({ exemptFollowed: true });
    expect(act(view({ viewerFollows: true }), post(), s)).toBe('badge');
    expect(act(view({ viewerFollows: true, by: 'user' }), post(), s)).toBe('hide');
  });
  it('转推和评论开关', () => { expect(act(view(), post({ isRetweet: true }), set({ filterRetweets: false }))).toBe('badge'); expect(act(view(), post({ isReply: true }))).toBe('badge'); expect(act(view(), post({ isReply: true }), set({ filterReplies: true }))).toBe('hide'); });
  it('单条 AI 标记与作者结论分开', () => {
    const s = set({ disclosedTweetAction: 'fold' });
    expect(decide(view({ classification: 'unknown' }), post({ disclosed: true }), s, 0)).toEqual({ action: 'fold', reason: 'disclosed' });
    expect(act(view({ classification: 'human', by: 'user' }), post({ disclosed: true }), s)).toBe('none');
  });
  it('没有风险也给结论：只限带图、不是自己；可以关掉；已有风险标记时不重复', () => {
    const shows = (v: VerdictView | null, p = post(), s = set()) => showsLabel(v, p, decide(v, p, s, 0), s, 0);
    expect(shows(view({ classification: 'human' }))).toBe(true); expect(shows(view({ classification: 'unknown' }))).toBe(true);
    expect(shows(view({ classification: 'unknown' }), post({ hasImages: false }))).toBe(false); expect(shows(view({ classification: 'human' }), post({ isSelf: true }))).toBe(false);
    expect(shows(view({ classification: 'human' }), post(), set({ allLabels: false }))).toBe(false); expect(shows(view({ classification: 'human' }), post(), set({ enabled: false }))).toBe(false);
    expect(shows(view())).toBe(false); expect(shows(null)).toBe(false);
  });
  it('账号处理：到阈值才管，管全部推文；默认不处理', () => {
    const s = (o: Partial<Settings> = {}) => ({ ...DEFAULT_SETTINGS, accountAction: 'hide' as const, accountThreshold: 70, ...o });
    const at = (v: Partial<VerdictView>, o: Partial<Settings> = {}, p: Partial<PostContext> = {}) => decide(view(v), post(p), s(o), 0);
    expect(at({ aiScore: 70 })).toEqual({ action: 'hide', reason: 'account' }); expect(at({ aiScore: 69 }).action).toBe('badge');
    expect(at({ aiScore: 90 }, {}, { hasImages: false }).action).toBe('hide'); expect(at({ aiScore: 90 }, { accountAction: 'block' })).toEqual({ action: 'fold', reason: 'account' });
    expect(at({ aiScore: 90 }, { accountAction: 'none' }).reason).toBe('author');
    // 不误伤：分数高但结论不是 AI、你指定为真人、已关注且豁免、正在看此人
    expect(at({ aiScore: 90, classification: 'unknown' }).action).not.toBe('hide'); expect(at({ aiScore: 90, classification: 'human', by: 'user' }).action).not.toBe('hide');
    expect(at({ aiScore: 90, viewerFollows: true }, { exemptFollowed: true }).action).toBe('badge'); expect(at({ aiScore: 90 }, {}, { visiting: true }).action).toBe('badge');
    expect(at({ aiScore: 0, by: 'user' }).action).toBe('hide');
  });
  it('引用框', () => { expect(hideQuote(view(), set(), 0)).toBe(true); expect(hideQuote(view(), set({ filterQuotes: false }), 0)).toBe(false); expect(hideQuote(view(), DEFAULT_SETTINGS, 0)).toBe(false); });
});
