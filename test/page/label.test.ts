import { describe, expect, it } from 'vitest';
import type { Classification } from '@/core/types';
import { conclusionLabel, pageText } from '@/page/text';

const at = (classification: Classification, aiScore: number, humanScore: number) => { const r = conclusionLabel({ classification, aiScore, humanScore }, pageText('zh-CN')); return [r.main, r.other]; };
describe('结论标签', () => {
  it.each<[Classification, number, number, string, string | null]>([
    ['ai', 100, 33, 'AI 100', null],
    ['suspected_ai', 60, 10, '疑似 AI 60', null],
    ['suspected_ai', 60, 50, '疑似 AI 60', '手绘 50'],
    ['human', 0, 75, '手绘 75', null],
    ['human', 45, 90, '手绘 90', 'AI 45'],
    ['unknown', 0, 30, '未知 · 偏手绘 30', null],
    ['unknown', 25, 0, '未知 · 偏 AI 25', null],
    ['unknown', 20, 20, '未知', 'AI 20 / 手绘 20'],
    ['unknown', 8, 8, '未知', null],
    ['unknown', 0, 0, '未知', null],
    ['mixed', 70, 40, '混合', 'AI 70 / 手绘 40'],
    ['non_artist', 10, 0, '非画师', null],
  ])('%s %i/%i', (c, a, b, main, other) => expect(at(c, a, b)).toEqual([main, other]));
  it('疑似高产只是提示，不盖过手绘倾向', () => {
    const p = (aiScore: number, humanScore: number) => Object.values(conclusionLabel({ classification: 'unknown', aiScore, humanScore, prolific: true }, pageText('zh-CN')));
    expect(p(32, 0)).toEqual(['未知 · 疑似高产', 'AI 32']); expect(p(0, 0)).toEqual(['未知 · 疑似高产', null]); expect(p(12, 30)).toEqual(['未知 · 偏手绘 30', null]);
  });
  it('没看够和没线索分开说', () => {
    const p = (coverage: number) => conclusionLabel({ classification: 'unknown', aiScore: 0, humanScore: 0, coverage }, pageText('zh-CN')).main;
    expect(p(0.2)).toBe('未知 · 资料少'); expect(p(0.8)).toBe('未知');
  });
});
