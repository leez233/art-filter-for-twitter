import { useEffect, useState } from 'react';
import type { Settings } from '@/core/settings';
import { uiApi } from '@/ui/client';
import { ConfirmDialog } from '@/ui/components/ConfirmDialog';
import { Button, Notice, Section } from '@/ui/components/Primitives';
import { downloadTextFile, errorMessage } from '@/ui/hooks';
import { formatTemplate, getMessages } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';

export function DataPage({
  settings,
  lang,
  onPatch,
  onNotify,
  onReload,
}: {
  settings: Settings;
  lang: Lang;
  onPatch: (p: Partial<Settings>) => Promise<Settings>;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
  /** 导入会连设置一起换，页面上的旧设置要重读，否则下次改动会把它写回去 */
  onReload: () => Promise<void>;
}) {
  const m = getMessages(lang);
  const [includeTweets, setIncludeTweets] = useState(false);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importJson, setImportJson] = useState('');
  const [retentionDays, setRetentionDays] = useState(settings.retentionDays);
  const [maxUsers, setMaxUsers] = useState(settings.maxUsers);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setRetentionDays(settings.retentionDays);
    setMaxUsers(settings.maxUsers);
  }, [settings.retentionDays, settings.maxUsers]);

  const handleExport = async () => {
    setBusy(true);
    try {
      const json = await uiApi.exportData({ includeTweets });
      const stamp = new Date().toISOString().slice(0, 10);
      downloadTextFile(`art-filter-for-twitter-backup-${stamp}.json`, json);
      onNotify(m.data.exportSuccess, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    try {
      setImportJson(await file.text());
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    }
  };

  const runImport = async (mode: 'merge' | 'replace') => {
    if (!importJson.trim()) return;
    setBusy(true);
    try {
      const res = await uiApi.importData(importJson, mode);
      setImportJson('');
      setConfirmReplace(false);
      await onReload();
      onNotify(formatTemplate(m.trusted.importDone, res), 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleImportClick = () => {
    if (!importJson.trim()) return;
    if (importMode === 'replace') {
      setConfirmReplace(true);
    } else {
      void runImport('merge');
    }
  };

  const handleSaveRetention = async () => {
    setBusy(true);
    try {
      await onPatch({
        retentionDays: Math.min(3650, Math.max(7, Math.round(retentionDays))),
        maxUsers: Math.min(200000, Math.max(500, Math.round(maxUsers))),
      });
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCleanup = async () => {
    setBusy(true);
    try {
      const res = await uiApi.cleanup();
      onNotify(formatTemplate(m.data.cleanupDone, { users: res.removedUsers, tweets: res.removedTweets }), 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleWipe = async () => {
    setBusy(true);
    try {
      await uiApi.wipe();
      setConfirmWipe(false);
      onNotify(m.data.wipeDone, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h1 className="text-lg font-bold mt-0 mb-4">{m.data.title}</h1>

      <Section title={m.data.exportTitle}>
        <div className="space-y-3">
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={includeTweets} onChange={(e) => setIncludeTweets(e.target.checked)} />
            <span>{m.data.includeTweets}</span>
          </label>
          <div>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void handleExport()}>
              {m.data.exportBtn}
            </Button>
          </div>
        </div>
      </Section>

      <Section title={m.data.importTitle}>
        <div className="space-y-3 max-w-2xl">
          <div className="flex flex-col gap-1.5 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="radio" name="imp-mode" checked={importMode === 'merge'} onChange={() => setImportMode('merge')} />
              <span>{m.data.importModeMerge}</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="radio" name="imp-mode" checked={importMode === 'replace'} onChange={() => setImportMode('replace')} />
              <span>{m.data.importModeReplace}</span>
            </label>
          </div>

          <div>
            <label htmlFor="data-imp-file" className="block text-xs text-[var(--secondary)] mb-1">{m.data.chooseFile}</label>
            <input
              id="data-imp-file"
              type="file"
              accept=".json,application/json"
              className="text-xs"
              onChange={(e) => void handleFileChange(e.target.files?.[0])}
            />
          </div>

          <div>
            <label htmlFor="data-imp-json" className="block text-xs text-[var(--secondary)] mb-1">{m.data.orPaste}</label>
            <textarea
              id="data-imp-json"
              rows={4}
              className="w-full font-mono"
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
            />
          </div>

          <div>
            <Button
              size="sm"
              variant={importMode === 'replace' ? 'danger' : 'primary'}
              disabled={busy || !importJson.trim()}
              onClick={handleImportClick}
            >
              {m.data.importBtn}
            </Button>
          </div>
        </div>
      </Section>

      <Section title={m.data.retentionTitle}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-lg mb-3">
          <div>
            <label htmlFor="ret-days" className="block text-xs text-[var(--secondary)] mb-1">{m.data.retentionDays}</label>
            <input id="ret-days" type="number" min={7} max={3650} className="w-full" value={retentionDays} onChange={(e) => setRetentionDays(Number(e.target.value))} />
          </div>
          <div>
            <label htmlFor="ret-max" className="block text-xs text-[var(--secondary)] mb-1">{m.data.maxUsers}</label>
            <input id="ret-max" type="number" min={500} max={200000} className="w-full" value={maxUsers} onChange={(e) => setMaxUsers(Number(e.target.value))} />
          </div>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void handleSaveRetention()}>{m.save}</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleCleanup()}>{m.data.cleanupBtn}</Button>
        </div>
      </Section>

      <Section title={m.data.dangerTitle}>
        <div className="space-y-3 max-w-2xl">
          <Notice tone="danger">{m.data.wipeDesc}</Notice>
          <div>
            <Button size="sm" variant="danger" disabled={busy} onClick={() => setConfirmWipe(true)}>
              {m.data.wipeBtn}
            </Button>
          </div>
        </div>
      </Section>

      <ConfirmDialog
        open={confirmReplace}
        title={m.data.replaceConfirmTitle}
        body={m.data.replaceConfirmBody}
        confirmLabel={m.confirm}
        cancelLabel={m.cancel}
        busy={busy}
        onConfirm={() => void runImport('replace')}
        onCancel={() => setConfirmReplace(false)}
      />

      <ConfirmDialog
        open={confirmWipe}
        title={m.data.wipeConfirmTitle}
        body={m.data.wipeConfirmBody}
        confirmLabel={m.confirm}
        cancelLabel={m.cancel}
        busy={busy}
        onConfirm={() => void handleWipe()}
        onCancel={() => setConfirmWipe(false)}
      />
    </div>
  );
}
