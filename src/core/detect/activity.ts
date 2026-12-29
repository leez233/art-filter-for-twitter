import type { UserDetail } from '@/app/api';
import type { Snapshot } from '@/core/types';

const DAY = 864e5;
/** 各时间窗至少要有这么多天的实际跨度，否则宁可不给数字 */
const MIN_SPAN = { 7: 3, 30: 10, 90: 30 } as const;
type Point = { at: number; media: number };

/** 去掉读数毛刺：突然掉一半以上、下一次又回到原位的点 */
const clean = (p: Point[]) => p.filter((x, i) => {
  const a = p[i - 1], b = p[i + 1];
  return !(a && b && x.media < a.media * 0.5 && b.media >= a.media * 0.9);
});

/** 日均媒体增量。删推造成的负增量按 0 计，不抵消新发的 */
export function mediaRate(snapshots: Snapshot[], now: number): UserDetail['rate'] {
  const pts = clean(snapshots
    .filter((s): s is Snapshot & { media: number } => s.media !== null && s.at <= now)
    .map(({ at, media }) => ({ at, media }))
    .sort((a, b) => a.at - b.at));
  const first = pts[0], last = pts.at(-1);
  if (!first || !last) return { d7: null, d30: null, d90: null, spanDays: 0, reliable: false };

  const rate = (days: 7 | 30 | 90): number | null => {
    const from = now - days * DAY;
    if (last.at < from) return null;
    // 起点取窗口开始前最近的一次；离得太远就只用窗口内的
    let i = pts.findIndex((p) => p.at >= from);
    if (i > 0 && from - pts[i - 1]!.at <= days * DAY * 0.5) i--;
    const span = (last.at - pts[i]!.at) / DAY;
    if (span < MIN_SPAN[days]) return null;
    let gain = 0;
    for (let j = i + 1; j < pts.length; j++) gain += Math.max(0, pts[j]!.media - pts[j - 1]!.media);
    return gain / span;
  };
  const spanDays = (last.at - first.at) / DAY;
  const d30 = rate(30);
  return { d7: rate(7), d30, d90: rate(90), spanDays, reliable: d30 !== null && spanDays >= 14 && pts.length >= 3 };
}

/**
 * 去掉一口气搬来的库存：三天之内的一次猛增，占了全部增量四成以上（且至少 20 条），算搬家，不算产量。
 * 天天发的人增量分散在很多次读数里，不受影响。
 */
export function withoutDump(snapshots: Snapshot[]): Snapshot[] {
  const pts = snapshots.filter((s) => s.media !== null).sort((a, b) => a.at - b.at);
  let total = 0, top = 0, at = -1;
  for (let i = 1; i < pts.length; i++) {
    const gain = Math.max(0, pts[i]!.media! - pts[i - 1]!.media!);
    total += gain;
    if (gain > top && pts[i]!.at - pts[i - 1]!.at <= 3 * DAY) { top = gain; at = i; }
  }
  if (at < 0 || top < 20 || top < total * 0.4) return pts;
  return pts.map((p, i) => (i < at ? p : { ...p, media: Math.max(0, p.media! - top) }));
}
