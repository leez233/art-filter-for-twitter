import { useCallback, useEffect, useState } from 'react';
import type { BatchTarget, UserQuery, UserRow } from '@/app/api';
import { CLASSES } from '@/core/types';
import type { Classification, EvidenceSource, Verdict } from '@/core/types';
import { uiApi } from '@/ui/client';
import { IconSearch } from '@/ui/components/Icons';
import { Avatar, Button, ClassBadge, EmptyState, ErrorState, LoadingState } from '@/ui/components/Primitives';
import { BatchAnalyzeDialog } from '@/ui/components/BatchAnalyzeDialog';
import { UserDetailDrawer } from '@/ui/components/UserDetailDrawer';
import { errorMessage, formatDate, formatInt, formatRate } from '@/ui/hooks';
import { classLabel, getMessages, sourceLabel, verdictByLabel } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';

const EVIDENCE_SOURCES: readonly EvidenceSource[] = [
  'bio', 'tweet', 'disclosure', 'activity', 'platform', 'pixiv', 'social', 'process', 'history', 'dimensions', 'model', 'user',
];
const PAGE_SIZE = 25;

export function UsersPage({
  lang,
  onNotify,
}: {
  lang: Lang;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const m = getMessages(lang);
  const [search, setSearch] = useState('');
  const [classification, setClassification] = useState<Classification | 'all'>('all');
  const [evidence, setEvidence] = useState<EvidenceSource | 'all'>('all');
  const [by, setBy] = useState<Verdict['by'] | 'all'>('all');
  const [sort, setSort] = useState<NonNullable<UserQuery['sort']>>('lastSeen');
  const [desc, setDesc] = useState(true);
  const [page, setPage] = useState(0);

  const [rows, setRows] = useState<UserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchClass, setBatchClass] = useState<Classification>('ai');
  const [busy, setBusy] = useState(false);
  const [batch, setBatch] = useState<BatchTarget | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await uiApi.queryUsers({
        search: search.trim() || undefined,
        classification,
        evidence,
        by,
        sort,
        desc,
        offset: page * PAGE_SIZE,
        limit: PAGE_SIZE,
      });
      setRows(res.rows);
      setTotal(res.total);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [search, classification, evidence, by, sort, desc, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allOnPageSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggleAllOnPage = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) rows.forEach((r) => next.delete(r.id));
      else rows.forEach((r) => next.add(r.id));
      return next;
    });
  };

  const runBatch = async (fn: (ids: string[]) => Promise<void>) => {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    setBusy(true);
    try {
      await fn(ids);
      setSelected(new Set());
      await load();
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-lg font-bold m-0">{m.users.title}</h1>
        <div className="flex items-center gap-3">
          <span className="text-xs text-[var(--secondary)] xaf-tabular">{formatInt(total)} {m.users.pageInfo}</span>
          <Button size="sm" disabled={total === 0} onClick={() => setBatch({ query: { search: search.trim() || undefined, classification, evidence, by, sort, desc } })}>
            {m.batch.open}
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-2.5 mb-3 pb-3 border-b border-[var(--border)]">
        <div className="flex-1 min-w-[180px]">
          <label htmlFor="usr-search" className="sr-only">{m.users.searchPlaceholder}</label>
          <div className="relative">
            <IconSearch size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--secondary)] pointer-events-none" />
            <input
              id="usr-search"
              type="search"
              className="w-full pl-8"
              placeholder={m.users.searchPlaceholder}
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            />
          </div>
        </div>

        <div>
          <label htmlFor="usr-cls" className="block text-[11px] text-[var(--secondary)] mb-0.5">{m.users.filterClass}</label>
          <select id="usr-cls" value={classification} onChange={(e) => { setClassification(e.target.value as Classification | 'all'); setPage(0); }}>
            <option value="all">{m.all}</option>
            {CLASSES.map((c) => <option key={c} value={c}>{classLabel(c, lang)}</option>)}
          </select>
        </div>

        <div>
          <label htmlFor="usr-ev" className="block text-[11px] text-[var(--secondary)] mb-0.5">{m.users.filterEvidence}</label>
          <select id="usr-ev" value={evidence} onChange={(e) => { setEvidence(e.target.value as EvidenceSource | 'all'); setPage(0); }}>
            <option value="all">{m.all}</option>
            {EVIDENCE_SOURCES.map((s) => <option key={s} value={s}>{sourceLabel(s, lang)}</option>)}
          </select>
        </div>

        <div>
          <label htmlFor="usr-by" className="block text-[11px] text-[var(--secondary)] mb-0.5">{m.users.filterBy}</label>
          <select id="usr-by" value={by} onChange={(e) => { setBy(e.target.value as Verdict['by'] | 'all'); setPage(0); }}>
            <option value="all">{m.all}</option>
            {(['user', 'rules', 'model'] as const).map((b) => <option key={b} value={b}>{verdictByLabel(b, lang)}</option>)}
          </select>
        </div>

        <div>
          <label htmlFor="usr-sort" className="block text-[11px] text-[var(--secondary)] mb-0.5">{m.users.sortBy}</label>
          <div className="flex gap-1">
            <select id="usr-sort" value={sort} onChange={(e) => { setSort(e.target.value as NonNullable<UserQuery['sort']>); setPage(0); }}>
              <option value="lastSeen">{m.users.sortLastSeen}</option>
              <option value="aiScore">{m.users.sortAiScore}</option>
              <option value="humanScore">{m.users.sortHumanScore}</option>
              <option value="mediaPerDay30">{m.users.sortRate30}</option>
              <option value="followers">{m.users.sortFollowers}</option>
              <option value="handle">{m.users.sortHandle}</option>
            </select>
            <Button size="sm" variant="secondary" onClick={() => { setDesc((d) => !d); setPage(0); }}>
              {desc ? m.users.sortDesc : m.users.sortAsc}
            </Button>
          </div>
        </div>
      </div>

      {batch ? (
        <BatchAnalyzeDialog
          target={batch}
          lang={lang}
          onClose={() => setBatch(null)}
          onDone={(msg) => { setBatch(null); setSelected(new Set()); onNotify(msg, 'info'); void load(); }}
        />
      ) : null}

      {/* Batch Toolbar */}
      {selected.size > 0 ? (
        <div className="mb-3 px-3 py-2 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium">{m.users.selectedCount}: {selected.size}</span>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="usr-batch-cls" className="sr-only">{m.users.batchOverride}</label>
            <select id="usr-batch-cls" value={batchClass} onChange={(e) => setBatchClass(e.target.value as Classification)}>
              {CLASSES.map((c) => <option key={c} value={c}>{classLabel(c, lang)}</option>)}
            </select>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void runBatch((ids) => uiApi.setOverride(ids, batchClass))}>
              {m.users.batchOverride}
            </Button>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void runBatch((ids) => uiApi.setOverride(ids, null))}>
              {m.users.clearOverride}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void runBatch(async (ids) => { await uiApi.recompute(ids); })}>
              {m.users.recomputeSelected}
            </Button>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => setBatch({ ids: [...selected] })}>
              {m.batch.openSelected}
            </Button>
          </div>
        </div>
      ) : null}

      {loading ? <LoadingState label={m.loading} /> : null}
      {error ? <ErrorState message={error} retryLabel={m.retry} onRetry={() => void load()} /> : null}
      {!loading && !error && rows.length === 0 ? <EmptyState label={m.users.empty} /> : null}

      {!loading && !error && rows.length > 0 ? (
        <div className="border border-[var(--border)] rounded-md overflow-x-auto">
          <table className="text-xs">
            <thead className="bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
              <tr>
                <th className="px-2.5 py-2 w-8">
                  <input type="checkbox" aria-label={m.all} checked={allOnPageSelected} onChange={toggleAllOnPage} />
                </th>
                <th className="px-2.5 py-2 font-medium">{m.users.colArtist}</th>
                <th className="px-2.5 py-2 font-medium">{m.users.colClass}</th>
                <th className="px-2.5 py-2 font-medium">{m.users.colScores}</th>
                <th className="px-2.5 py-2 font-medium">{m.users.colRate30}</th>
                <th className="px-2.5 py-2 font-medium">{m.users.colFollowers}</th>
                <th className="px-2.5 py-2 font-medium">{m.users.colTrusted}</th>
                <th className="px-2.5 py-2 font-medium">{m.users.colLastSeen}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-[var(--surface-hover)] cursor-pointer" onClick={() => setActiveId(r.id)}>
                  <td className="px-2.5 py-2" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={`@${r.handle}`}
                      checked={selected.has(r.id)}
                      onChange={() => toggleOne(r.id)}
                    />
                  </td>
                  <td className="px-2.5 py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar handle={r.handle} size={26} />
                      <div className="min-w-0">
                        <button type="button" className="block font-medium text-left text-[var(--text)] truncate max-w-[180px]" onClick={(e) => { e.stopPropagation(); setActiveId(r.id); }}>{r.name ?? r.handle}</button>
                        <div className="text-[11px] text-[var(--secondary)] truncate max-w-[180px]">@{r.handle}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-2.5 py-2">
                    <ClassBadge classification={r.classification} lang={lang} suffix={verdictByLabel(r.by, lang)} />
                  </td>
                  <td className="px-2.5 py-2 xaf-tabular whitespace-nowrap">
                    <span>{r.aiScore}</span>
                    <span className="text-[var(--secondary)]"> / </span>
                    <span>{r.humanScore}</span>
                  </td>
                  <td className="px-2.5 py-2 xaf-tabular">{formatRate(r.mediaPerDay30, m.dash)}</td>
                  <td className="px-2.5 py-2 xaf-tabular">{formatInt(r.followers, m.dash)}</td>
                  <td className="px-2.5 py-2 xaf-tabular">{r.trustedFollowers}</td>
                  <td className="px-2.5 py-2 text-[var(--secondary)] xaf-tabular whitespace-nowrap">{formatDate(r.lastSeen, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {total > PAGE_SIZE ? (
        <div className="mt-3 flex items-center justify-between text-xs text-[var(--secondary)]">
          <span className="xaf-tabular">{page + 1} / {totalPages}</span>
          <div className="flex gap-2">
            <Button size="sm" disabled={page <= 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>{m.users.prevPage}</Button>
            <Button size="sm" disabled={page + 1 >= totalPages} onClick={() => setPage((p) => p + 1)}>{m.users.nextPage}</Button>
          </div>
        </div>
      ) : null}

      <UserDetailDrawer
        userId={activeId}
        lang={lang}
        onClose={() => setActiveId(null)}
        onChanged={() => void load()}
        onNotify={onNotify}
      />
    </div>
  );
}
