import { describe, expect, it } from 'vitest';
import { BUILTIN_RULES, ENGINE_VERSION, evaluate, platformsOf } from '@/core/detect';
import { deliveredOn } from '@/core/detect/platforms';
import type { Classification } from '@/core/types';
import { codes, DAY, dossier, HUMAN_BIOS, link, model, NOW, rule, run, settings, snap, times, tweet, user } from './helpers';

const find = (v: ReturnType<typeof run>, code: string) => v.evidence.find((e) => e.code === code);
const tagged = () => tweet({ hashtags: ['AIイラスト'] });
const disclosed = () => tweet({ aiDisclosed: true, aiSource: 'UserDeclared' });
const OLD = Date.UTC(2020, 1, 1);

describe('基本约定', () => {
  it('什么都不知道就是 unknown', () => {
    const v = run();
    expect(v).toMatchObject({ classification: 'unknown', aiScore: 0, humanScore: 0, coverage: 0, by: 'rules', at: NOW, engineVersion: ENGINE_VERSION, evidence: [] });
  });
  it('同样输入得到同样结果，且不改动输入', () => {
    const d = dossier({ user: { bio: 'AI art' }, tweets: times(5, tagged) });
    const before = JSON.stringify(d);
    expect(evaluate(d, settings())).toEqual(evaluate(d, settings()));
    expect(JSON.stringify(d)).toBe(before);
  });
  it('规则清单代码唯一、有中文说明', () => {
    expect(new Set(BUILTIN_RULES.map((r) => r.code)).size).toBe(BUILTIN_RULES.length);
    for (const r of BUILTIN_RULES) { expect(r.name).toMatch(/[\u4e00-\u9fff]/); expect(r.description).toMatch(/[\u4e00-\u9fff]/); if (r.side === 'context') expect(r.defaultWeight).toBe(0); }
  });
  it('coverage 随资料增加，不超过 1', () => {
    const v = run({ user: { bio: 'x', createdAt: OLD, tweets: 500, media: 200 }, tweets: times(30, () => tweet()), snapshots: times(31, (i) => snap(30 - i, 100 + i)), social: { trustedFollowers: [link('a')], trustedRetweeters: [], retweetedAi: [] } });
    expect(v.coverage).toBeGreaterThan(0.9); expect(v.coverage).toBeLessThanOrEqual(1);
  });
});

describe('简介', () => {
  it('明确自述单条定论', () => {
    const v = run({ user: { bio: 'AIイラストを投稿しています' } });
    expect(v).toMatchObject({ classification: 'ai', aiScore: 100, by: 'rules' });
    expect(v.evidence[0]).toMatchObject({ code: 'bio.ai.explicit', strength: 'decisive' });
    expect(v.evidence[0]!.detail).toContain('AIイラスト');
  });
  it('AI 加手绘判混合', () => expect(run({ user: { bio: 'AI＋加筆で描いてます' } }).classification).toBe('mixed'));
  it('含糊提到 AI 不会单独判疑似', () => expect(run({ user: { bio: 'イラスト描く人。AIも少し触ってます' } }).classification).toBe('unknown'));
  it.each(HUMAN_BIOS)('反 AI 简介绝不判 AI：%s', (bio) => {
    const v = run({ user: { bio } });
    expect(v.aiScore).toBe(0); expect(v.humanScore).toBeGreaterThan(0);
  });
  it('自述仍优先于真人累加证据，但真人分数照常显示', () => {
    const v = run({ user: { bio: 'All images are AI-generated' }, tweets: times(5, () => tweet({ createdAt: OLD })) });
    expect(v.classification).toBe('ai'); expect(v.humanScore).toBeGreaterThanOrEqual(55);
  });
});

describe('推文标记', () => {
  it('单条披露不判 AI，也不判疑似', () => {
    expect(run({ tweets: [disclosed()] }).classification).toBe('unknown');
    expect(run({ tweets: [tweet({ aiDisclosed: true, hashtags: ['AIart'], text: 'made with NovelAI' })] }).classification).not.toBe('ai');
  });
  it('单条披露即使把权重和门槛都调到极端也不判 AI', () => {
    const v = run({ tweets: [tweet({ aiDisclosed: true, hashtags: ['AIart'] })] }, { ruleWeights: { 'tweet.disclosed': 3, 'tweet.ai_hashtag': 3 }, thresholds: { suspected: 10, ai: 10, human: 45 } });
    expect(v.classification).toBe('suspected_ai');
  });
  it('反复披露且占比高判 AI', () => {
    const v = run({ tweets: [...times(6, disclosed), ...times(2, () => tweet())] });
    expect(v.classification).toBe('ai');
    expect(find(v, 'tweet.disclosed')!.detail).toMatch(/8 条原创媒体推文中有 6 条（75%）/);
    expect(find(v, 'tweet.disclosed')!.tweetIds).toHaveLength(6);
  });
  it('占比很低时只是线索', () => expect(run({ tweets: [...times(3, disclosed), ...times(60, () => tweet())] }).classification).toBe('unknown'));
  it('转推的 AI 图与本人无关', () => {
    const v = run({ tweets: times(10, () => tweet({ isRetweet: true, aiDisclosed: true, hashtags: ['AIイラスト'], text: 'AI生成です', w: 832, h: 1216 })) });
    expect(v.aiScore).toBe(0);
  });
  it('混进来的别人推文不算', () => expect(run({ tweets: times(10, () => tweet({ authorId: 'other', aiDisclosed: true })) }).aiScore).toBe(0));
  it('不带媒体的推文谈 AI 不算', () => expect(run({ tweets: times(10, () => tweet({ media: [], text: 'AIイラストを生成しました', hashtags: ['AIart'], aiDisclosed: true })) }).aiScore).toBe(0));
  it('aiDisclosed 为 null 或 false 都不产生证据', () => expect(codes(run({ tweets: [tweet(), tweet({ aiDisclosed: false })] }))).toEqual([]));
  it('反 AI 推文是真人证据', () => {
    const v = run({ tweets: times(3, () => tweet({ text: '新作です AI学習禁止', hashtags: ['NoAI'] })) });
    expect(v.aiScore).toBe(0); expect(find(v, 'tweet.anti_ai')).toBeTruthy();
  });
});

describe('作画过程、历史与约稿', () => {
  it('过程图重复出现分数更高', () => {
    const w = (n: number) => run({ tweets: times(n, () => tweet({ text: '線画' })) }).humanScore;
    expect(w(1)).toBeLessThan(w(2)); expect(w(2)).toBeLessThan(w(3)); expect(w(3)).toBeLessThan(w(5));
    expect(run({ tweets: times(5, () => tweet({ text: 'ラフ' })) }).classification).toBe('human');
  });
  it('ラフィ 不算过程', () => expect(run({ tweets: times(5, () => tweet({ text: 'ラフィ描いた' })) }).humanScore).toBe(0));
  it('标了 AI 的推文说草稿不算真人证据', () => expect(find(run({ tweets: times(5, () => tweet({ text: 'ラフ', hashtags: ['AIart'] })) }), 'process.wip')).toBeUndefined());
  it('纯文字提到过程很弱', () => expect(run({ tweets: times(5, () => tweet({ text: 'WIP', media: [] })) }).humanScore).toBe(5));
  it('2022-08-22 前的原创图', () => {
    expect(run({ tweets: times(5, () => tweet({ createdAt: OLD })) }).classification).toBe('human');
    expect(run({ tweets: [tweet({ createdAt: OLD, isRetweet: true })] }).humanScore).toBe(0);
    expect(run({ tweets: [tweet({ createdAt: null })] }).humanScore).toBe(0);
  });
  it('只有老账号不足以判真人', () => expect(run({ user: { createdAt: OLD } }).classification).toBe('unknown'));
  it('约稿链接弱于交稿记录', () => {
    const a = run({ user: { links: ['https://skeb.jp/@sample'] } }), b = run({ tweets: times(3, () => tweet({ text: 'Skebの納品物です。ご依頼ありがとうございました' })) });
    expect(a.classification).toBe('unknown'); expect(a.humanScore).toBeLessThan(b.humanScore); expect(b.classification).toBe('human');
  });
  it('委托人晒图不算交稿', () => {
    for (const t of ['Skebで描いていただきました', 'Skebで依頼した絵が届いた', 'Skebでリクエストした絵が納品されました', 'commissioned from someone on VGen']) expect(deliveredOn(t), t).toBeNull();
    for (const t of ['Skebの納品物です', 'Skebのご依頼品', 'VGen commission for a client']) expect(deliveredOn(t), t).toBeTruthy();
  });
  it('赞助站不计分，AI 站计 AI 分但不单独判疑似', () => {
    expect(run({ user: { links: ['https://a.fantia.jp', 'https://www.patreon.com/a', 'https://a.booth.pm'] } })).toMatchObject({ aiScore: 0, humanScore: 0, classification: 'unknown' });
    expect(run({ user: { links: ['https://pixai.art/@a'] } })).toMatchObject({ aiScore: 35, classification: 'unknown' });
  });
});

describe('platformsOf', () => {
  it('识别并给出显示名', () => expect(platformsOf(user({ website: 'https://skeb.jp/@a', links: ['https://www.pixiv.net/users/1/request', 'https://ko-fi.com/a', 'https://go.pix.ai/a'], bio: 'Patreon あります' })))
    .toEqual(['Skeb', 'Pixiv 约稿', 'PixAI', 'Patreon', 'Ko-fi', 'Pixiv']));
  it('仿冒域名和空资料', () => { expect(platformsOf(user({ links: ['https://notskeb.jp', 'https://skeb.jp.evil.com'] }))).toEqual([]); expect(platformsOf(user())).toEqual([]); });
});

describe('图片尺寸', () => {
  const gen = (n: number) => times(n, () => tweet({ w: 832, h: 1216 }));
  it('多张典型尺寸判疑似，单靠尺寸不判 AI', () => {
    expect(run({ tweets: gen(8) }).classification).toBe('suspected_ai');
    expect(run({ tweets: gen(8), user: { media: 9000, createdAt: NOW - 300 * DAY } }).classification).toBe('suspected_ai');
  });
  it('数量少或占比低不算', () => { expect(run({ tweets: gen(2) }).aiScore).toBe(0); expect(run({ tweets: [...gen(3), ...times(9, () => tweet())] }).aiScore).toBe(0); });
  it('同一条推文多图不够', () => expect(run({ tweets: [tweet({ w: 832, h: 1216, images: 4 })] }).aiScore).toBe(0));
  it('放大尺寸和横图也认得，正方形不算', () => {
    expect(run({ tweets: times(8, () => tweet({ w: 2432, h: 1664 })) }).aiScore).toBe(45);
    expect(run({ tweets: times(8, () => tweet({ w: 2048, h: 2048 })) }).aiScore).toBe(0);
  });
  it('尺寸未知不参与统计', () => expect(run({ tweets: times(8, () => tweet({ media: [{ key: 'k', type: 'photo', url: '', width: null, height: null, alt: null }] })) }).aiScore).toBe(0));
  it('与简介提到 AI 合起来可判 AI', () => expect(run({ user: { bio: 'イラスト描く人。AIも少し触ってます' }, tweets: gen(8) }).classification).toBe('ai'));
});

describe('产量', () => {
  const busy = times(91, (i) => snap(90 - i, 1000 + i * 20));
  it('高产、持续、突增全占也不判疑似', () => {
    const v = run({ user: { media: 90000, tweets: 90000, createdAt: NOW - 400 * DAY }, snapshots: busy }, { ruleWeights: { 'activity.high_output': 3, 'activity.sustained': 3 } });
    expect(v.aiScore).toBeGreaterThan(45); expect(v.classification).toBe('unknown');
    expect(codes(v)).toEqual(expect.arrayContaining(['activity.high_output', 'activity.sustained', 'activity.media_share']));
  });
  it('突增', () => expect(codes(run({ snapshots: times(91, (i) => snap(90 - i, i < 84 ? 100 : 100 + (i - 83) * 5)) }))).toContain('activity.sudden_change'));
  it('采样短时不外推', () => expect(run({ snapshots: [snap(0.1, 0), snap(0, 50)] }).aiScore).toBe(0));
});

describe('社交', () => {
  const soc = (f: ReturnType<typeof link>[] = [], r: ReturnType<typeof link>[] = [], ai: ReturnType<typeof link>[] = []) => run({ social: { trustedFollowers: f, trustedRetweeters: r, retweetedAi: ai } });
  it('越挑剔、越多、越新，分越高', () => {
    expect(soc([link('a', { followingCount: 100 })]).humanScore).toBeGreaterThan(soc([link('a', { followingCount: 5000 })]).humanScore);
    expect(soc([link('a'), link('b')]).humanScore).toBeGreaterThan(soc([link('a')]).humanScore);
    expect(soc([link('a')]).humanScore).toBeGreaterThan(soc([link('a', { at: NOW - 1000 * DAY })]).humanScore);
    expect(soc([], [link('a', { count: 8 })]).humanScore).toBeGreaterThan(soc([], [link('a')]).humanScore);
  });
  it('一个来源不足以判真人，多个独立来源可以', () => {
    expect(soc([link('a')], [link('a')]).classification).toBe('unknown');
    expect(soc(times(4, (i) => link('f' + i)), times(3, (i) => link('r' + i))).classification).toBe('human');
  });
  it('同一人既关注又转发打折', () => expect(soc([link('a')], [link('a')]).humanScore).toBeLessThan(soc([link('a')], [link('b')]).humanScore));
  it('没有可信关注不产生证据；转发 AI 作者只作说明', () => {
    expect(soc().evidence).toEqual([]);
    const v = soc([], [], [link('x', { count: 50 })]);
    expect(v).toMatchObject({ aiScore: 0, humanScore: 0 }); expect(codes(v)).toEqual(['social.retweeted_ai']);
  });
});

describe('冲突、转发号、非画师', () => {
  it('两边分数互不抵扣', () => {
    const ai = times(6, tagged), human = times(5, () => tweet({ createdAt: OLD }));
    const v = run({ tweets: [...ai, ...human] });
    expect(v.aiScore).toBeGreaterThanOrEqual(65); expect(v.humanScore).toBeGreaterThanOrEqual(55); expect(v.classification).toBe('mixed');
  });
  it('间接 AI 线索与真人证据冲突时不下结论', () => {
    const v = run({ tweets: [...times(8, () => tweet({ w: 832, h: 1216, text: 'ラフ' }))] });
    expect(v).toMatchObject({ classification: 'unknown', aiScore: 45, humanScore: 50 });
  });
  const rts = (n: number) => times(n, () => tweet({ isRetweet: true }));
  it('绝大多数是转推', () => expect(run({ tweets: [...rts(30), tweet({ media: [] })] }).classification).toBe('reposter'));
  it('转推太少时不下结论', () => expect(run({ tweets: rts(5) }).classification).toBe('unknown'));
  it('发推多但几乎不发图', () => {
    expect(run({ user: { tweets: 5000, media: 20 } }).classification).toBe('non_artist');
    expect(run({ user: { tweets: 5000, media: null } }).classification).toBe('unknown');
    expect(run({ user: { tweets: 20, media: 0 } }).classification).toBe('unknown');
  });
  it('转发号不因线索被叫作 AI 画师，除非自述', () => {
    const p = { tweets: rts(30), user: { bio: 'アニメ AI', links: ['https://pixai.art'] } };
    expect(run(p).classification).toBe('reposter');
    expect(run({ ...p, user: { bio: 'AIイラストを投稿しています' } }).classification).toBe('ai');
  });
  it('转推多但有真人证据的画师仍是真人', () => expect(run({ tweets: rts(30), social: { trustedFollowers: times(5, (i) => link('f' + i)), trustedRetweeters: times(3, (i) => link('r' + i)), retweetedAi: [] } }).classification).toBe('human'));
});

describe('模型与手动指定', () => {
  it('只有模型时最多疑似', () => {
    for (const s of [{}, { ruleWeights: { 'model.ai': 3 }, thresholds: { suspected: 10, ai: 10, human: 10 } }]) expect(run({ model: model({ aiScore: 100, humanScore: 0 }) }, s)).toMatchObject({ classification: 'suspected_ai', by: 'model' });
    expect(run({ model: model({ classification: 'mixed', aiScore: 100, humanScore: 100 }) }).classification).toBe('suspected_ai');
  });
  it('产量不算独立证据', () => expect(run({ model: model({ aiScore: 100 }), user: { media: 90000, createdAt: NOW - 400 * DAY } }, { ruleWeights: { 'activity.high_output': 3 } }).classification).toBe('suspected_ai'));
  it('有独立证据支持时可判 AI', () => expect(run({ model: model({ aiScore: 100 }), tweets: times(8, () => tweet({ w: 832, h: 1216 })) })).toMatchObject({ classification: 'ai', by: 'model' }));
  it('模型不能推翻自述', () => expect(run({ user: { bio: 'AI art' }, model: model({ classification: 'human', humanScore: 100 }) })).toMatchObject({ classification: 'ai', by: 'rules' }));
  it('模型可补充非画师；异常分数不出错', () => {
    expect(run({ tweets: times(6, () => tweet()), model: model({ classification: 'non_artist' }) })).toMatchObject({ classification: 'non_artist', by: 'model' });
    expect(run({ model: model({ aiScore: NaN }) }).aiScore).toBe(0); expect(run({ model: model({ aiScore: 900 }) }).aiScore).toBe(50);
  });
  it.each(['human', 'ai', 'mixed', 'unknown', 'non_artist'] as Classification[])('手动指定 %s 压过一切，分数不变', (classification) => {
    const base = { user: { bio: 'AI art' }, model: model() };
    const v = run({ ...base, override: { scope: 'global', userId: 'u1', handle: 'sample', classification, note: '看过原图', at: NOW } }, { ruleWeights: { 'user.override': 0 } });
    expect(v).toMatchObject({ classification, by: 'user', aiScore: run(base).aiScore });
    expect(v.evidence[0]!.code).toBe('user.override'); expect(v.evidence[0]!.detail).toContain('看过原图');
  });
});

describe('设置', () => {
  it('倍率 0 停用规则', () => { const v = run({ user: { bio: 'AI art' } }, { ruleWeights: { 'bio.ai.explicit': 0 } }); expect(v.evidence).toEqual([]); expect(v.classification).toBe('unknown'); });
  it('调低定论规则后改为累加', () => expect(run({ user: { bio: 'AI art' } }, { ruleWeights: { 'bio.ai.explicit': 0.5 } })).toMatchObject({ classification: 'suspected_ai', aiScore: 50 }));
  it('门槛生效', () => {
    const p = { tweets: times(8, () => tweet({ w: 832, h: 1216 })) };
    expect(run(p, { thresholds: { suspected: 60, ai: 80, human: 45 } }).classification).toBe('unknown');
  });
  it('自定义规则参与计分', () => {
    const r = rule({ pattern: 'nano banana', weight: 90 });
    const v = run({ user: { bio: 'Nano Banana daily' } }, { customRules: [r] });
    expect(v).toMatchObject({ classification: 'ai', aiScore: 90 }); expect(v.evidence[0]!.detail).toContain('测试规则');
    expect(run({ user: { bio: 'nano banana' } }, { customRules: [{ ...r, enabled: false }] }).aiScore).toBe(0);
    expect(run({ user: { bio: 'nano banana' } }, { customRules: [r], ruleWeights: { 'custom.r1': 0 } }).aiScore).toBe(0);
  });
  it('自定义规则的四种目标', () => {
    const p = { user: { links: ['https://foo.example/x'] }, tweets: [tweet({ text: 'hello foo', hashtags: ['footag'] }), tweet({ isRetweet: true, text: 'barbar' })] };
    expect(run(p, { customRules: [rule({ target: 'link', pattern: 'foo.example', side: 'human' })] }).humanScore).toBe(50);
    expect(run(p, { customRules: [rule({ target: 'hashtag', pattern: '#footag' })] }).aiScore).toBe(50);
    expect(run(p, { customRules: [rule({ target: 'tweet', pattern: 'hello' })] }).evidence[0]!.tweetIds).toHaveLength(1);
    expect(run(p, { customRules: [rule({ target: 'tweet', pattern: 'barbar' })] }).aiScore).toBe(0);
  });
  it('坏掉的自定义规则被跳过', () => expect(run({ user: { bio: 'aaaa' } }, { customRules: [rule({ pattern: '(a+)+$', isRegex: true })] }).evidence).toEqual([]));
  it('mixed 规则两边都加分', () => expect(run({ user: { bio: 'zzz' } }, { customRules: [rule({ pattern: 'zzz', isRegex: true, side: 'mixed', weight: 100 })] })).toMatchObject({ aiScore: 100, humanScore: 50, classification: 'mixed' }));
});

it('100 条推文的耗时', () => {
  const texts = ['新作です！見てください', 'ラフから清書まで', 'おはようございます、今日もいい天気', 'commission done, thank you', 'AIイラストです'];
  const d = dossier({ user: { bio: 'イラスト描きます。無断転載・AI学習禁止', links: ['https://skeb.jp/@a'], createdAt: OLD, media: 500, tweets: 2000 }, tweets: times(100, (i) => tweet({ text: texts[i % 5]!, hashtags: ['fanart'] })), snapshots: times(90, (i) => snap(i, 500 - i)) });
  const s = settings();
  for (let i = 0; i < 200; i++) evaluate(d, s);
  const t = performance.now();
  for (let i = 0; i < 200; i++) evaluate(d, s);
  const ms = (performance.now() - t) / 200;
  console.log(`每次 ${ms.toFixed(2)} ms`);
  expect(ms).toBeLessThan(5); // 宽松上限，避免慢机器误报；实际约 1 ms 以内
});

describe('主页群组', () => {
  const at = (communities: string[]) => run({ user: { bio: 'アニメ好き', communities } });
  it('AI 绘画群组只是辅助证据', () => { const v = at(['AIイラスト広場 AIイラストを投稿して交流する場所です']); expect(find(v, 'bio.ai.community')?.weight).toBe(25); expect(v.classification).toBe('unknown'); });
  it.each(['手描きイラスト部 AIイラスト禁止', 'ブルアカ同好会', 'AIエンジニアの会 機械学習の情報交換'])('不算：%s', (c) => expect(codes(at([c]))).not.toContain('bio.ai.community'));
});

describe('产量按天数算', () => {
  const on = (day: number, p: Parameters<typeof tweet>[0] = {}) => tweet({ createdAt: NOW - day * DAY - 1000, ...p });
  const daily = (v: ReturnType<typeof run>) => find(v, 'activity.daily_posts');
  it('30 天窗口最多算 30 天', () => expect(daily(run({ tweets: times(45, (i) => on(i)) }))?.detail).toContain('有 30 天'));
  it('刚打开主页时，按最近 10 天先算', () => expect(daily(run({ tweets: times(9, (i) => on(i)) }))?.weight).toBe(8));
  it('一天里连发差分、线稿、库存只算一天', () => expect(daily(run({ tweets: times(60, () => on(1, { images: 4 })) }))).toBeUndefined());
  it('过程图和旧作不算', () => {
    expect(daily(run({ tweets: times(28, (i) => on(i, { text: 'ラフ' })) }))).toBeUndefined();
    expect(daily(run({ tweets: times(28, (i) => on(i, { text: '過去絵' })) }))).toBeUndefined();
  });
  it('新人把库存全搬来：不算高产', () => {
    expect(codes(run({ user: { createdAt: NOW - 10 * DAY, media: 130, tweets: 140 } }))).not.toContain('activity.high_output');
    const s = [snap(29, 5), snap(20, 8), snap(19, 208), snap(10, 212), snap(0, 216)];
    expect(codes(run({ snapshots: s }))).not.toContain('activity.high_output');
  });
  it('天天大量发的仍算高产', () => expect(find(run({ snapshots: times(30, (i) => snap(29 - i, 100 + i * 8)) }), 'activity.high_output')?.weight).toBe(40));
});

describe('分享别人作品的账号', () => {
  const crops = (w = 1079) => times(12, (i) => tweet({ w, h: 600 + i * 40, createdAt: NOW - i * DAY - 1000, likes: 900 }));
  it('自称分享，图又是截屏裁的：搬运', () => expect(run({ user: { bio: '分享喜爱的二次元作品与视觉艺术' }, tweets: crops() }).classification).toBe('reposter'));
  it.each([['只有自述', '分享喜爱的二次元作品', 1500], ['只有截屏', '你好', 1079], ['分享自己画的', '分享我喜欢画的图', 1079], ['禁止搬运', '画师，禁止搬运', 1079]])('不算：%s', (_n, bio, w) =>
    expect(run({ user: { bio }, tweets: crops(w) }).classification).not.toBe('reposter'));
});

describe('模型没下结论但有倾向', () => {
  const at = (aiScore: number, humanScore: number) => run({ model: model({ classification: 'unknown', aiScore, humanScore, evidence: ['文案模板化'] }) });
  it('偏 AI：给弱证据，写明原因，单独不判疑似', () => { const v = at(45, 10); expect(find(v, 'model.lean_ai')).toMatchObject({ weight: 11, strength: 'weak', detail: expect.stringContaining('文案模板化') }); expect(v.classification).toBe('unknown'); expect(v.aiScore).toBe(11); });
  it('偏手绘；差不多时不计分', () => { expect(find(at(5, 50), 'model.lean_human')?.weight).toBe(13); expect(at(35, 30)).toMatchObject({ aiScore: 0, humanScore: 0 }); });
});

describe('疑似高产', () => {
  const on = (day: number, p: Parameters<typeof tweet>[0] = {}) => tweet({ createdAt: NOW - day * DAY - 1000, likes: 300, ...p });
  const batch = (p: Parameters<typeof tweet>[0] = {}) => [0, 1, 2, 3, 6, 7, 8].flatMap((d) => [on(d, p), on(d, p), on(d, p)]);
  it('老账号最近才开始密集发图：按见到的条数算，给提示但不判疑似', () => {
    const v = run({ user: { createdAt: NOW - 1400 * DAY, media: 197, tweets: 222 }, tweets: batch() });
    expect(find(v, 'activity.daily_posts')?.weight).toBe(12); expect(codes(v)).toContain('activity.prolific'); expect(v.classification).toBe('unknown');
    const month = run({ user: { createdAt: NOW - 1400 * DAY, media: 197 }, tweets: times(28, (i) => i).flatMap((d) => [on(d), on(d), on(d)]) });
    expect(find(month, 'activity.high_output')?.weight).toBe(12); expect(month.aiScore).toBe(32); expect(month.classification).toBe('unknown');
  });
  it.each([['日常小图', { w: 900, h: 700 }], ['手机截屏', { w: 1080, h: 2400 }], ['没反响也没创作迹象', { likes: 5 }]])('普通账号不算：%s', (_n, p) => expect(codes(run({ tweets: batch(p) }))).not.toContain('activity.prolific'));
  it('一两天搬来一堆库存、同一条里的差分不算', () => { expect(codes(run({ tweets: times(60, (i) => on(i % 2)) }))).not.toContain('activity.prolific'); expect(codes(run({ tweets: times(5, (i) => on(i, { images: 4 })) }))).not.toContain('activity.prolific'); });
});

describe('不轻易说不是画师', () => {
  it('爱聊天的画师：带图占比低，但图不少', () => expect(run({ user: { bio: '游戏同好 · 摸鱼中', tweets: 5000, media: 145 }, tweets: [tweet({ likes: 2000 })] }).classification).toBe('unknown'));
  it('真的很少发图的仍算非画师', () => expect(run({ user: { tweets: 3000, media: 20 } }).classification).toBe('non_artist'));
  it('模型只看过一条就说不是画师：不采纳', () => {
    const m = model({ classification: 'non_artist', aiScore: 0, humanScore: 0 });
    expect(run({ model: m, tweets: [tweet()] }).classification).toBe('unknown'); expect(run({ model: m, tweets: times(6, () => tweet()) }).classification).toBe('non_artist');
  });
});

describe('赞助平台', () => {
  it('FANBOX 算手绘证据，比约稿平台低', () => { const v = run({ user: { links: ['https://sample.fanbox.cc/'] } }); expect(find(v, 'platform.fanbox')?.weight).toBe(18); expect(v.classification).toBe('unknown'); });
});

describe('接稿的插画师', () => {
  const at = (bio: string, links = ['https://skeb.jp/@sample']) => run({ user: { bio, links, createdAt: Date.UTC(2016, 1, 20), tweets: 30000, media: 800 }, tweets: [tweet({ likes: 481 })] });
  it('自称插画师＋Skeb＋老账号：只见一条推文也能判手绘，绝不是非画师', () => expect(at('イラストレーター 女の子と飛行機 ご依頼ご相談は skeb: skeb.jp/@sample').classification).toBe('human'));
  it('只自称、或说了用 AI：不加分', () => { expect(codes(at('イラストレーター', []))).not.toContain('bio.illustrator'); expect(codes(at('AIイラストレーター AIイラストを投稿'))).not.toContain('bio.illustrator'); });
});

describe('谁关注了此人', () => {
  const at = (n: number, artists: number) => run({ fans: { ids: [], n, artists, points: artists, at: NOW } });
  it('被接稿画师关注：手绘证据，单独不定论', () => { const v = at(20, 6); expect(find(v, 'social.fans_artists')).toMatchObject({ side: 'human', weight: 25 }); expect(v.classification).toBe('unknown'); expect(find(at(20, 3), 'social.fans_artists')?.weight).toBe(15); });
  it('没有画师关注不扣分；样本太少不算', () => { expect(at(20, 0)).toMatchObject({ aiScore: 0, humanScore: 0 }); expect(at(8, 5).evidence).toEqual([]); });
});

describe('你认识的关注者', () => {
  const at = (n: number, extra: Parameters<typeof run>[0] = {}) => run({ known: { viewer: 'me', ids: [], artists: times(n, (i) => `k${i}`), at: NOW }, ...extra });
  it.each([[1, 12], [2, 22], [3, 32], [5, 40]])('%i 位画师：%i 分，单独不定论', (n, w) => { const v = at(n); expect(find(v, 'social.known_artists')?.weight).toBe(w); expect(v.classification).toBe('unknown'); });
  it('比同样人数的陌生关注者分量重；没有不扣分；可信画师不重复算', () => {
    expect(at(0).evidence).toEqual([]);
    const v = at(2, { social: { trustedFollowers: [link('k0'), link('k1')], trustedRetweeters: [], retweetedAi: [] } });
    expect(codes(v)).toContain('social.trusted_followers'); expect(codes(v)).not.toContain('social.known_artists');
  });
});

describe('约稿链接也是画师的迹象', () => {
  it('简介只提了 AI，但挂着 Ko-fi：不再当成"不像画师"', () => { const v = run({ user: { bio: 'AI', links: ['https://ko-fi.com/sample'] } }); expect(codes(v)).toContain('bio.ai.weak'); expect(codes(v)).not.toContain('bio.ai.topic'); });
  it('科技账号挂 Ko-fi：仍然只是谈到', () => expect(codes(run({ user: { bio: 'AI engineer, building LLM tools', links: ['https://ko-fi.com/sample'] } }))).not.toContain('bio.ai.weak'));
  it('写明创作中用 AI：混合', () => expect(run({ user: { bio: '接受约稿\n画图过程中会用到AI', links: ['https://ko-fi.com/sample'] } }).classification).toBe('mixed'));
});

describe('所在地栏里的声明', () => {
  it.each(['無断転載、AI学習×', 'AI学習禁止', 'No AI training'])('反对 AI：%s', (location) => { const e = run({ user: { bio: '絵を描くのが好きです', location } }).evidence.find((x) => x.code === 'bio.anti_ai'); expect(e?.detail).toContain('所在地栏'); });
  it('真的地名、含糊的 AI 不算', () => { for (const location of ['東京', 'AI', 'Tokyo / AI research']) expect(codes(run({ user: { location } })).filter((c) => c.startsWith('bio.'))).toEqual([]); });
  it('简介已自述用 AI 时以简介为准', () => expect(run({ user: { bio: 'AIイラストを投稿しています', location: 'AI学習禁止' } }).classification).toBe('ai'));
  it('简介没提、所在地自述用 AI', () => expect(run({ user: { location: 'AIイラストを投稿しています' } }).classification).toBe('ai'));
});

describe('自动可信画师与其他关注证据不重复计分', () => {
  const social = (auto: boolean) => ({ trustedFollowers: ['k0', 'k1'].map((x) => link(x, auto ? { auto: true } : {})), trustedRetweeters: [], retweetedAi: [] });
  it('你也关注的，算在“你关注的画师”里', () => { const c = codes(run({ social: social(true), known: { viewer: 'me', ids: [], artists: ['k0', 'k1'], at: NOW } })); expect(c).toContain('social.known_artists'); expect(c).not.toContain('social.trusted_followers'); });
  it('抽看关注者时扣掉已算过的可信画师', () => { const fans = { ids: ['k0', 'k1', 'a'], n: 20, artists: 4, points: 5, at: NOW }; expect(codes(run({ fans }))).toContain('social.fans_artists'); expect(codes(run({ fans, social: social(false) }))).not.toContain('social.fans_artists'); });
});
