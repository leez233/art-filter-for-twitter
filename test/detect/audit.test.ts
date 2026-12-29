import { describe, expect, it } from 'vitest';
import { buildInput } from '@/ai/prompt';
import { readAiTalk } from '@/core/detect/text';
import { DEFAULT_SETTINGS } from '@/core/settings';
import { codes, DAY, dossier, link, model, NOW, run, times, tweet } from './helpers';

const kind = (b: string, n = '') => readAiTalk(b, n)?.kind ?? null;

describe('正则不会卡死', () => {
  it.each(['works', 'posts', 'と手', 'や手描き', ' art', '作品', ' and', 'で遊'])('AI art 后面重复 %s', (w) => {
    const t0 = performance.now(); kind(`AI art${w.repeat(60)}x!y`); kind(`AI絵${w.repeat(60)}x`); expect(performance.now() - t0).toBeLessThan(300);
  });
});

describe('真人的说法不能当成自述用 AI', () => {
  it.each(['AIイラスト、苦手です', 'AIイラスト、ミュートしてます', 'AIイラスト、地雷です', 'AI绘图 避雷', 'AI图，拉黑', 'AI art, muted', 'AI art: gross', 'AI art hater. Digital artist', 'AI否定派です。絵を描きます', '反AIの人です。絵を描きます'])('反对：%s', (b) => expect(kind(b)).toBe('anti'));
  it.each([['AI絵と手描きは全く別物です', ''], ['Hoshino Ai art', ''], ['Hayasaka Ai illustration', ''], ['Digital illustrator. Commissions open', 'Nai'], ['nai draws. illustrator', '']])('不是自述：%s %s', (b, n) => expect(['explicit', 'mixed']).not.toContain(kind(b, n)));
  it.each([['AI art', 'explicit'], ['Anime Ai art', 'explicit'], ['AI artworks', 'explicit'], ['AI art posts', 'explicit'], ['AI illustrations', 'explicit'], ['made with NAI', 'explicit'], ['nai diffusion', 'explicit'], ['AI絵と手描き', 'mixed'], ['AIイラストと手描きの両方', 'mixed']])('自述照样认得：%s', (b, k) => expect(kind(b)).toBe(k));
  it('AI 作者的客套话仍不算反对', () => { for (const b of ['AIイラストを投稿しています。AIが苦手な方はブロックを', 'AI art. AI haters DNI', 'AIイラスト投稿。反AIの方はご遠慮ください']) expect(kind(b)).not.toBe('anti'); });
  it('只是爱看别人的 AI 图，挂着 Pixiv 也不加分', () => expect(codes(run({ user: { bio: 'Fan of all art. I follow AI artists', links: ['https://www.pixiv.net/users/1'] } }))).not.toContain('bio.ai.weak'));
});

describe('同一批证据不重复算', () => {
  const triple = (n: number) => times(n, () => tweet({ aiDisclosed: true, hashtags: ['AIイラスト'], text: 'AIで生成しました #AIイラスト' }));
  it('100 条里 3 条如实标了 AI：不判 AI', () => { const v = run({ tweets: [...triple(3), ...times(97, () => tweet())] }); expect(v.classification).not.toBe('ai'); expect(v.aiScore).toBeLessThan(60); });
  it('多数都标了 AI：照样判 AI', () => expect(run({ tweets: [...triple(6), ...times(2, () => tweet())] }).classification).toBe('ai'));
  it('标记落在不同推文上：各算各的', () => {
    const v = run({ tweets: [...times(3, () => tweet({ aiDisclosed: true })), ...times(3, () => tweet({ hashtags: ['AIイラスト'] })), ...times(14, () => tweet())] });
    expect(v.evidence.filter((e) => e.code.startsWith('tweet.')).map((e) => e.weight)).toEqual([30, 30]);
  });
  it('你认识的画师又出现在关注者抽样里：只算一次', () => {
    const v = run({ known: { viewer: 'me', ids: ['a', 'b', 'c'], artists: ['a', 'b', 'c'], at: NOW }, fans: { ids: ['a', 'b', 'c', ...times(12, (i) => `x${i}`)], n: 15, artists: 3, points: 3, at: NOW } });
    expect(codes(v)).toContain('social.known_artists'); expect(codes(v)).not.toContain('social.fans_artists'); expect(v.classification).toBe('unknown');
  });
  it('自动可信、你也关注的人转发：按已算过减半', () => {
    const tr = [link('a', { auto: true })], base = { trustedFollowers: tr, trustedRetweeters: tr, retweetedAi: [] };
    const w = (known: string[]) => run({ social: base, ...(known.length && { known: { viewer: 'me', ids: known, artists: known, at: NOW } }) }).evidence.find((e) => e.code === 'social.trusted_retweeters')!.weight;
    expect(w(['a'])).toBe(w([]));
  });
});

describe('Pixiv 部分作品标 AI', () => {
  const pixiv = { id: '1', total: 48, checked: 48, ai: 2, nonAi: 46, early: 20, at: NOW };
  it('加上高产也只是混合，不是 AI；早期作品照样算', () => { const v = run({ pixiv, tweets: times(40, (i) => tweet({ createdAt: NOW - (i % 24) * DAY })) }); expect(v.classification).toBe('mixed'); expect(codes(v)).toContain('pixiv.early'); });
});

describe('尺寸要别的直接证据才能定论', () => {
  const S = [[1448, 1086], [1122, 1402], [948, 1659], [1672, 941], [1254, 1254]] as const;
  const posts = (n: number, filler = 0) => [...times(n, (i) => tweet({ w: S[i % 5]![0], h: S[i % 5]![1], createdAt: NOW - (i % 25) * DAY })), ...times(filler, (i) => tweet({ w: 1024, h: 1024, createdAt: NOW - (i % 25) * DAY }))];
  it('固定面积只有几张，加上高产：仍是疑似', () => { const v = run({ tweets: posts(8, 42) }); expect(v.aiScore).toBeGreaterThanOrEqual(80); expect(v.classification).toBe('suspected_ai'); });
  it('固定面积 10 张以上，加上高产：判 AI', () => expect(run({ tweets: posts(50) }).classification).toBe('ai'));
  const plain = (n: number) => run({ tweets: times(n, (i) => tweet({ w: 832, h: 1216, createdAt: NOW - (i % 25) * DAY })) }).classification;
  it('普通出图比例不到 20 张，再高产：仍是疑似', () => expect(plain(18)).toBe('suspected_ai'));
  it('普通出图比例 20 张以上、分在很多条里：判 AI', () => expect(plain(50)).toBe('ai'));
  it('导出成 2048 的横幅不算', () => expect(codes(run({ tweets: [[2048, 1024], [2048, 768], [2048, 512], [2048, 1024], [2048, 768]].map(([w, h]) => tweet({ w, h })) }))).not.toContain('dimensions.generator'));
});

describe('告诉模型昵称是否提到 AI', () => {
  const says = (name: string) => buildInput(dossier({ user: { name, bio: '絵' } }), DEFAULT_SETTINGS.ai.send).profile!.name_mentions_ai;
  it.each(['山田@AI学習禁止', 'Hanako | No AI', 'Ai', 'Niji', 'Lora'])('不算：%s', (n) => expect(says(n)).toBe(false));
  it.each(['AI絵師たろう', 'AIart_taro AI', 'NovelAI 太郎'])('算：%s', (n) => expect(says(n)).toBe(true));
});

describe('模型单独不能洗白', () => {
  const says = (p: object) => model({ classification: 'human', aiScore: 0, humanScore: 100, usedVision: false, ...p });
  it('没看图的模型、又没有别的手绘证据：不判手绘；看过图的可以', () => { const tweets = times(6, () => tweet()); expect(run({ tweets, model: says({}) }).classification).toBe('unknown'); expect(run({ tweets, model: says({ usedVision: true }) }).classification).toBe('human'); });
  it('规则已判疑似，没看图的模型抹不掉；看过图的可以打成未知', () => {
    const tweets = times(6, () => tweet({ w: 832, h: 1216 }));
    expect(run({ tweets, model: says({}) }).classification).toBe('suspected_ai'); expect(run({ tweets, model: says({ usedVision: true }) }).classification).toBe('unknown');
  });
  it('本来就有手绘证据：模型可以帮着定论', () => expect(run({ user: { bio: '絵を描く人。AI学習禁止' }, tweets: times(6, () => tweet()), model: says({}) }).classification).toBe('human'));
});

it('关注者抽样去重按人扣：没算作画师的人不会被多扣', () => {
  const ids = ['a', 'b', 'c', 'd', ...times(16, (i) => `x${i}`)];
  // a 是你认识的，但在抽样里没算作画师；b、c、d 才是
  const v = run({ known: { viewer: 'me', ids: ['a'], artists: ['a'], at: NOW }, fans: { ids, n: 20, artists: 3, points: 3, at: NOW, who: { b: 1, c: 1, d: 1 } } });
  expect(codes(v)).toContain('social.fans_artists');
});
