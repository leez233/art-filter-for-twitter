import { useCallback, useEffect, useState } from 'react';
import type { TrustedArtist, UserRow } from '@/app/api';
import type { Settings } from '@/core/settings';
import { uiApi } from '@/ui/client';
import { IconExternal } from '@/ui/components/Icons';
import { Button, ClassBadge, EmptyState, ErrorState, LoadingState, Section, Switch } from '@/ui/components/Primitives';
import { UserDetailDrawer } from '@/ui/components/UserDetailDrawer';
import { errorMessage, formatDate, formatInt } from '@/ui/hooks';
import { formatTemplate, getMessages, verdictByLabel } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';

/** 名单先只列这么多，自动加入后可能有几百人 */
const FIRST = 30;

export function TrustedPage({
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
  const [list, setList] = useState<TrustedArtist[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const [backed, setBacked] = useState<UserRow[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setList(await uiApi.listTrusted());
      const res = await uiApi.queryUsers({ evidence: 'social', sort: 'humanScore', desc: true, offset: 0, limit: 100 });
      setBacked(res.rows.filter((r) => r.trustedFollowers > 0).sort((a, b) => b.trustedFollowers - a.trustedFollowers).slice(0, FIRST));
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
      const res = await uiApi.importList({ target: 'trusted', text });
      setText('');
      await load();
      onNotify(formatTemplate(m.trusted.importDone, res), 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAuto = async (autoTrust: boolean) => {
    setBusy(true);
    try {
      await onPatch({ autoTrust });
      await load();
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (userId: string) => {
    setBusy(true);
    try {
      await uiApi.setTrusted(userId, false);
      await load();
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h1 className="text-lg font-bold mt-0 mb-1">{m.trusted.title}</h1>
      <p className="text-xs text-[var(--secondary)] mt-0 mb-4">{m.trusted.desc}</p>

      <Section title={m.trusted.addTitle}>
        <div className="space-y-4 max-w-2xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium">{m.trusted.auto}</div>
              <div className="text-xs text-[var(--secondary)] mt-0.5">{m.trusted.autoDesc}</div>
            </div>
            <Switch id="auto-trust" label={m.trusted.auto} checked={settings.autoTrust} disabled={busy} onChange={(v) => void handleAuto(v)} />
          </div>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void handleImport(); }}>
            <label htmlFor="trust-add" className="sr-only">{m.trusted.addPlaceholder}</label>
            <input id="trust-add" type="text" className="flex-1" placeholder={m.trusted.addPlaceholder} value={text} onChange={(e) => setText(e.target.value)} />
            <Button type="submit" variant="primary" disabled={busy || !text.trim()}>{m.trusted.addBtn}</Button>
          </form>
        </div>
      </Section>

      <Section title={`${m.trusted.listTitle} (${list.length})`}>
        {loading ? <LoadingState label={m.loading} /> : null}
        {error ? <ErrorState message={error} retryLabel={m.retry} onRetry={() => void load()} /> : null}
        {!loading && !error && list.length === 0 ? <EmptyState label={m.trusted.empty} /> : null}
        {!loading && !error && list.length > 0 ? (
          <div className="border border-[var(--border)] rounded-md overflow-x-auto">
            <table className="text-xs">
              <thead className="bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
                <tr>
                  <th className="px-3 py-2 font-medium">{m.trusted.colHandle}</th>
                  <th className="px-3 py-2 font-medium">{m.trusted.colSource}</th>
                  <th className="px-3 py-2 font-medium">{m.trusted.colFollowingKnown}</th>
                  <th className="px-3 py-2 font-medium">{m.trusted.colAddedAt}</th>
                  <th className="px-3 py-2 font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {(all ? list : list.slice(0, FIRST)).map((t) => (
                  <tr key={t.userId}>
                    <td className="px-3 py-2 font-medium">
                      <a
                        href={`https://x.com/${encodeURIComponent(t.handle)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                      >
                        <span>@{t.handle}</span>
                        <IconExternal size={12} />
                      </a>
                    </td>
                    <td className="px-3 py-2 text-[var(--secondary)]">{t.auto ? m.trusted.sourceAuto : t.note || m.trusted.sourceMine}</td>
                    <td className="px-3 py-2 xaf-tabular">{formatInt(t.followingKnown)}</td>
                    <td className="px-3 py-2 text-[var(--secondary)] xaf-tabular">{formatDate(t.at, lang)}</td>
                    <td className="px-3 py-2 text-right">
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => void handleRemove(t.userId)}>
                        {m.remove}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {!all && list.length > FIRST ? (
          <div className="mt-2"><Button size="sm" onClick={() => setAll(true)}>{formatTemplate(m.trusted.showAll, { n: list.length })}</Button></div>
        ) : null}
      </Section>

      <Section title={m.trusted.backedTitle} description={m.trusted.backedDesc}>
        {!loading && !error && backed.length === 0 ? <EmptyState label={m.trusted.backedEmpty} /> : null}
        {backed.length > 0 ? (
          <div className="border border-[var(--border)] rounded-md overflow-x-auto">
            <table className="text-xs">
              <thead className="bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
                <tr>
                  <th className="px-3 py-2 font-medium">{m.users.colArtist}</th>
                  <th className="px-3 py-2 font-medium">{m.trusted.colBackers}</th>
                  <th className="px-3 py-2 font-medium">{m.users.colClass}</th>
                  <th className="px-3 py-2 font-medium">{m.users.colFollowers}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {backed.map((r) => (
                  <tr key={r.id} className="hover:bg-[var(--surface-hover)]">
                    <td className="px-3 py-2">
                      <button type="button" className="text-[var(--accent)] hover:underline" onClick={() => setActiveId(r.id)}>{r.name ?? r.handle} @{r.handle}</button>
                    </td>
                    <td className="px-3 py-2 xaf-tabular font-semibold">{r.trustedFollowers}</td>
                    <td className="px-3 py-2"><ClassBadge classification={r.classification} lang={lang} suffix={verdictByLabel(r.by, lang)} /></td>
                    <td className="px-3 py-2 xaf-tabular">{formatInt(r.followers, m.dash)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Section>

      <UserDetailDrawer userId={activeId} lang={lang} onClose={() => setActiveId(null)} onChanged={() => void load()} onNotify={onNotify} />
    </div>
  );
}
