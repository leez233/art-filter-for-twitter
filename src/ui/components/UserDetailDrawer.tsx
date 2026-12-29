import { useCallback, useEffect, useRef, useState } from 'react';
import { useModalFocus } from './useModalFocus';
import type { UserDetail } from '@/app/api';
import { CLASSES } from '@/core/types';
import type { Classification } from '@/core/types';
import { uiApi } from '@/ui/client';
import { errorMessage } from '@/ui/hooks';
import { classLabel, getMessages, verdictByLabel } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';
import { IconClose, IconExternal } from './Icons';
import { Avatar, Button, ClassBadge, EmptyState, ErrorState, LoadingState } from './Primitives';
import { UserDetailSections } from './UserDetailSections';

export function UserDetailDrawer({
  userId,
  lang,
  onClose,
  onChanged,
  onNotify,
}: {
  userId: string | null;
  lang: Lang;
  onClose: () => void;
  onChanged?: () => void;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const m = getMessages(lang);
  const [detail, setDetail] = useState<UserDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  useModalFocus(!!userId, box);
  const [ovClass, setOvClass] = useState<Classification>('ai');
  const [ovNote, setOvNote] = useState('');

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const d = await uiApi.getUser(userId);
      setDetail(d);
      if (d) {
        setOvClass(d.override?.classification ?? d.verdict.classification);
        setOvNote(d.override?.note ?? '');
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (userId) void load();
    else setDetail(null);
  }, [userId, load]);

  useEffect(() => {
    if (!userId) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [userId, onClose]);

  if (!userId) return null;

  const runAction = async (fn: () => Promise<void>, okMsg?: string) => {
    setBusy(true);
    try {
      await fn();
      await load();
      onChanged?.();
      if (okMsg) onNotify(okMsg, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={box}
      tabIndex={-1}
      className="fixed inset-0 z-40 flex justify-end bg-black/40"
      role="dialog"
      aria-modal="true"
      aria-label={m.users.detailTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="w-full max-w-[540px] h-full bg-[var(--bg)] border-l border-[var(--border-strong)] flex flex-col overflow-hidden">
        <header className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-3 shrink-0">
          {detail ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar handle={detail.user.handle} size={34} />
              <div className="min-w-0">
                <div className="font-semibold text-sm truncate">{detail.user.name ?? detail.user.handle}</div>
                <a
                  href={`https://x.com/${encodeURIComponent(detail.user.handle)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-[var(--accent)] hover:underline"
                >
                  <span>@{detail.user.handle}</span>
                  <IconExternal size={12} />
                </a>
              </div>
            </div>
          ) : (
            <div className="font-semibold text-sm">{m.users.detailTitle}</div>
          )}
          <Button size="sm" variant="ghost" aria-label={m.close} onClick={onClose}>
            <IconClose size={16} />
          </Button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
          {loading ? <LoadingState label={m.loading} /> : null}
          {error ? <ErrorState message={error} retryLabel={m.retry} onRetry={() => void load()} /> : null}
          {!loading && !error && !detail ? <EmptyState label={m.unknown} /> : null}

          {detail ? (
            <>
              <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <ClassBadge
                    classification={detail.verdict.classification}
                    lang={lang}
                    suffix={verdictByLabel(detail.verdict.by, lang)}
                  />
                  <div className="flex items-center gap-4 text-xs xaf-tabular">
                    <span>
                      <span className="text-[var(--secondary)]">{m.users.aiScore}: </span>
                      <strong>{detail.verdict.aiScore}</strong>
                    </span>
                    <span>
                      <span className="text-[var(--secondary)]">{m.users.humanScore}: </span>
                      <strong>{detail.verdict.humanScore}</strong>
                    </span>
                    <span>
                      <span className="text-[var(--secondary)]">{m.users.coverage}: </span>
                      <strong>{Math.round(detail.verdict.coverage * 100)}%</strong>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border)]">
                  <Button size="sm" disabled={busy} onClick={() => void runAction(() => uiApi.setTrusted(detail.user.id, !detail.isTrusted), m.saved)}>
                    {detail.isTrusted ? m.users.untrustArtist : m.users.trustArtist}
                  </Button>
                  <Button size="sm" disabled={busy} onClick={() => void runAction(async () => { await uiApi.analyze(detail.user.id, 'text'); }, m.saved)}>
                    {m.users.analyzeText}
                  </Button>
                  <Button size="sm" disabled={busy} onClick={() => void runAction(async () => { await uiApi.analyze(detail.user.id, 'vision'); }, m.saved)}>
                    {m.users.analyzeVision}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void runAction(async () => { await uiApi.recompute([detail.user.id]); }, m.saved)}>
                    {m.users.recomputeSelected}
                  </Button>
                </div>

                {detail.aiTask ? (
                  <div className="text-xs text-[var(--secondary)]">
                    AI ({detail.aiTask.kind === 'vision' ? m.ai.taskKindVision : m.ai.taskKindText}):{' '}
                    <strong className="text-[var(--text)]">{m.taskStatuses[detail.aiTask.status]}</strong>
                    {detail.aiTask.error ? ` — ${detail.aiTask.error}` : ''}
                  </div>
                ) : null}

                <div className="pt-2 border-t border-[var(--border)] grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
                  <div>
                    <label htmlFor="xaf-drawer-ov-cls" className="block text-[11px] text-[var(--secondary)] mb-1">
                      {m.users.overrideClass}
                    </label>
                    <select id="xaf-drawer-ov-cls" className="w-full" value={ovClass} onChange={(e) => setOvClass(e.target.value as Classification)}>
                      {CLASSES.map((c) => <option key={c} value={c}>{classLabel(c, lang)}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="xaf-drawer-ov-note" className="block text-[11px] text-[var(--secondary)] mb-1">
                      {m.users.overrideNote}
                    </label>
                    <input id="xaf-drawer-ov-note" type="text" className="w-full" value={ovNote} onChange={(e) => setOvNote(e.target.value)} />
                  </div>
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="primary" disabled={busy} onClick={() => void runAction(() => uiApi.setOverride([detail.user.id], ovClass, ovNote), m.saved)}>
                      {m.users.applyOverride}
                    </Button>
                    {detail.override ? (
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => void runAction(() => uiApi.setOverride([detail.user.id], null), m.saved)}>
                        {m.remove}
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>

              <UserDetailSections detail={detail} lang={lang} />
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
