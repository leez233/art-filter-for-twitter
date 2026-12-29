import { useCallback, useEffect, useState } from 'react';
import { CLASSES } from '@/core/types';
import type { Classification, Override } from '@/core/types';
import { uiApi } from '@/ui/client';
import { IconExternal } from '@/ui/components/Icons';
import { Button, ClassBadge, EmptyState, ErrorState, LoadingState, Section } from '@/ui/components/Primitives';
import { errorMessage, formatDate } from '@/ui/hooks';
import { classLabel, formatTemplate, getMessages } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';

export function ListsPage({
  lang,
  onNotify,
}: {
  lang: Lang;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const m = getMessages(lang);
  const [list, setList] = useState<Override[]>([]);
  const [filter, setFilter] = useState<Classification | 'all'>('all');
  const [target, setTarget] = useState<'ai' | 'human'>('ai');
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setList(await uiApi.listOverrides());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleImport = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      const res = await uiApi.importList({ target, text });
      setText('');
      await load();
      onNotify(formatTemplate(m.trusted.importDone, res), 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (scope: string, userId: string) => {
    setBusy(true);
    try {
      await uiApi.removeOverride(scope, userId);
      await load();
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const visible = filter === 'all' ? list : list.filter((o) => o.classification === filter);

  return (
    <div>
      <h1 className="text-lg font-bold mt-0 mb-1">{m.lists.title}</h1>
      <p className="text-xs text-[var(--secondary)] mt-0 mb-4">{m.lists.desc}</p>

      <Section title={m.lists.importTitle}>
        <div className="space-y-2.5 max-w-2xl">
          <div className="flex flex-wrap gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="list-target" checked={target === 'ai'} onChange={() => setTarget('ai')} />
              <span>{m.lists.targetAi}</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="list-target" checked={target === 'human'} onChange={() => setTarget('human')} />
              <span>{m.lists.targetHuman}</span>
            </label>
          </div>
          <label htmlFor="lists-import" className="sr-only">{m.lists.importTitle}</label>
          <textarea
            id="lists-import"
            rows={4}
            className="w-full font-mono"
            placeholder={m.lists.importPlaceholder}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div>
            <Button size="sm" variant="primary" disabled={busy || !text.trim()} onClick={() => void handleImport()}>
              {m.lists.importBtn}
            </Button>
          </div>
        </div>
      </Section>

      <Section
        title={`${m.lists.listTitle} (${visible.length})`}
        actions={
          <div className="flex items-center gap-2">
            <label htmlFor="lists-filter" className="sr-only">{m.users.filterClass}</label>
            <select id="lists-filter" value={filter} onChange={(e) => setFilter(e.target.value as Classification | 'all')}>
              <option value="all">{m.all}</option>
              {CLASSES.map((c) => <option key={c} value={c}>{classLabel(c, lang)}</option>)}
            </select>
          </div>
        }
      >
        {loading ? <LoadingState label={m.loading} /> : null}
        {error ? <ErrorState message={error} retryLabel={m.retry} onRetry={() => void load()} /> : null}
        {!loading && !error && visible.length === 0 ? <EmptyState label={m.lists.empty} /> : null}
        {!loading && !error && visible.length > 0 ? (
          <div className="border border-[var(--border)] rounded-md overflow-x-auto">
            <table className="text-xs">
              <thead className="bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
                <tr>
                  <th className="px-3 py-2 font-medium">{m.lists.colHandle}</th>
                  <th className="px-3 py-2 font-medium">{m.lists.colClass}</th>
                  <th className="px-3 py-2 font-medium">{m.lists.colScope}</th>
                  <th className="px-3 py-2 font-medium">{m.lists.colNote}</th>
                  <th className="px-3 py-2 font-medium">{m.lists.colAt}</th>
                  <th className="px-3 py-2 font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {visible.map((o) => (
                  <tr key={`${o.scope}:${o.userId}`}>
                    <td className="px-3 py-2 font-medium">
                      <a
                        href={`https://x.com/${encodeURIComponent(o.handle)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                      >
                        <span>@{o.handle}</span>
                        <IconExternal size={12} />
                      </a>
                    </td>
                    <td className="px-3 py-2"><ClassBadge classification={o.classification} lang={lang} /></td>
                    <td className="px-3 py-2 text-[var(--secondary)]">{o.scope === '?' ? m.lists.scopePending : o.scope === 'global' ? m.lists.scopeGlobal : `@${o.scope}`}</td>
                    <td className="px-3 py-2 text-[var(--secondary)]">{o.note || m.dash}</td>
                    <td className="px-3 py-2 text-[var(--secondary)] xaf-tabular">{formatDate(o.at, lang)}</td>
                    <td className="px-3 py-2 text-right">
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => void handleRemove(o.scope, o.userId)}>
                        {m.remove}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Section>
    </div>
  );
}
