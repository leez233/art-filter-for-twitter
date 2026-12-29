import { useCallback, useMemo, useRef, useState } from 'react';
import { ACCURACY_MIN_SAMPLE } from '@/app/api';
import type { AccuracyReport, AccuracyRuleCount, BuiltinRule } from '@/app/api';
import type { Settings } from '@/core/settings';
import { CLASSES } from '@/core/types';
import { uiApi } from '@/ui/client';
import { Button, ClassBadge, EmptyState, ErrorState, LoadingState, Notice, Section, StatCell } from '@/ui/components/Primitives';
import { UserDetailDrawer } from '@/ui/components/UserDetailDrawer';
import { downloadTextFile, errorMessage, formatInt } from '@/ui/hooks';
import { classLabel, formatTemplate, getMessages, verdictByLabel } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';

function resolveRuleName(
  code: string,
  builtinMap: Map<string, string>,
  customRules: Settings['customRules'],
): string | null {
  const builtin = builtinMap.get(code);
  if (builtin) return builtin;
  if (code.startsWith('custom.')) {
    const id = code.slice('custom.'.length);
    const found = customRules.find((r) => r.id === id);
    if (found?.name.trim()) return found.name.trim();
  }
  return null;
}

function RuleSummaryTable({
  title,
  description,
  rows,
  builtinMap,
  customRules,
  lang,
}: {
  title: string;
  description: string;
  rows: AccuracyRuleCount[];
  builtinMap: Map<string, string>;
  customRules: Settings['customRules'];
  lang: Lang;
}) {
  const a = getMessages(lang).diagnostics.accuracy;
  return (
    <div className="space-y-2">
      <div>
        <h4 className="text-[13px] font-semibold text-[var(--text)] m-0">{title}</h4>
        <p className="text-[11px] text-[var(--secondary)] mt-0.5 mb-0">{description}</p>
      </div>
      {rows.length === 0 ? (
        <EmptyState label={a.rulesEmpty} />
      ) : (
        <div className="border border-[var(--border)] rounded-md overflow-x-auto">
          <table className="text-xs xaf-tabular">
            <thead className="bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">{a.colRule}</th>
                <th scope="col" className="px-3 py-2 font-medium whitespace-nowrap">{a.colRuleMismatched}</th>
                <th scope="col" className="px-3 py-2 font-medium whitespace-nowrap">{a.colRuleMatched}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {rows.map((r) => {
                const name = resolveRuleName(r.code, builtinMap, customRules);
                return (
                  <tr key={r.code}>
                    <td className="px-3 py-2">
                      {name ? (
                        <div>
                          <div className="font-medium text-[var(--text)]">{name}</div>
                          <div className="font-mono text-[11px] text-[var(--secondary)]">{r.code}</div>
                        </div>
                      ) : (
                        <span className="font-mono text-[var(--text)]">{r.code}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 font-semibold">{formatInt(r.mismatched)}</td>
                    <td className="px-3 py-2 text-[var(--secondary)]">{formatInt(r.matched)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function AccuracySection({
  settings,
  lang,
  onNotify,
}: {
  settings: Settings;
  lang: Lang;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const m = getMessages(lang);
  const a = m.diagnostics.accuracy;

  const [includeImported, setIncludeImported] = useState(false);
  const [report, setReport] = useState<AccuracyReport | null>(null);
  const [builtinRules, setBuiltinRules] = useState<BuiltinRule[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [showAllMismatches, setShowAllMismatches] = useState(false);
  const [activeUserId, setActiveUserId] = useState<string | null>(null);

  const reqIdRef = useRef(0);

  const builtinMap = useMemo(() => {
    const map = new Map<string, string>();
    if (builtinRules) {
      for (const r of builtinRules) map.set(r.code, r.name);
    }
    return map;
  }, [builtinRules]);

  const runStats = useCallback(async (withImported: boolean) => {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const [nextReport, rules] = await Promise.all([
        uiApi.getAccuracyStats({ includeImported: withImported }),
        builtinRules ? Promise.resolve(builtinRules) : uiApi.listBuiltinRules().catch(() => null),
      ]);
      if (reqId !== reqIdRef.current) return;
      setReport(nextReport);
      if (rules) setBuiltinRules(rules);
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setError(errorMessage(err));
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [builtinRules]);

  const handleToggleImported = (next: boolean) => {
    setIncludeImported(next);
    if (report !== null) {
      void runStats(next);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const json = await uiApi.exportAccuracyStats({ includeImported });
      const stamp = new Date().toISOString().slice(0, 10);
      downloadTextFile(`art-filter-for-twitter-accuracy-${stamp}.json`, json);
      onNotify(m.data.exportSuccess, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setExporting(false);
    }
  };

  const focusCount = useMemo(
    () => (report ? report.mismatches.filter((item) => item.focus).length : 0),
    [report],
  );
  const visibleMismatches = useMemo(
    () => (report ? (showAllMismatches ? report.mismatches : report.mismatches.filter((item) => item.focus)) : []),
    [report, showAllMismatches],
  );

  return (
    <Section title={a.title}>
      <div className="space-y-4">
        <Notice tone="info">
          <ul className="list-disc pl-4 space-y-1 m-0">
            <li>{a.noteBias}</li>
            <li>{a.noteRulesOnly}</li>
            <li>{a.noteTrusted}</li>
            <li>{a.noteCurrent}</li>
          </ul>
        </Notice>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            variant="primary"
            disabled={loading}
            onClick={() => void runStats(includeImported)}
          >
            {loading ? a.running : report ? a.rerunBtn : a.runBtn}
          </Button>

          <label
            htmlFor="acc-include-imported"
            className="inline-flex items-center gap-1.5 text-xs text-[var(--text)] cursor-pointer select-none"
          >
            <input
              id="acc-include-imported"
              type="checkbox"
              checked={includeImported}
              disabled={loading}
              onChange={(e) => handleToggleImported(e.target.checked)}
            />
            <span>{a.includeImported}</span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={exporting || loading}
              onClick={() => void handleExport()}
            >
              {a.exportBtn}
            </Button>
            <span className="text-[11px] text-[var(--secondary)]">{a.exportNote}</span>
          </div>
        </div>

        {loading && !report ? <LoadingState label={a.running} /> : null}
        {error ? <ErrorState message={error} retryLabel={m.retry} onRetry={() => void runStats(includeImported)} /> : null}

        {report ? (
          <div className="space-y-5">
            {report.viewer === null ? <Notice tone="warning">{a.noteNoViewer}</Notice> : null}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <StatCell label={a.statTotal} value={formatInt(report.total)} />
              <StatCell label={a.statImported} value={formatInt(report.imported)} />
              <StatCell label={a.statNoProfile} value={formatInt(report.noProfile)} />
              <StatCell label={a.statPending} value={formatInt(report.pending)} />
            </div>

            {report.total === 0 ? (
              <EmptyState label={a.empty} />
            ) : (
              <>
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-[var(--text)] m-0">{a.missesTitle}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                    {report.misses.map((miss) => (
                      <StatCell
                        key={`${miss.manual}-${miss.auto}`}
                        label={`${classLabel(miss.manual, lang)} → ${classLabel(miss.auto, lang)}`}
                        value={`${formatInt(miss.count)} / ${formatInt(miss.total)}`}
                        sub={
                          miss.rate !== null
                            ? `${(miss.rate * 100).toFixed(1)}%`
                            : formatTemplate(a.sampleTooSmall, { min: ACCURACY_MIN_SAMPLE })
                        }
                      />
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text)] m-0">{a.matrixTitle}</h3>
                    <p className="text-[11px] text-[var(--secondary)] mt-0.5 mb-0">{a.matrixHint}</p>
                  </div>
                  <div className="border border-[var(--border)] rounded-md overflow-x-auto">
                    <table className="text-xs xaf-tabular">
                      <thead className="bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
                        <tr>
                          <th scope="col" className="px-2.5 py-2 font-medium whitespace-nowrap">{a.matrixCorner}</th>
                          {CLASSES.map((col) => (
                            <th key={col} scope="col" className="px-2.5 py-2 font-medium whitespace-nowrap">
                              {classLabel(col, lang)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {CLASSES.map((row) => (
                          <tr key={row}>
                            <th
                              scope="row"
                              className="px-2.5 py-1.5 font-medium whitespace-nowrap bg-[var(--surface)] text-[var(--text)] border-r border-[var(--border)]"
                            >
                              {classLabel(row, lang)}
                            </th>
                            {CLASSES.map((col) => {
                              const val = report.matrix[row]?.[col] ?? 0;
                              const isDiag = row === col;
                              return (
                                <td
                                  key={col}
                                  className={
                                    isDiag
                                      ? 'px-2.5 py-1.5 font-semibold bg-[var(--accent-subtle)] text-[var(--text)] border border-[var(--border-strong)] whitespace-nowrap'
                                      : val > 0
                                        ? 'px-2.5 py-1.5 font-medium text-[var(--text)] whitespace-nowrap'
                                        : 'px-2.5 py-1.5 text-[var(--secondary)] opacity-60 whitespace-nowrap'
                                  }
                                >
                                  {isDiag ? (
                                    <>
                                      <span aria-hidden="true" className="mr-1 text-[10px]">✓</span>
                                      <span>{formatInt(val)}</span>
                                      <span className="sr-only"> ({a.matrixMatchLabel})</span>
                                    </>
                                  ) : (
                                    <>
                                      <span>{formatInt(val)}</span>
                                      {val > 0 ? <span className="sr-only"> ({a.matrixDiffLabel})</span> : null}
                                    </>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--text)] m-0">{a.mismatchesTitle}</h3>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant={!showAllMismatches ? 'primary' : 'secondary'}
                        aria-pressed={!showAllMismatches}
                        onClick={() => setShowAllMismatches(false)}
                      >
                        {formatTemplate(a.mismatchesFocusOnly, { n: formatInt(focusCount) })}
                      </Button>
                      <Button
                        size="sm"
                        variant={showAllMismatches ? 'primary' : 'secondary'}
                        aria-pressed={showAllMismatches}
                        onClick={() => setShowAllMismatches(true)}
                      >
                        {formatTemplate(a.mismatchesShowAll, { n: formatInt(report.mismatches.length) })}
                      </Button>
                    </div>
                  </div>

                  {report.mismatchTotal > report.mismatches.length ? (
                    <p className="text-[11px] text-[var(--secondary)] m-0">
                      {formatTemplate(a.mismatchesTruncated, {
                        total: formatInt(report.mismatchTotal),
                        shown: formatInt(report.mismatches.length),
                      })}
                    </p>
                  ) : null}

                  {visibleMismatches.length === 0 ? (
                    <EmptyState
                      label={
                        !showAllMismatches && report.mismatches.length > 0
                          ? formatTemplate(a.mismatchesEmptyFocusHint, { n: formatInt(report.mismatches.length) })
                          : a.mismatchesEmpty
                      }
                    />
                  ) : (
                    <div className="border border-[var(--border)] rounded-md overflow-x-auto">
                      <table className="text-xs">
                        <thead className="bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
                          <tr>
                            <th scope="col" className="px-2.5 py-2 font-medium">{a.colUser}</th>
                            <th scope="col" className="px-2.5 py-2 font-medium">{a.colTransition}</th>
                            <th scope="col" className="px-2.5 py-2 font-medium whitespace-nowrap">{a.colScores}</th>
                            <th scope="col" className="px-2.5 py-2 font-medium whitespace-nowrap">{a.colCoverage}</th>
                            <th scope="col" className="px-2.5 py-2 font-medium">{a.colRules}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {visibleMismatches.map((item) => (
                            <tr
                              key={item.userId}
                              tabIndex={0}
                              role="button"
                              aria-label={formatTemplate(a.openUserDetail, { handle: item.handle })}
                              className="hover:bg-[var(--surface-hover)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent)] focus-visible:outline-offset-[-2px]"
                              onClick={() => setActiveUserId(item.userId)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setActiveUserId(item.userId);
                                }
                              }}
                            >
                              <td className="px-2.5 py-2">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-medium text-[var(--text)]">@{item.handle}</span>
                                  {item.imported ? (
                                    <span className="rounded border border-[var(--border-strong)] bg-[var(--surface)] px-1 py-0.25 text-[10px] text-[var(--secondary)]">
                                      {a.importedTag}
                                    </span>
                                  ) : null}
                                </div>
                                {item.name ? (
                                  <div className="text-[11px] text-[var(--secondary)] truncate max-w-[180px]">{item.name}</div>
                                ) : null}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <ClassBadge classification={item.manual} lang={lang} />
                                  <span aria-hidden="true" className="text-[var(--secondary)]">→</span>
                                  <ClassBadge
                                    classification={item.auto}
                                    lang={lang}
                                    suffix={verdictByLabel(item.by, lang)}
                                  />
                                </div>
                              </td>
                              <td className="px-2.5 py-2 xaf-tabular whitespace-nowrap">
                                <span>{item.aiScore}</span>
                                <span className="text-[var(--secondary)]"> / </span>
                                <span>{item.humanScore}</span>
                              </td>
                              <td className="px-2.5 py-2 xaf-tabular whitespace-nowrap">
                                {Math.round(item.coverage * 100)}%
                              </td>
                              <td className="px-2.5 py-2">
                                {item.codes.length === 0 ? (
                                  <span className="text-[var(--secondary)]">{m.dash}</span>
                                ) : (
                                  <div className="flex flex-wrap gap-1">
                                    {item.codes.map((code) => {
                                      const name = resolveRuleName(code, builtinMap, settings.customRules);
                                      return (
                                        <span
                                          key={code}
                                          title={code}
                                          className="inline-block rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px]"
                                        >
                                          {name ?? <span className="font-mono">{code}</span>}
                                        </span>
                                      );
                                    })}
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-[var(--text)] m-0">{a.rulesTitle}</h3>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <RuleSummaryTable
                      title={a.rulesHumanAsAiTitle}
                      description={a.rulesHumanAsAiDesc}
                      rows={report.rules.humanAsAi}
                      builtinMap={builtinMap}
                      customRules={settings.customRules}
                      lang={lang}
                    />
                    <RuleSummaryTable
                      title={a.rulesAiAsHumanTitle}
                      description={a.rulesAiAsHumanDesc}
                      rows={report.rules.aiAsHuman}
                      builtinMap={builtinMap}
                      customRules={settings.customRules}
                      lang={lang}
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        ) : null}
      </div>

      <UserDetailDrawer
        userId={activeUserId}
        lang={lang}
        onClose={() => setActiveUserId(null)}
        onChanged={() => {
          if (report) void runStats(includeImported);
        }}
        onNotify={onNotify}
      />
    </Section>
  );
}
