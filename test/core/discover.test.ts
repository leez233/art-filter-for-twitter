import { describe, expect, it } from 'vitest';
import { discover, expectedLikes } from '@/core/discover';
import { evaluate } from '@/core/detect';
import { DAY, dossier, model, NOW, settings, times, tweet } from '../detect/helpers';

type P = Parameters<typeof dossier>[0];
const find = (p: P) => { const d = dossier(p); return { ...discover(d, evaluate(d, settings())), cls: evaluate(d, settings()).classification }; };
const art = (likes: number, n = 6) => times(n, (i) => tweet({ likes, createdAt: NOW - (i + 2) * DAY, hashtags: ['イラスト'] }));
const OLD = NOW - 5 * 365 * DAY;
const base = { bio: 'イラスト描きます', createdAt: OLD, tweets: 3000, media: 500 };

describe('发现画师', () => {
  it('粉丝少但作品反响大：潜力', () => expect(find({ user: { ...base, followers: 900 }, tweets: art(1500) })).toMatchObject({ tier: 'rising', medianLikes: 1500 }));
  it('粉丝多、反响稳定：成熟', () => expect(find({ user: { ...base, followers: 90000 }, tweets: art(4000) }).tier).toBe('established'));
  it('反响平平的不推荐', () => expect(find({ user: { ...base, followers: 900 }, tweets: art(20) }).tier).toBeNull());
  it('新来 X，但别处有主页：新来，新号和粉丝少不扣分', () => {
    const r = find({ user: { bio: '画师，主要在 B站 和 lofter 更新', createdAt: NOW - 60 * DAY, followers: 40, tweets: 12, media: 8 }, tweets: art(15, 4).map((t) => ({ ...t, text: '第一次在这里发图' })) });
    expect(r).toMatchObject({ tier: 'newcomer', chinese: true });
    expect(r.reasons.join()).toContain('来 X 2 个月');
  });
  it('老账号刚开始发图，也算新来', () => expect(find({ user: { ...base, tweets: 60, media: 10, followers: 300, links: ['https://www.pixiv.net/users/1'] }, tweets: art(30) }).tier).toBe('newcomer'));
  it('新号但没有任何经历和反响：不算', () => expect(find({ user: { bio: 'お絵描き', createdAt: NOW - 60 * DAY, followers: 5, tweets: 20, media: 9 }, tweets: art(2) }).tier).toBeNull());
  it('有 AI 迹象的一律不推荐', () => {
    expect(find({ user: { ...base, bio: 'AIイラストを投稿しています', followers: 900 }, tweets: art(3000) })).toMatchObject({ cls: 'ai', tier: null });
    expect(find({ user: { ...base, followers: 900 }, tweets: times(4, () => tweet({ likes: 3000, w: 832, h: 1216, hashtags: ['イラスト'] })) }).tier).toBeNull();
  });
  it('模型看图：低于 7 分移出，8 分以上数据平平也推荐', () => {
    const seen = (quality: number) => model({ classification: 'human', aiScore: 0, humanScore: 60, quality });
    expect(find({ user: { ...base, followers: 900 }, tweets: art(1500), model: seen(6) }).tier).toBeNull();
    expect(find({ user: { ...base, followers: 900 }, tweets: art(20), model: seen(8) })).toMatchObject({ tier: 'rising', quality: 8 });
  });
  it('没有创作迹象、图太少、刚发的图：不下判断', () => {
    expect(find({ user: { bio: '日常', createdAt: OLD, followers: 900 }, tweets: times(6, () => tweet({ likes: 5000 })) }).tier).toBeNull();
    expect(find({ user: { ...base, followers: 900 }, tweets: art(5000, 2) }).tier).toBeNull();
    expect(find({ user: { ...base, followers: 900 }, tweets: times(6, () => tweet({ likes: 5000, createdAt: NOW - 36e5, hashtags: ['イラスト'] })) }).medianLikes).toBeNull();
  });
  it('参照线随粉丝数递增', () => { const v = [100, 1000, 5000, 20000, 90000, 1e6].map(expectedLikes); expect([...v].sort((a, b) => a - b)).toEqual(v); });
});

describe('非画师与发图频率', () => {
  it('多是截图、没有创作迹象、互动很低：非画师', () => expect(find({ user: { bio: 'BTR! poster', followers: 446, tweets: 4600, media: 399 }, tweets: times(12, () => tweet({ w: 1080, h: 606, likes: 4 })) }).cls).toBe('non_artist'));
  it('只发小图的画师不受影响', () => expect(find({ user: { bio: 'イラスト', followers: 446 }, tweets: times(12, () => tweet({ w: 1080, h: 606, likes: 4 })) }).cls).not.toBe('non_artist'));
  it('几乎每天发图只是弱证据', () => {
    const d = dossier({ user: { bio: 'x' }, tweets: times(28, (i) => tweet({ createdAt: NOW - i * DAY })) }), v = evaluate(d, settings());
    expect(v.evidence.find((e) => e.code === 'activity.daily_posts')?.weight).toBe(20);
    expect(v.classification).toBe('unknown');
  });
});
