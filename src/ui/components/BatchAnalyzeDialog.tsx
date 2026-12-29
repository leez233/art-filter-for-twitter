import { useEffect, useRef, useState } from 'react';
import { useModalFocus } from './useModalFocus';
import type { BatchEstimate, BatchTarget } from '@/app/api';
import { uiApi } from '@/ui/client';
import { errorMessage, formatInt } from '@/ui/hooks';
import { formatTemplate, getMessages, type Lang } from '@/ui/i18n';
import { Button, Notice } from './Primitives';

/** 开始前先说清楚：多少人、大概花多少、今天能跑多少 */
export function BatchAnalyzeDialog({ target, lang, initialKind = 'text', onClose, onDone }: { target: BatchTarget; lang: Lang; initialKind?: 'text' | 'vision'; onClose: () => void; onDone: (msg: string) => void }) {
  const m = getMessages(lang).batch;
  const common = getMessages(lang);
  const [kind, setKind] = useState<'text' | 'vision'>(initialKind);
  const [force, setForce] = useState(false);
  const [est, setEst] = useState<BatchEstimate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  useModalFocus(true, box);

  useEffect(() => {
    let active = true;
    setEst(null);
    setError(null);
    uiApi.estimateBatch(target, kind).then((e) => active && setEst(e), (e: unknown) => active && setError(errorMessage(e)));
    return () => { active = false; };
  }, [target, kind]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const start = async () => {
    setBusy(true);
    try {
      const r = await uiApi.analyzeBatch(target, kind, force);
      onDone(formatTemplate(m.done, { queued: r.queued, reused: r.reused, skipped: r.skipped }));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  const problem = error ?? est?.error ?? null;
  const rows: [string, string][] = est && !est.error ? [
    [m.people, est.manual > 0 ? formatTemplate(m.peopleManual, { n: est.eligible, manual: est.manual }) : formatInt(est.eligible)],
    [m.model, est.profile ? `${est.profile.name} · ${est.profile.model}` : common.dash],
    [m.cost, est.usd === null ? formatTemplate(m.tokensOnly, { n: formatInt(est.tokens) }) : formatTemplate(m.costValue, { usd: est.usd < 0.01 ? '< 0.01' : `≈ ${est.usd.toFixed(2)}`, n: formatInt(est.tokens) })],
    [m.today, est.leftToday === null ? common.unlimited : formatInt(est.leftToday)],
  ] : [];

  return (
    <div ref={box} className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="xaf-batch-title">
      <div className="w-full max-w-md rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] p-5 text-xs flex flex-col gap-4">
        <h3 id="xaf-batch-title" className="text-[15px] font-semibold m-0">{m.title}</h3>
        <fieldset className="border-0 p-0 m-0 flex gap-5">
          {(['text', 'vision'] as const).map((k) => (
            <label key={k} className="inline-flex items-center gap-2 cursor-pointer">
              <input type="radio" name="batch-kind" checked={kind === k} disabled={busy} onChange={() => setKind(k)} />
              <span>{m.kinds[k]}</span>
            </label>
          ))}
        </fieldset>
        {problem ? <Notice tone="danger">{problem}</Notice> : est ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 m-0 xaf-tabular">
            {rows.map(([k, v]) => [<dt key={`${k}k`} className="text-[var(--secondary)]">{k}</dt>, <dd key={`${k}v`} className="m-0 text-right">{v}</dd>])}
          </dl>
        ) : <p className="m-0 text-[var(--secondary)]">{common.loading}</p>}
        {est && !est.error && est.leftToday !== null && est.eligible > est.leftToday ? <Notice tone="warning">{formatTemplate(m.overLimit, { n: est.eligible - est.leftToday })}</Notice> : null}
        <label className="flex items-start gap-2 cursor-pointer">
          <input type="checkbox" className="mt-0.5" checked={force} disabled={busy} onChange={(e) => setForce(e.target.checked)} />
          <span>{m.force}<span className="block text-[var(--secondary)]">{m.forceDesc}</span></span>
        </label>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={onClose}>{common.cancel}</Button>
          <Button variant="primary" disabled={busy || !est || !!problem || est.eligible === 0} onClick={() => void start()}>{busy ? m.starting : m.start}</Button>
        </div>
      </div>
    </div>
  );
}
