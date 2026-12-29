import { describe, expect, it } from 'vitest';
import { isAiTag, isAntiAiTag, PROCESS, readAiTalk } from '@/core/detect/text';
import { HARD_HUMAN_BIOS, HUMAN_BIOS } from './helpers';

const kind = (bio: string, name = '') => readAiTalk(bio, name)?.kind ?? null;

describe('明确自述用 AI', () => {
  it.each([
    'AIイラストを投稿しています', 'イラストは全てAI生成です', '投稿画像はAIで生成したものです', 'ＡＩ絵の置き場', 'NovelAI + PS', 'nijijourneyで作った猫', 'ComfyUI / SDXL',
    'Every picture here is AI-generated', 'AI artist | anime', 'I post AI art', 'made with Stable Diffusion', 'Al-generated images',
    '用AI画二次元', '图均为AI', 'AI绘图 随便发发', 'AI作图，喜欢可以点个关注', 'AI로 그린 그림', 'AI 일러스트 올립니다',
    '掲載している絵はAI生成です。AI否定派の方はミュートしてください。無断転載禁止',
    'AIイラスト投稿。AIが苦手な方はミュート推奨', 'AI art. Block me if you dislike AI.', "I post AI art. If you don't like AI art, please block me", 'AI绘图，不喜欢AI请屏蔽，禁止转载',
    'AIイラスト 無断転載禁止', '個人勢Vtuber。AIイラストを投稿しています', 'AIイラスト。AI学習禁止', 'AIイラスト、苦手な方はブロックしてください',
  ])('%s', (b) => expect(kind(b)).toBe('explicit'));
  it('昵称里也算', () => expect(kind('猫が好き', '猫丸@AIイラスト')).toBe('explicit'));
});

describe('AI 与手绘混合', () => {
  it.each(['AI＋加筆で描いてます', 'AI art + hand-drawn touch up', 'AI生成と手描き両方', 'AI作图+手绘上色', 'たまにAIイラストを投稿します', '偶尔用AI跑图'])('%s', (b) => expect(kind(b)).toBe('mixed'));
  it.each(['接受约稿： ko-fi.com/a\n画图过程中会用到AI', '在创作过程中使用AI', '作品使用AI辅助', '借助AI辅助作画', 'I will use AI in the creative process', 'I use AI in my workflow to create art', '制作の一部にAIを使用しています', 'AI補助ありの絵', 'Anime lover | AI-assisted digital illustrations | retouched in Photoshop | original works', 'AI-aided anime art', 'AI enhanced drawings'])('创作中用 AI：%s', (b) => expect(kind(b)).toBe('mixed'));
  it.each(['创作过程中不使用AI', '我不会在创作过程中使用AI', '作品从未使用AI', 'I never use AI in my process', 'I do not use AI in my art process', '制作過程でAIは使用していません', '请勿将作品用于AI训练', 'No AI-assisted illustration', 'I hate AI-assisted art', 'AI-assisted coding tools'])('说的是不用：%s', (b) => expect(['mixed', 'explicit']).not.toContain(kind(b)));
  it('科技账号谈用 AI 做东西不算', () => expect(['mixed', 'explicit']).not.toContain(kind('独立开发者，用AI辅助编程和制作工具')));
  it('否认手绘时不算混合', () => expect(kind('AIイラストです。手描きではありません')).toBe('explicit'));
});

describe('反对 AI 是真人证据', () => {
  it.each(HUMAN_BIOS)('%s', (b) => expect(kind(b)).toBe('anti'));
});

describe('真人的难写法不会被当成 AI', () => {
  it.each(HARD_HUMAN_BIOS)('%s', (b) => expect(['explicit', 'mixed']).not.toContain(kind(b)));
});

describe('与 AI 出图无关', () => {
  it.each(['猫が好き aimer', 'Fairy tale illustrator', 'said maid rain', '絵を描く人', '', 'https://example.com/ai/art', 'サブ垢→@some_ai_art'])('不命中：%s', (b) => expect(kind(b)).toBe(null));
  it.each(['Ai', '藍 Ai', 'Ai@イラスト'])('昵称 %s 是人名', (n) => expect(kind('イラストを描きます', n)).toBe(null));
  it('头像用了 AI 不等于作品用 AI', () => expect(kind('アイコンはAIイラストです。絵を描く')).toBe(null));
  it.each(['ML engineer building LLM agents. Writing about AI art generation', 'AI researcher', 'VTuber / AIイラスト使用', 'ゲーム開発者 AI活用', 'AI news daily, midjourney tips', 'AIの未来を考える', 'Fan of all art. I follow AI artists'])(
    '技术、开发、VTuber、爱好者只作说明：%s', (b) => expect(kind(b)).toBe('topic'));
  it.each(['イラスト描く人。AIも勉強中', '同人/插画，最近在研究AI'])('像画师但说得含糊：%s', (b) => expect(['weak', 'topic']).toContain(kind(b)));
});

describe('标签', () => {
  it.each(['AIイラスト', 'aiart', '#AIart', 'AI_Art', 'NovelAI', 'aiartcommunity', 'AI绘画', 'StableDiffusion', 'ＡＩイラスト'])('AI：%s', (t) => expect(isAiTag(t)).toBe(true));
  it.each(['aibou', 'AIイラスト反対', 'AI学習禁止', 'aimer', 'fanart', 'NoAI', 'aiko', 'aiarttheft'])('不是 AI：%s', (t) => expect(isAiTag(t)).toBe(false));
  it('反 AI 标签', () => { expect(isAntiAiTag('NoAI')).toBe(true); expect(isAntiAiTag('AI学習禁止')).toBe(true); expect(isAntiAiTag('aiart')).toBe(false); });
});

describe('作画过程用词', () => {
  it.each(['ラフ', '今日のラフです', 'カラーラフ', 'ラフスケッチ', '線画まで', '下書き', 'メイキング動画', 'WIP', 'wip!', '草稿', '线稿', '線稿', 'line art done', '선화', '러프'])('%s', (t) => expect(PROCESS.test(t)).toBe(true));
  it.each(['ラフィ', 'ラフィー描いた', 'グラフ', 'ラフレシア', 'ドラフト', 'ラフな格好', 'wiper', '完成しました', 'フォトグラフ'])('误中：%s', (t) => expect(PROCESS.test(t)).toBe(false));
});

describe('真实页面上读错过的写法（已改写）', () => {
  it.each(['かわいいAI女の子を作っています／※AI生成／登場人物は成人／無断転載NG', '※AI生成／無断転載NG', 'AIイラストを中心に創作活動中', 'AIを使った二次創作・画像を不定期で', '自由気ままにAI創作を楽しんでます', '月の子 | AI Fantasy Creator', '最近在创作AI作画，内容围绕我的角色'])('自述：%s', (s) => expect(kind(s)).toBe('explicit'));
  it.each(['AI絵／NFT／無断転載NG', 'AIイラスト投稿／転載／NFT NG 絵描き', 'AI生成／AI学習／無断転載は禁止です', 'AIを使ったイラストは嫌いです', 'AI生成／無断転載／自作発言NG 絵描き'])('反对：%s', (s) => expect(kind(s)).toBe('anti'));
});

it.each(['AI Content Creator / tips', 'AI創作は嫌いです', 'AI作画反対'])('不算自述：%s', (s) => expect(kind(s)).not.toBe('explicit'));
it('反 AI 话题不算 AI 话题', () => { for (const t of ['AIイラスト撲滅', 'AI絵いらない', 'AIイラスト問題']) expect(isAiTag(t)).toBe(false); });

it('花体字和多余空格', () => expect(kind('𝑨𝑰  𝑨𝑹𝑻\n学习，探索')).toBe('explicit'));

it('爱心当句号：后半句的否定不算到 AI 头上', () => {
  expect(kind('投稿しているイラストは全てAIイラストです❤あと絵はまったく描けません❤よろしく')).toBe('explicit');
  expect(kind('AI学習🚫✨イラスト描きます✨')).toBe('anti');
  expect(kind('❤AI絵は使いません❤イラスト')).toBe('anti');
});
