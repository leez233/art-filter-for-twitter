import { useCallback, useEffect, useState } from 'react';
import type { Overview, PageStats } from '@/app/api';
import { isExtensionRuntime, uiApi } from './client';
import { IconPause, IconPlay, IconSettings } from './components/Icons';
import { Button, ErrorState, LoadingState, Switch, ToastBar } from './components/Primitives';
import { LimitBar } from '@/ui/components/LimitBar';
import { errorMessage, formatInt, formatTime, useSettings, useTheme, useToast } from './hooks';
import { getMessages } from './i18n';

export function PopupApp() {
  const { settings, loading: settingsLoading, error: settingsError, reload: reloadSettings, patch } = useSettings();
  const { toast, show } = useToast();
  const [pageStats, setPageStats] = useState<PageStats | null | undefined>(undefined);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const lang = settings?.language ?? 'zh-CN';
  const m = getMessages(lang);
  useTheme(settings?.theme ?? 'system');

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const loadStats = useCallback(async () => {
    setDataError(null);
    try {
      const [ps, ov] = await Promise.all([uiApi.getPageStats(), uiApi.getOverview()]);
      setPageStats(ps);
      setOverview(ov);
    } catch (err) {
      setDataError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const now = Date.now();
  const isPaused = settings ? settings.pausedUntil > now : false;

  const toggleEnabled = async (enabled: boolean) => {
    setBusy(true);
    try {
      await patch({ enabled });
      show(m.saved, 'info');
    } catch (err) {
      show(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const togglePause = async () => {
    if (!settings) return;
    setBusy(true);
    try {
      await patch({ pausedUntil: isPaused ? 0 : Date.now() + 3_600_000 });
      show(m.saved, 'info');
    } catch (err) {
      show(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const openOptions = () => {
    if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.openOptionsPage === 'function') {
      void chrome.runtime.openOptionsPage();
    } else {
      window.open('../options/index.html', '_blank', 'noopener,noreferrer');
    }
  };

  if (settingsLoading && !settings) {
    return (
      <div className="xaf-popup p-4">
        <LoadingState label={m.loading} />
      </div>
    );
  }

  if (settingsError && !settings) {
    return (
      <div className="xaf-popup p-4">
        <ErrorState message={settingsError} retryLabel={m.retry} onRetry={() => void reloadSettings()} />
      </div>
    );
  }

  const queueTotal = overview ? overview.queue.queued + overview.queue.running : null;
  const statusText = !settings?.enabled
    ? m.popup.statusDisabled
    : isPaused
      ? `${m.popup.statusPaused} ${formatTime(settings.pausedUntil, lang)}`
      : m.popup.statusActive;

  return (
    <div className="xaf-popup flex flex-col">
      {!isExtensionRuntime() ? (
        <div className="px-3.5 py-1.5 text-[11px] bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
          {m.previewNotice}
        </div>
      ) : null}

      {/* Header + Master Switch */}
      <header className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-3">
        <div>
          <div className="text-sm font-bold leading-tight">{m.appName}</div>
          <div className="text-[11px] text-[var(--secondary)] mt-0.5">{statusText}</div>
        </div>
        {settings ? (
          <Switch
            id="popup-master-switch"
            checked={settings.enabled}
            disabled={busy}
            label={m.popup.masterSwitch}
            onChange={(v) => void toggleEnabled(v)}
          />
        ) : null}
      </header>

      {/* Pause / Resume */}
      {settings ? (
        <div className="px-4 py-2.5 border-b border-[var(--border)] flex items-center justify-between gap-2">
          <span className="text-xs text-[var(--secondary)]">{m.popup.masterSwitch}</span>
          <Button
            size="sm"
            variant={isPaused ? 'primary' : 'secondary'}
            disabled={busy || !settings.enabled}
            onClick={() => void togglePause()}
          >
            {isPaused ? <IconPlay size={12} /> : <IconPause size={12} />}
            <span>{isPaused ? m.popup.resume : m.popup.pause1h}</span>
          </Button>
        </div>
      ) : null}

      {/* Current Page Stats */}
      <section className="px-4 py-3 border-b border-[var(--border)]">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--secondary)] mb-2">
          {m.popup.currentPage}
        </div>
        {dataError ? (
          <ErrorState message={dataError} retryLabel={m.retry} onRetry={() => void loadStats()} />
        ) : pageStats === undefined ? (
          <div className="text-xs text-[var(--secondary)]">{m.loading}</div>
        ) : pageStats === null ? (
          <div className="text-xs text-[var(--secondary)] py-1">{m.popup.notXPage}</div>
        ) : (
          <div className="grid grid-cols-3 gap-2 xaf-tabular">
            <div className="rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2">
              <div className="text-[11px] text-[var(--secondary)]">{m.popup.scanned}</div>
              <div className="text-base font-semibold mt-0.5">{formatInt(pageStats.scanned)}</div>
            </div>
            <div className="rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2">
              <div className="text-[11px] text-[var(--secondary)]">{m.popup.marked}</div>
              <div className="text-base font-semibold mt-0.5">{formatInt(pageStats.marked)}</div>
            </div>
            <div className="rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2">
              <div className="text-[11px] text-[var(--secondary)]">{m.popup.hidden}</div>
              <div className="text-base font-semibold mt-0.5">{formatInt(pageStats.hidden)}</div>
            </div>
          </div>
        )}
      </section>

      {/* AI Today & Queue */}
      <section className="px-4 py-3 border-b border-[var(--border)] space-y-2 text-xs xaf-tabular">
        {overview && settings?.ai.mode !== 'off' ? <LimitBar used={overview.aiToday.requests} limit={overview.aiToday.limit} lang={lang} /> : null}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[var(--secondary)]">{m.popup.queueLength}</span>
          <span className="font-medium">
            {overview ? (
              <>
                {formatInt(queueTotal)}
                {overview.queue.running > 0 ? ` (${overview.queue.running} ${m.popup.runningCount})` : ''}
                {overview.queue.failed > 0 ? ` · ${overview.queue.failed} ${m.popup.failedCount}` : ''}
              </>
            ) : (
              m.dash
            )}
          </span>
        </div>
      </section>

      {/* Footer */}
      <footer className="px-4 py-3 flex justify-end">
        <Button size="sm" variant="secondary" className="w-full" onClick={openOptions}>
          <IconSettings size={14} />
          <span>{m.popup.openSettings}</span>
        </Button>
      </footer>

      <ToastBar toast={toast} />
    </div>
  );
}
