import { formatTemplate, getMessages, type Lang } from '@/ui/i18n';
import { Button } from './Primitives';

/** 今日用量与每日上限。平时只是一行灰字和细线，到上限才变色，并给出调高的按钮 */
export function LimitBar({ used, limit, lang, onRaise }: { used: number; limit: number; lang: Lang; onRaise?: (n: number) => Promise<void> }) {
  const m = getMessages(lang);
  const unlimited = limit <= 0;
  const reached = !unlimited && used >= limit;
  const next = [200, 500, 1000, 2000, 5000, 10000].find((n) => n > limit) ?? limit * 2;
  const tone = reached ? 'var(--danger)' : 'var(--secondary)';
  return (
    <div role="status" data-limit={reached ? 'reached' : 'ok'} className="text-xs">
      <div className="flex items-center justify-between gap-3 xaf-tabular" style={{ color: tone }}>
        <span>{reached ? m.ai.limitTitleReached : m.ai.limitTitle}</span>
        <span className={reached ? 'font-semibold' : undefined}>{used} / {unlimited ? m.unlimited : limit}</span>
      </div>
      {unlimited ? null : (
        <div className="h-1 mt-1.5 rounded-full overflow-hidden bg-[var(--border)]">
          <div className="h-full rounded-full" style={{ width: `${Math.min(100, (used / limit) * 100)}%`, background: tone }} />
        </div>
      )}
      {reached && onRaise ? (
        <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
          <span className="text-[var(--secondary)]">{m.ai.limitReached}</span>
          <Button size="sm" onClick={() => void onRaise(next)}>{formatTemplate(m.ai.raiseLimit, { n: next })}</Button>
        </div>
      ) : null}
    </div>
  );
}
