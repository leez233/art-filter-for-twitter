import { describe, expect, it } from 'vitest';
import { mediaRate } from '@/core/detect';
import { NOW, snap, times } from './helpers';

const rate = (...s: ReturnType<typeof snap>[]) => mediaRate(s, NOW);

describe('mediaRate', () => {
  it('没有样本', () => expect(rate()).toEqual({ d7: null, d30: null, d90: null, spanDays: 0, reliable: false }));
  it('单个样本不给日均', () => expect(rate(snap(0, 5000))).toMatchObject({ d7: null, d30: null, d90: null, reliable: false }));
  it('稳定增长', () => {
    const r = mediaRate(times(91, (i) => snap(90 - i, 1000 + i * 3)), NOW);
    expect(r.d7).toBeCloseTo(3); expect(r.d30).toBeCloseTo(3); expect(r.d90).toBeCloseTo(3);
    expect(r).toMatchObject({ spanDays: 90, reliable: true });
  });
  it('跨度太短不外推', () => expect(rate(snap(1, 100), snap(0.5, 110), snap(0, 120))).toMatchObject({ d7: null, d30: null, d90: null, reliable: false }));
  it('10 天跨度只给 d7 和 d30，且标为不可靠', () => {
    const r = rate(snap(10, 0), snap(5, 10), snap(0, 20));
    expect(r.d7).not.toBeNull(); expect(r.d30).toBeCloseTo(2); expect(r.d90).toBeNull(); expect(r.reliable).toBe(false);
  });
  it('删推的负增量按 0 计', () => expect(rate(snap(20, 100), snap(10, 80), snap(0, 100)).d30).toBeCloseTo(1));
  it('读数毛刺不算猛增', () => expect(rate(snap(20, 1000), snap(10, 0), snap(0, 1010)).d30).toBeCloseTo(0.5));
  it('media 为 null 的样本跳过，不当成 0', () => expect(rate(snap(20, 100), snap(10, null), snap(0, 120)).d30).toBeCloseTo(1));
  it('样本过旧时不给近期数字', () => expect(rate(snap(200, 0), snap(120, 500)).d30).toBeNull());
  it('乱序和未来的样本', () => expect(rate(snap(0, 40), snap(20, 0), snap(-5, 9999), snap(10, 20)).d30).toBeCloseTo(2));
});
