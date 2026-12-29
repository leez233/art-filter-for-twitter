import { describe, expect, it } from 'vitest';
import { isGeneratorSize } from '@/core/detect/dimensions';
import { codes, DAY, NOW, run, times, tweet } from './helpers';

describe('出图尺寸', () => {
  it.each([[832, 1216], [1216, 832], [1467, 2144], [1037, 1516], [821, 1200], [1344, 1728], [896, 1280], [1280, 1856], [1024, 1536], [1088, 1448], [944, 1672], [1256, 1256], [1256, 1672]])('是：%i×%i', (w, h) => expect(isGeneratorSize(w, h)).toBe(true));
  it.each([[1024, 1024], [2048, 2048], [1448, 2048], [1536, 2048], [1472, 2048], [1080, 1920], [1920, 1080], [1280, 1920], [1200, 1600], [2894, 4093], [1500, 2000], [600, 900]])('不是：%i×%i', (w, h) => expect(isGeneratorSize(w, h)).toBe(false));
  it.each([[928, 1232], [2464, 1856], [1392, 1848], [3085, 4096], [1456, 816], [1632, 2912]])('Midjourney 的比例，放大后也认：%i×%i', (w, h) => expect(isGeneratorSize(w, h)).toBe(true));
  it.each([[848, 1264], [2400, 1792], [768, 1376], [895, 1120], [1817, 2272], [1600, 2848], [960, 1696], [2748, 4096], [3065, 4096]])('新模型的原尺寸和被 X 缩到 4096 的：%i×%i', (w, h) => expect(isGeneratorSize(w, h)).toBe(true));
  it.each([[1500, 2236], [1000, 1339], [1152, 2048], [2304, 4096], [3072, 4096], [2731, 4096], [720, 1280], [1360, 768], [3000, 4000], [2480, 3508]])('比例接近但尺寸对不上、或普通画布：不是 %i×%i', (w, h) => expect(isGeneratorSize(w, h)).toBe(false));
  it('没有任何自述，多数图是出图比例：疑似；正方形不拉低占比', () => {
    const v = run({ tweets: [...times(4, () => tweet({ w: 1467, h: 2144 })), ...times(2, () => tweet({ w: 832, h: 1216 })), ...times(6, () => tweet({ w: 1024, h: 1024 }))] });
    expect(v.classification).toBe('suspected_ai'); expect(codes(v)).toContain('dimensions.generator');
  });
  it('长宽比各异、像素总数相同：强证据，但单独只判疑似', () => {
    const sizes = [[1448, 1086], [1122, 1402], [948, 1659], [1254, 1254], [1672, 941], [1024, 1536]] as const;
    const v = run({ tweets: sizes.map(([w, h]) => tweet({ w, h })) });
    expect(v.classification).toBe('suspected_ai');
    expect(v.evidence[0]).toMatchObject({ code: 'dimensions.generator', strength: 'strong', weight: 70 });
    // 真人证据足够时不下结论
    expect(run({ user: { name: '山田@C109 東3 ヤ-46b' }, tweets: sizes.map(([w, h]) => tweet({ w, h })) }).classification).toBe('unknown');
  });
  it('8 的倍数、总像素几乎固定（取整后差一点）：强证据', () => {
    const v = run({ user: { bio: '初音ミクが好き💙' }, tweets: [...times(6, () => tweet({ w: 1088, h: 1448 })), ...times(3, () => tweet({ w: 944, h: 1672 })), ...times(3, () => tweet({ w: 1256, h: 1256 }))] });
    expect(v.classification).toBe('suspected_ai'); expect(v.evidence[0]).toMatchObject({ code: 'dimensions.generator', weight: 70 });
  });
  it('只有一两张、或占少数：不算', () => {
    expect(codes(run({ tweets: times(2, () => tweet({ w: 832, h: 1216 })) }))).not.toContain('dimensions.generator');
    expect(codes(run({ tweets: [...times(3, () => tweet({ w: 832, h: 1216 })), ...times(6, () => tweet({ w: 1448, h: 2048 }))] }))).not.toContain('dimensions.generator');
  });
  it('整数画布：中等手绘证据，单独不定论；加上长期稳定的节奏才够', () => {
    const S = [[2000, 1600], [2500, 2000], [1600, 2000], [2000, 1600]] as const;
    const few = run({ tweets: times(8, (i) => tweet({ w: S[i % 4]![0], h: S[i % 4]![1] })) });
    expect(few.humanScore).toBe(30); expect(few.classification).toBe('unknown');
    const long = run({ user: { createdAt: Date.UTC(2018, 11, 15), media: 105, tweets: 105 }, tweets: times(100, (i) => tweet({ w: S[i % 4]![0], h: S[i % 4]![1], createdAt: NOW - i * 11 * DAY })) });
    expect(codes(long)).toEqual(expect.arrayContaining(['dimensions.canvas', 'history.steady'])); expect(long.classification).toBe('human');
  });
  it('常见屏幕尺寸、同一种尺寸不算整数画布', () => {
    expect(codes(run({ tweets: times(8, () => tweet({ w: 1920, h: 1080 })) }))).not.toContain('dimensions.canvas'); expect(codes(run({ tweets: times(8, () => tweet({ w: 1200, h: 1600 })) }))).not.toContain('dimensions.canvas');
  });
});
