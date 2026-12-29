import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BuiltinRule } from '@/app/api';
import type { Settings } from '@/core/settings';
import type { EvidenceSource } from '@/core/types';
import { isExtensionRuntime, uiApi } from '@/ui/client';
import { CustomRulesSection } from '@/ui/components/CustomRulesSection';
import { Button, EmptyState, ErrorState, LoadingState, Section, Switch } from '@/ui/components/Primitives';
import { errorMessage } from '@/ui/hooks';
import { getMessages, sourceLabel } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';

export function RulesPage({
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
  const [builtin, setBuiltin] = useState<BuiltinRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [thresholds, setThresholds] = useState(settings.thresholds);
  const [weights, setWeights] = useState<Record<string, number>>(settings.ruleWeights);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setThresholds(settings.thresholds);
    setWeights(settings.ruleWeights);
  }, [settings.thresholds, settings.ruleWeights]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setBuiltin(await uiApi.listBuiltinRules());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const grouped = useMemo(() => {
    const map = new Map<EvidenceSource, BuiltinRule[]>();
    for (const r of builtin) {
      const list = map.get(r.source) ?? [];
      list.push(r);
      map.set(r.source, list);
    }
    return Array.from(map.entries());
  }, [builtin]);

  const saveThresholds = async () => {
    setBusy(true);
    try {
      const clamp = (n: number) => Math.min(100, Math.max(10, Math.round(n)));
      await onPatch({
        thresholds: {
          suspected: clamp(thresholds.suspected),
          ai: clamp(thresholds.ai),
          human: clamp(thresholds.human),
        },
      });
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const commitWeight = async (code: string, val: number) => {
    const rounded = Math.round(val * 10) / 10;
    const next = { ...weights };
    if (rounded === 1) delete next[code];
    else next[code] = rounded;
    setWeights(next);
    try {
      await onPatch({ ruleWeights: next });
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    }
  };

  const handleRecomputeAll = async () => {
    setBusy(true);
    try {
      const n = await uiApi.recompute();
      onNotify(`${m.rules.recomputedCount}: ${n}`, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  // 权限要在点击当时申请，之前不能有别的等待
  const togglePixiv = async (on: boolean) => {
    try {
      if (on && isExtensionRuntime() && !(await chrome.permissions.request({ origins: ['https://www.pixiv.net/*'] }))) {
        onNotify(m.rules.pixivDenied, 'error');
        return;
      }
      await onPatch(on ? { pixiv: true } : { pixiv: false, pixivAuto: false });
      if (!on && isExtensionRuntime()) await chrome.permissions.remove({ origins: ['https://www.pixiv.net/*'] });
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-lg font-bold m-0">{m.rules.title}</h1>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleRecomputeAll()}>
          {m.rules.recomputeAll}
        </Button>
      </div>

      <Section title={m.rules.pixivTitle}>
        <div className="flex items-start justify-between gap-6">
          <p className="text-xs text-[var(--secondary)] m-0 max-w-2xl">{m.rules.pixivDesc}</p>
          <Switch id="pixiv" label={m.rules.pixivTitle} checked={settings.pixiv} onChange={(v) => void togglePixiv(v)} />
        </div>
        <div className="flex items-start justify-between gap-6 mt-4">
          <p className="text-xs text-[var(--secondary)] m-0 max-w-2xl">{m.rules.pixivAutoDesc}</p>
          <Switch id="pixiv-auto" label={m.rules.pixivAuto} disabled={!settings.pixiv} checked={settings.pixivAuto} onChange={(v) => void onPatch({ pixivAuto: v }).then(() => onNotify(m.saved, 'info'), (e: unknown) => onNotify(errorMessage(e), 'error'))} />
        </div>
      </Section>

      <Section title={m.rules.thresholdsTitle} description={m.rules.thresholdsHint}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl">
          <div>
            <label htmlFor="th-sus" className="block text-xs text-[var(--secondary)] mb-1">{m.rules.thresholdSuspected}</label>
            <input id="th-sus" type="number" min={10} max={100} className="w-full" value={thresholds.suspected} onChange={(e) => setThresholds({ ...thresholds, suspected: Number(e.target.value) })} />
          </div>
          <div>
            <label htmlFor="th-ai" className="block text-xs text-[var(--secondary)] mb-1">{m.rules.thresholdAi}</label>
            <input id="th-ai" type="number" min={10} max={100} className="w-full" value={thresholds.ai} onChange={(e) => setThresholds({ ...thresholds, ai: Number(e.target.value) })} />
          </div>
          <div>
            <label htmlFor="th-hum" className="block text-xs text-[var(--secondary)] mb-1">{m.rules.thresholdHuman}</label>
            <input id="th-hum" type="number" min={10} max={100} className="w-full" value={thresholds.human} onChange={(e) => setThresholds({ ...thresholds, human: Number(e.target.value) })} />
          </div>
        </div>
        <div className="mt-3">
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void saveThresholds()}>{m.save}</Button>
        </div>
      </Section>

      <CustomRulesSection
        rules={settings.customRules}
        lang={lang}
        onSaveRules={async (next) => { await onPatch({ customRules: next }); }}
        onNotify={onNotify}
      />

      <Section title={m.rules.builtinTitle} description={m.rules.builtinHint}>
        {loading ? <LoadingState label={m.loading} /> : null}
        {error ? <ErrorState message={error} retryLabel={m.retry} onRetry={() => void load()} /> : null}
        {!loading && !error && grouped.length === 0 ? <EmptyState label={m.none} /> : null}
        <div className="space-y-4">
          {grouped.map(([source, rules]) => (
            <div key={source} className="border border-[var(--border)] rounded-md overflow-hidden">
              <div className="px-3 py-1.5 bg-[var(--surface)] border-b border-[var(--border)] text-xs font-semibold">
                {sourceLabel(source, lang)}
              </div>
              <div className="divide-y divide-[var(--border)]">
                {rules.map((r) => {
                  const mult = weights[r.code] ?? 1;
                  return (
                    <div key={r.code} className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-medium text-[var(--text)]">{r.name}</span>
                          <span className="text-[11px] text-[var(--secondary)]">
                            {m.sides[r.side]} · {m.rules.defaultWeight} {r.defaultWeight}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--secondary)] mt-0.5">{r.description}</div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <label htmlFor={`rw-${r.code}`} className="sr-only">{r.name} {m.rules.multiplier}</label>
                        <input
                          id={`rw-${r.code}`}
                          type="range"
                          min={0}
                          max={3}
                          step={0.1}
                          value={mult}
                          className="w-28"
                          onChange={(e) => setWeights({ ...weights, [r.code]: Number(e.target.value) })}
                          onMouseUp={(e) => void commitWeight(r.code, Number((e.target as HTMLInputElement).value))}
                          onKeyUp={(e) => void commitWeight(r.code, Number((e.target as HTMLInputElement).value))}
                          onTouchEnd={(e) => void commitWeight(r.code, Number((e.target as HTMLInputElement).value))}
                        />
                        <span className="w-14 text-right text-xs xaf-tabular font-medium">
                          {mult === 0 ? m.off : `${mult.toFixed(1)}×`}
                        </span>
                        {mult !== 1 ? (
                          <Button size="sm" variant="ghost" onClick={() => void commitWeight(r.code, 1)}>
                            {m.rules.resetWeight}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
