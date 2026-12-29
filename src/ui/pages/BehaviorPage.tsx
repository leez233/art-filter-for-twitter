import { useCallback, useEffect, useState } from 'react';
import type { UserRow } from '@/app/api';
import { uiApi } from '@/ui/client';
import { Avatar, Button, ClassBadge, EmptyState, ErrorState, LoadingState, Notice } from '@/ui/components/Primitives';
import { UserDetailDrawer } from '@/ui/components/UserDetailDrawer';
import { errorMessage, formatInt, formatRate } from '@/ui/hooks';
import { getMessages, verdictByLabel } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';

const PAGE_SIZE = 25;

export function BehaviorPage({
  lang,
  onNotify,
}: {
  lang: Lang;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const m = getMessages(lang);
  const [rows, setRows] = useState<UserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await uiApi.queryUsers({
        sort: 'mediaPerDay30',
        desc: true,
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
  }, [page]);

  useEffect(() => {
    void load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <h1 className="text-lg font-bold mt-0 mb-4">{m.behavior.title}</h1>

      <div className="mb-4">
        <Notice tone="info">{m.behavior.disclaimer}</Notice>
      </div>

      {loading ? <LoadingState label={m.loading} /> : null}
      {error ? <ErrorState message={error} retryLabel={m.retry} onRetry={() => void load()} /> : null}
      {!loading && !error && rows.length === 0 ? <EmptyState label={m.behavior.empty} /> : null}

      {!loading && !error && rows.length > 0 ? (
        <div className="border border-[var(--border)] rounded-md overflow-x-auto">
          <table className="text-xs">
            <thead className="bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
              <tr>
                <th className="px-3 py-2 font-medium">{m.users.colArtist}</th>
                <th className="px-3 py-2 font-medium">{m.users.colClass}</th>
                <th className="px-3 py-2 font-medium">{m.users.colRate30}</th>
                <th className="px-3 py-2 font-medium">{m.behavior.colTotalMedia}</th>
                <th className="px-3 py-2 font-medium">{m.users.colScores}</th>
                <th className="px-3 py-2 font-medium">{m.behavior.colReasons}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-[var(--surface-hover)] cursor-pointer" onClick={() => setActiveId(r.id)}>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <Avatar handle={r.handle} size={24} />
                      <div className="min-w-0">
                        <button type="button" className="block font-medium text-left truncate max-w-[160px]" onClick={(e) => { e.stopPropagation(); setActiveId(r.id); }}>{r.name ?? r.handle}</button>
                        <div className="text-[11px] text-[var(--secondary)] truncate max-w-[160px]">@{r.handle}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <ClassBadge classification={r.classification} lang={lang} suffix={verdictByLabel(r.by, lang)} />
                  </td>
                  <td className="px-3 py-2 xaf-tabular font-semibold">{formatRate(r.mediaPerDay30, m.dash)}</td>
                  <td className="px-3 py-2 xaf-tabular">{formatInt(r.media, m.dash)}</td>
                  <td className="px-3 py-2 xaf-tabular whitespace-nowrap">
                    {r.aiScore} / {r.humanScore}
                  </td>
                  <td className="px-3 py-2 text-[var(--secondary)] max-w-[260px] truncate">
                    {r.reasons.length > 0 ? r.reasons.join('；') : m.dash}
                  </td>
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
