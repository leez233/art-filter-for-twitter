import { describe, expect, it } from 'vitest';
import { codes, DAY, model, NOW, run, times, tweet } from './helpers';

const px = (checked: number, ai: number) => ({ id: '1', total: checked, checked, ai, nonAi: 0, early: 0, at: NOW });
const sized = (n = 5) => times(n, () => tweet({ w: 832, h: 1216 }));

describe('同一份证据不重复算', () => {
  const agree = { classification: 'suspected_ai' as const, aiScore: 90, humanScore: 5 };
  it('只有尺寸，文字模型也是看着尺寸说的：最多疑似', () => expect(run({ tweets: sized(), model: model({ ...agree, usedVision: false }) }).classification).toBe('suspected_ai'));
  it('模型看过图：算另一份证据', () => expect(run({ tweets: sized(), model: model({ ...agree, usedVision: true }) }).classification).toBe('ai'));
  it('另有简介线索：不受影响', () => expect(run({ user: { bio: 'アニメ AI', links: ['https://pixai.art'] }, tweets: sized(), model: model({ ...agree, usedVision: false }) }).classification).toBe('ai'));
  it('一条推文同时有标记、标签和说明：仍只是一条', () => {
    const t = tweet({ aiDisclosed: true, hashtags: ['AIイラスト'], text: 'AIで生成しました #AIイラスト' });
    const v = run({ tweets: [t, ...times(9, () => tweet())] });
    expect(codes(v)).toEqual(expect.arrayContaining(['tweet.disclosed', 'tweet.ai_hashtag', 'tweet.ai_text'])); expect(v.aiScore).toBeLessThan(45); expect(v.classification).toBe('unknown');
  });
  it('同一张图反复发，只算一张', () => {
    const media = tweet({ w: 832, h: 1216 }).media;
    expect(codes(run({ tweets: times(5, () => tweet({ media })) }))).not.toContain('dimensions.generator');
  });
});

describe('Pixiv 样本太少不定论', () => {
  it.each([[1, 1, 'suspected_ai'], [2, 1, 'suspected_ai'], [2, 2, 'suspected_ai'], [3, 3, 'ai'], [20, 10, 'ai']] as const)('抽查 %i 件、%i 件标为 AI：%s', (checked, ai, c) => expect(run({ pixiv: px(checked, ai) }).classification).toBe(c));
});

describe('固定面积要在同一档里', () => {
  it('2 的幂的普通画布拼起来不算强证据', () => {
    const v = run({ tweets: [[1024, 1536], [1536, 1024], [1024, 2048], [2048, 1024], [512, 2048]].map(([w, h]) => tweet({ w, h })) });
    expect(v.evidence.find((e) => e.code === 'dimensions.generator')?.weight ?? 0).toBeLessThan(70);
  });
});

it('很久没更新的人，频率说明写明截至哪天', () => {
  const v = run({ tweets: times(60, (i) => tweet({ createdAt: NOW - (460 + (i % 28)) * DAY })) });
  const d = v.evidence.filter((e) => e.code.startsWith('activity.')).map((e) => e.detail).join(' ');
  expect(d).toContain('截至'); expect(d).not.toContain('最近 30 天');
});
