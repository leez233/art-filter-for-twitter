import type { Snapshot } from '@/core/types';
import { formatDate, formatInt } from '@/ui/hooks';
import type { Lang } from '@/ui/i18n';

interface Point {
  at: number;
  media: number;
}

export function SparklineChart({
  snapshots,
  lang,
  emptyLabel,
}: {
  snapshots: Snapshot[];
  lang: Lang;
  emptyLabel: string;
}) {
  const points: Point[] = snapshots
    .filter((s): s is Snapshot & { media: number } => s.media !== null)
    .map((s) => ({ at: s.at, media: s.media }))
    .sort((a, b) => a.at - b.at);

  if (points.length === 0) {
    return (
      <div className="rounded border border-dashed border-[var(--border-strong)] px-3 py-4 text-center text-xs text-[var(--secondary)]">
        {emptyLabel}
      </div>
    );
  }

  const width = 360;
  const height = 104;
  const padL = 8;
  const padR = 8;
  const padT = 12;
  const padB = 22;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;

  const minT = first.at;
  const maxT = last.at;
  const spanT = Math.max(1, maxT - minT);

  let minV = first.media;
  let maxV = first.media;
  for (const p of points) {
    if (p.media < minV) minV = p.media;
    if (p.media > maxV) maxV = p.media;
  }
  const spanV = Math.max(1, maxV - minV);

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? padL + plotW / 2
        : maxT === minT
          ? padL + (idx / (points.length - 1)) * plotW
          : padL + ((p.at - minT) / spanT) * plotW;
    const y =
      maxV === minV
        ? padT + plotH / 2
        : padT + plotH - ((p.media - minV) / spanV) * plotH;
    return { x, y, ...p };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');

  return (
    <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-2.5">
      <div className="flex items-center justify-between text-[11px] text-[var(--secondary)] mb-1 xaf-tabular">
        <span>{formatDate(first.at, lang)}</span>
        <span>
          {formatInt(minV)} → {formatInt(maxV)} ({points.length})
        </span>
        <span>{formatDate(last.at, lang)}</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[104px] block"
        role="img"
        aria-label={`Media count history: ${points.length} points`}
      >
        <line x1={padL} y1={padT} x2={width - padR} y2={padT} stroke="var(--border-strong)" strokeDasharray="2 3" strokeWidth={1} />
        <line x1={padL} y1={padT + plotH} x2={width - padR} y2={padT + plotH} stroke="var(--border-strong)" strokeWidth={1} />
        {coords.length >= 2 ? (
          <polyline
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            points={polyline}
          />
        ) : null}
        {coords.map((c) => (
          <circle key={`${c.at}-${c.media}`} cx={c.x} cy={c.y} r={3} fill="var(--accent)" />
        ))}
        <text x={padL} y={height - 5} fontSize="10" fill="var(--secondary)">
          {formatInt(minV)}
        </text>
        <text x={width - padR} y={height - 5} fontSize="10" fill="var(--secondary)" textAnchor="end">
          {formatInt(maxV)}
        </text>
      </svg>
    </div>
  );
}
