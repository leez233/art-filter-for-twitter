import { useCallback, useEffect, useState } from 'react';
import type { Diagnostics, FieldCoverage } from '@/app/api';
import type { Settings } from '@/core/settings';
import type { CaptureBatch } from '@/core/types';
import { uiApi } from '@/ui/client';
import { AccuracySection } from '@/ui/components/AccuracySection';
import { ConfirmDialog } from '@/ui/components/ConfirmDialog';
import { IconRefresh } from '@/ui/components/Icons';
import { Button, EmptyState, ErrorState, LoadingState, Section, StatCell, Switch } from '@/ui/components/Primitives';
import { downloadTextFile, errorMessage, formatBytes, formatDateTime, formatInt } from '@/ui/hooks';
import { getMessages } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';

const SOURCES: readonly CaptureBatch['source'][] = ['xhr', 'fetch', 'ssr', 'fiber'];

function CoverageTable({ rows, lang }: { rows: FieldCoverage[]; lang: Lang }) {
  const m = getMessages(lang);
  if (rows.length === 0) return <EmptyState label={m.diagnostics.empty} />;
  return (
    <div className="border border-[var(--border)] rounded-md overflow-x-auto">
      <table className="text-xs xaf-tabular">
        <thead className="bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
          <tr>
            <th className="px-3 py-2 font-medium">{m.diagnostics.colField}</th>
            <th className="px-3 py-2 font-medium">{m.diagnostics.colPresent}</th>
            <th className="px-3 py-2 font-medium">{m.diagnostics.colCoverage}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]">
          {rows.map((r) => {
            const pct = r.total > 0 ? ((r.present / r.total) * 100).toFixed(1) : '0.0';
            return (
              <tr key={r.field}>
                <td className="px-3 py-1.5 font-mono">{r.field}</td>
                <td className="px-3 py-1.5">{formatInt(r.present)} / {formatInt(r.total)}</td>
                <td className="px-3 py-1.5 font-medium">{pct}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function DiagnosticsPage({
  settings,
  lang,
  onPatch,
  onNotify,
}: {
  settings: Settings;
  lang: Lang;
  onPatch: (p: Partial<Settings>) => Promise<Settings>;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const m = getMessages(lang);
  const [diag, setDiag] = useState<Diagnostics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState('');
  const [asking, setAsking] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDiag(await uiApi.getDiagnostics());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleToggle = async (next: boolean) => {
    try {
      await onPatch({ diagnostics: next });
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    }
  };

  const handleReset = async () => {
    setBusy(true);
    try {
      await uiApi.resetDiagnostics();
      await load();
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRereadUser = async () => {
    setBusy(true);
    try {
      const handle = await uiApi.resetUser(who);
      setWho('');
      onNotify(`${m.diagnostics.rereadDone} @${handle}`, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };

  const handleExportSample = async () => {
    setBusy(true);
    try {
      const json = await uiApi.exportDebugSample();
      const stamp = new Date().toISOString().slice(0, 10);
      downloadTextFile(`art-filter-for-twitter-debug-sample-${stamp}.json`, json);
      onNotify(m.data.exportSuccess, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const disclosures = diag ? Object.entries(diag.disclosureSources) : [];

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h1 className="text-lg font-bold m-0">{m.diagnostics.title}</h1>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" disabled={loading} onClick={() => void load()}>
            <IconRefresh size={14} /><span>{m.refresh}</span>
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleReset()}>
            {m.diagnostics.resetBtn}
          </Button>
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void handleExportSample()}>
            {m.diagnostics.exportSampleBtn}
          </Button>
        </div>
      </div>

      <div className="mb-5 border border-[var(--border)] rounded-md px-3.5 py-3 flex items-center justify-between gap-4">
        <label htmlFor="diag-enable" className="cursor-pointer">
          <div className="text-xs font-medium">{m.diagnostics.enableToggle}</div>
          <div className="text-[11px] text-[var(--secondary)] mt-0.5">{m.diagnostics.enableDesc} {m.diagnostics.exportSampleDesc}</div>
        </label>
        <Switch id="diag-enable" checked={settings.diagnostics} onChange={(v) => void handleToggle(v)} />
      </div>

      {settings.diagnostics ? (
        <Section title={m.diagnostics.rereadTitle} description={m.diagnostics.rereadDesc}>
          <form className="flex gap-2 max-w-md" onSubmit={(e) => { e.preventDefault(); if (who.trim()) setAsking(true); }}>
            <input aria-label={m.diagnostics.rereadTitle} className="flex-1 min-w-0" placeholder={m.diagnostics.rereadPlaceholder} value={who} onChange={(e) => setWho(e.target.value)} />
            <Button size="sm" variant="secondary" type="submit" disabled={busy || !who.trim()}>{m.diagnostics.rereadBtn}</Button>
          </form>
        </Section>
      ) : null}
      <ConfirmDialog open={asking} title={m.diagnostics.rereadTitle} body={`${who.trim()}：${m.diagnostics.rereadConfirm}`} confirmLabel={m.diagnostics.rereadBtn} cancelLabel={m.cancel} busy={busy} onConfirm={() => void handleRereadUser()} onCancel={() => setAsking(false)} />

      <AccuracySection settings={settings} lang={lang} onNotify={onNotify} />

      {loading && !diag ? <LoadingState label={m.loading} /> : null}
      {error && !diag ? <ErrorState message={error} retryLabel={m.retry} onRetry={() => void load()} /> : null}

      {diag ? (
        <>
          <Section title={m.diagnostics.parseSummary}>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <StatCell label={m.diagnostics.startedAt} value={formatDateTime(diag.startedAt, lang)} />
              <StatCell label={m.diagnostics.parseErrors} value={formatInt(diag.parse.errors)} />
              <StatCell label={m.diagnostics.totalMs} value={formatInt(diag.parse.totalMs)} />
              <StatCell label={m.diagnostics.maxMs} value={formatInt(diag.parse.maxMs)} />
              <StatCell label={m.diagnostics.totalBytes} value={formatBytes(diag.parse.bytes, m.unknown)} />
            </div>
          </Section>

          <Section title={m.diagnostics.sourcesTitle}>
            <div className="border border-[var(--border)] rounded-md overflow-x-auto">
              <table className="text-xs xaf-tabular">
                <thead className="bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
                  <tr>
                    <th className="px-3 py-2 font-medium">{m.diagnostics.colSource}</th>
                    <th className="px-3 py-2 font-medium">{m.diagnostics.colBatches}</th>
                    <th className="px-3 py-2 font-medium">{m.diagnostics.colUsers}</th>
                    <th className="px-3 py-2 font-medium">{m.diagnostics.colTweets}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {SOURCES.map((src) => {
                    const row = diag.sources[src];
                    return (
                      <tr key={src}>
                        <td className="px-3 py-1.5 font-mono">{src}</td>
                        <td className="px-3 py-1.5">{formatInt(row.batches)}</td>
                        <td className="px-3 py-1.5">{formatInt(row.users)}</td>
                        <td className="px-3 py-1.5">{formatInt(row.tweets)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Section>

          <Section title={m.diagnostics.opsTitle}>
            {diag.ops.length === 0 ? (
              <EmptyState label={m.diagnostics.empty} />
            ) : (
              <div className="border border-[var(--border)] rounded-md overflow-x-auto">
                <table className="text-xs xaf-tabular">
                  <thead className="bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
                    <tr>
                      <th className="px-3 py-2 font-medium">{m.diagnostics.colOp}</th>
                      <th className="px-3 py-2 font-medium">{m.diagnostics.colBatches}</th>
                      <th className="px-3 py-2 font-medium">{m.diagnostics.colUsers}</th>
                      <th className="px-3 py-2 font-medium">{m.diagnostics.colTweets}</th>
                      <th className="px-3 py-2 font-medium">{m.diagnostics.colEdges}</th>
                      <th className="px-3 py-2 font-medium">{m.diagnostics.colLastAt}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {diag.ops.map((op) => (
                      <tr key={op.op || '(empty)'}>
                        <td className="px-3 py-1.5 font-mono">{op.op || m.dash}</td>
                        <td className="px-3 py-1.5">{formatInt(op.batches)}</td>
                        <td className="px-3 py-1.5">{formatInt(op.users)}</td>
                        <td className="px-3 py-1.5">{formatInt(op.tweets)}</td>
                        <td className="px-3 py-1.5">{formatInt(op.edges)}</td>
                        <td className="px-3 py-1.5 text-[var(--secondary)]">{formatDateTime(op.lastAt, lang)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <Section title={m.diagnostics.userFieldsTitle}>
            <CoverageTable rows={diag.userFields} lang={lang} />
          </Section>

          <Section title={m.diagnostics.tweetFieldsTitle}>
            <CoverageTable rows={diag.tweetFields} lang={lang} />
          </Section>

          <Section title={m.diagnostics.disclosureTitle}>
            {disclosures.length === 0 ? (
              <EmptyState label={m.diagnostics.empty} />
            ) : (
              <div className="border border-[var(--border)] rounded-md overflow-x-auto max-w-md">
                <table className="text-xs xaf-tabular">
                  <thead className="bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
                    <tr>
                      <th className="px-3 py-2 font-medium">{m.diagnostics.colSource}</th>
                      <th className="px-3 py-2 font-medium">{m.diagnostics.colCount}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {disclosures.map(([k, v]) => (
                      <tr key={k}>
                        <td className="px-3 py-1.5 font-mono">{k}</td>
                        <td className="px-3 py-1.5">{formatInt(v)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </>
      ) : null}
    </div>
  );
}
