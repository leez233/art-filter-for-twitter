import { describe, expect, it } from 'vitest';
import { isAiTag, postAiSource } from '@/core/detect/text';
import { DEFAULT_SETTINGS } from '@/core/settings';
import { evaluate } from '@/core/detect';
import { DAY, NOW, dossier, tweet } from './helpers';

const src = (text: string, hashtags: string[] = [], p: { x?: boolean; rt?: boolean; media?: number } = {}) =>
  postAiSource({ isRetweet: !!p.rt, aiDisclosed: p.x ?? null, hashtags, text, media: Array.from({ length: p.media ?? 1 }) });

describe('单帖：这一条自己说没说是 AI', () => {
  it('X 的标记优先，转推和没有媒体的不看', () => {
    expect(src('新作', [], { x: true })).toBe('x');
    expect(src('AIで生成しました', ['AIイラスト'], { rt: true })).toBeNull();
    expect(src('AIで生成しました', [], { media: 0 })).toBeNull();
  });
  it.each(['AIで生成しました', '用AI生成的', 'Made with Midjourney', 'AI generated', 'ゴスロリちゃん AIイラスト / AIart', 'キャラ名 AIイラスト／FA', 'NovelAIで生成'])('正文写明：%s', (t) => expect(src(t)).toBe('text'));
  it.each(['新作', 'AIイラストが増えてきて悲しい', 'ツールの更新：「画像の動画生成」モデルを最適化しました', 'Using nijijourney to auto generate the icon of every item is working well.', 'AI学習禁止 無断転載禁止', 'AI翻訳を使っています', 'This is not AI generated', '手描きです AI生成ではありません', 'I hate AI generated art'])('只是谈到或否认：%s', (t) => expect(src(t)).toBeNull());
  it('话题中间多了空格也算话题', () => expect(src('# AIイラスト # 初音ミク')).toBe('tag'));
  it('话题与否认、反对同时出现时不处理', () => {
    expect(src('AIイラストではありません。#AIイラスト', ['AIイラスト'])).toBeNull();
    expect(src('#aiart #NoAI', ['aiart', 'NoAI'])).toBeNull();
    expect(src('#AIArtIsNotArt', ['AIArtIsNotArt'])).toBeNull();
  });
  it('禁止学习的声明盖不掉另一句出图说明', () => expect(src('AIで生成しました。AI学習禁止')).toBe('text'));
});

describe('AI 话题的边界', () => {
  it.each(['AIArtDrawing', 'AIイラスト', 'aiart', 'AIArtwork', 'AIArtPainting'])('算：%s', (t) => expect(isAiTag(t)).toBe(true));
  it.each(['AIArtIsNotArt', 'AIイラストNG', 'aiart_ng', 'AIArtNG', 'AIイラスト反対', 'AIArtTheft', 'ai_art_not'])('不算：%s', (t) => expect(isAiTag(t)).toBe(false));
});

describe('出图尺寸：图够多时可以定论', () => {
  const S: [number, number][] = [[832, 1216], [1216, 832], [896, 1152], [1024, 1536]];
  const run = (n: number, other = 0) => evaluate(dossier({ now: NOW, tweets: [
    ...Array.from({ length: n }, (_, i) => tweet({ w: S[i % 4]![0], h: S[i % 4]![1], createdAt: NOW - i * 9 * DAY })),
    ...Array.from({ length: other }, (_, i) => tweet({ w: 2039 + i * 7, h: 2893 + i * 3, createdAt: NOW - i * 5 * DAY })),
  ] }), DEFAULT_SETTINGS);
  it('24 张全是出图尺寸、分在 24 条里：判 AI', () => { const v = run(24); expect(v.classification).toBe('ai'); expect(v.evidence.find((e) => e.code === 'dimensions.generator')).toMatchObject({ weight: 80, strength: 'strong' }); });
  it('12 张：仍然只是疑似', () => expect(run(12).classification).toBe('suspected_ai'));
  it('24 张里一半是别的尺寸：不到七成，不定论', () => expect(run(24, 24).classification).not.toBe('ai'));
});
