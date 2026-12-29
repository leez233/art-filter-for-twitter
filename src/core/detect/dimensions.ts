/**
 * 出图模型的画布尺寸。放大、缩小后比例不变，所以按比例认，不只比对固定尺寸。
 *
 * 2026-12-28 用用户图库实测（至少 3 张非正方形图、六成以上命中才算）：
 * AI 作者 11/22 命中，其他画师 4/714 命中（其中可能混有没认出的 AI）。只比对固定尺寸时是 7/22 和 2/714。
 */
const BUCKETS = [[832, 1216], [896, 1152], [768, 1344], [640, 1536]] as const;
/** 真人画布和照片也常用的比例 */
const COMMON = [2 / 3, 3 / 4, 4 / 5, 9 / 16, 1 / 2, 5 / 8, 3 / 5];

/**
 * 固定面积出图：长宽比随内容变，像素总数却总等于 1024×1536。真人画布没有理由凑出这个数。
 * 2026-12-28：用户图库里标为非 AI 的 8587 张图只有 22 张符合，且多为 2026 年的图。
 */
const FIXED_AREA = 1024 * 1536;
const MI = 1024 * 1024;
/**
 * 另一类：两边取 8 的倍数，总像素落在 1、1.5、2 兆附近，取整后会差一点（1088×1448、944×1672、1256×1672）。
 * 2026-12-29：非 AI 图 33/8587 符合，但 410 位有 5 张以上图的画师里没有一位六成以上符合。
 */
const near8 = (w: number, h: number) => w % 8 === 0 && h % 8 === 0 && !(w === 1024 && h === 1024) && [1, 1.5, 2].some((k) => Math.abs((w * h) / (k * MI) - 1) <= 0.0035);
export const isFixedArea = (w: number, h: number) => Math.abs((w * h) / FIXED_AREA - 1) <= 0.0008 || near8(w, h);

/** 正方形太常见，两边都不算；正好是固定面积的（1254×1254）除外 */
export const isNeutral = (w: number, h: number) => w === h && !isFixedArea(w, h);

export function isGeneratorSize(w: number, h: number): boolean {
  const a = Math.min(w, h), b = Math.max(w, h);
  if (isFixedArea(w, h)) return true;
  if (a === b || a < 256) return false;
  if (a === 768 && b === 1280) return true;
  // 等比缩放只会差在取整上
  if (BUCKETS.some(([x, y]) => Math.abs(a / b - x / y) <= 0.6 / b)) return true;
  // 两边都是 64 的倍数是模型画布的特征；长边 2048 多半是导出时统一缩放，不算
  return a % 64 === 0 && b % 64 === 0 && b < 2048 && !COMMON.some((r) => Math.abs(a / b - r) < 1e-3);
}

/**
 * 人手填的画布：两边都是 50 的整数倍，例如 2000×1600。出图模型给不出这种数。
 * 2026-12-29 用户图库：其他画师 634/8587 张符合，AI 3/335 张；AI 作者里没有一位以这种尺寸为主（但有 5 张以上图的 AI 作者只有 14 位，样本少）。
 */
export const isRoundCanvas = (w: number, h: number) => w % 50 === 0 && h % 50 === 0 && Math.max(w, h) >= 1200 && w !== h && !(w % 64 === 0 && h % 64 === 0);
