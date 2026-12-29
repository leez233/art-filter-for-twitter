import { useCallback, useEffect, useState } from 'react';
import type { UserQuery, UserRow } from '@/app/api';
import { TIERS, type Tier } from '@/core/discover';
import { uiApi } from '@/ui/client';
import { BatchAnalyzeDialog } from '@/ui/components/BatchAnalyzeDialog';
import { Avatar, Button, EmptyState, ErrorState, LoadingState, Notice } from '@/ui/components/Primitives';
import { UserDetailDrawer } from '@/ui/components/UserDetailDrawer';
import { errorMessage, formatInt } from '@/ui/hooks';
import { getMessages, type Lang } from '@/ui/i18n';

const PAGE_SIZE = 25;

export function DiscoverPage({ lang, onNotify }: { lang: Lang; onNotify: (msg: string, kind?: 'info' | 'error') => void }) {
  const all = getMessages(lang);
  const m = all.discover;
  const [tier, setTier] = useState<Tier | 'any'>('any');
  const [chinese, setChinese] = useState(false);
  const [nonAi, setNonAi] = useState(false);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<UserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [batch, setBatch] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await uiApi.queryUsers({ tier, chinese, nonAi, sort: 'discoverScore', desc: true, offset: page * PAGE_SIZE, limit: PAGE_SIZE });
      setRows(r.rows);
      setTotal(r.total);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [tier, chinese, nonAi, page]);
  useEffect(() => { void load(); }, [load]);

  const taste = async (r: UserRow, liked: boolean) => {
    try {
      await uiApi.setTaste(r.id, r.liked === liked ? null : liked);
      await load();
    } catch (e) {
      onNotify(errorMessage(e), 'error');
    }
  };
  const query: UserQuery = { tier, chinese, nonAi, sort: 'discoverScore', desc: true };
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h1 className="text-lg font-bold m-0">{m.title}</h1>
        <Button size="sm" disabled={total === 0} onClick={() => setBatch(true)}>{m.rate}</Button>
      </div>
      <Notice tone="info">{m.intro}</Notice>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 my-4 text-xs">
        <div className="flex gap-1.5" role="group" aria-label={m.title}>
          {(['any', ...TIERS] as const).map((x) => (
            <Button key={x} size="sm" variant={tier === x ? 'primary' : 'secondary'} aria-pressed={tier === x} onClick={() => { setTier(x); setPage(0); }}>{m.tiers[x]}</Button>
          ))}
        </div>
        <label className="inline-flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={chinese} onChange={(e) => { setChinese(e.target.checked); setPage(0); }} />{m.chinese}</label>
        <label className="inline-flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={nonAi} onChange={(e) => { setNonAi(e.target.checked); setPage(0); }} />{m.nonAi}</label>
      </div>

      {error ? <ErrorState message={error} retryLabel={all.retry} onRetry={() => void load()} /> : null}
      {loading && rows.length === 0 ? <LoadingState label={all.loading} /> : null}
      {!loading && !error && rows.length === 0 ? <EmptyState label={m.empty} /> : null}

      {rows.length > 0 ? (
        <div className="border border-[var(--border)] rounded-md divide-y divide-[var(--border)]">
          {rows.map((r) => (
            <div key={r.id} className="px-3 py-3 flex items-start gap-3 text-xs">
              <Avatar handle={r.handle} size={32} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <button type="button" className="font-semibold text-[13px] bg-transparent border-0 p-0 cursor-pointer text-[var(--text)] hover:underline" onClick={() => setActiveId(r.id)}>{r.name ?? r.handle}</button>
                  <a href={`https://x.com/${encodeURIComponent(r.handle)}/media`} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] hover:underline">@{r.handle} · {m.openMedia}</a>
                  {r.discovery?.tier ? <span className="font-medium text-[var(--accent)]">{m.tiers[r.discovery.tier]}</span> : null}
                  {r.discovery?.chinese ? <span className="text-[var(--secondary)]">{m.chineseTag}</span> : null}
                  {r.discovery && !r.discovery.nonAi ? <span className="text-[var(--secondary)]">{m.unsure}</span> : null}
                </div>
                <div className="mt-1 text-[var(--secondary)]">{r.discovery?.reasons.join(' · ')}</div>
              </div>
              <div className="shrink-0 flex items-center gap-1.5">
                <span className="text-[var(--secondary)] xaf-tabular mr-2">{formatInt(r.followers, all.dash)} {all.users.colFollowers}</span>
                <Button size="sm" variant={r.liked ? 'primary' : 'secondary'} aria-pressed={r.liked === true} onClick={() => void taste(r, true)}>{m.like}</Button>
                <Button size="sm" variant="ghost" onClick={() => void taste(r, false)}>{m.dislike}</Button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {total > PAGE_SIZE ? (
        <div className="flex items-center justify-between mt-3 text-xs">
          <Button size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>{all.users.prevPage}</Button>
          <span className="xaf-tabular text-[var(--secondary)]">{page + 1} / {pages}</span>
          <Button size="sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>{all.users.nextPage}</Button>
        </div>
      ) : null}

      {batch ? <BatchAnalyzeDialog target={{ query }} lang={lang} initialKind="vision" onClose={() => setBatch(false)} onDone={(msg) => { setBatch(false); onNotify(msg, 'info'); }} /> : null}
      <UserDetailDrawer userId={activeId} lang={lang} onClose={() => setActiveId(null)} onChanged={() => void load()} onNotify={onNotify} />
    </div>
  );
}
