import { useEffect, useState } from 'react';
import { WIRE_NAME, wireOf, type Wire } from '@/ai/formats';
import type { AiProfile } from '@/core/settings';
import { uiApi } from '@/ui/client';
import { errorMessage } from '@/ui/hooks';
import { getMessages } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';
import { requestAiHostPermission } from '@/ui/permissions';
import { Button, Notice } from './Primitives';

export function AiProfileEditor({
  profile,
  lang,
  onSave,
  onDelete,
  onCancel,
  onNotify,
}: {
  profile: AiProfile;
  lang: Lang;
  onSave: (next: AiProfile) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  onCancel: () => void;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const m = getMessages(lang);
  const [draft, setDraft] = useState<AiProfile>(profile);
  const [tempStr, setTempStr] = useState(profile.temperature === null ? '' : String(profile.temperature));
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; ms: number } | null>(null);
  const [permError, setPermError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDraft(profile);
    setTempStr(profile.temperature === null ? '' : String(profile.temperature));
    setKeyInput('');
    setModels([]);
    setTestResult(null);
    setPermError(null);
    let active = true;
    void uiApi
      .hasApiKey(profile.id)
      .then((ok) => {
        if (active) setHasKey(ok);
      })
      .catch(() => {
        if (active) setHasKey(false);
      });
    return () => {
      active = false;
    };
  }, [profile]);

  const buildSanitized = (): AiProfile => {
    const parsedTemp = tempStr.trim() === '' ? null : Number(tempStr);
    const temperature =
      parsedTemp !== null && Number.isFinite(parsedTemp)
        ? Math.min(2, Math.max(0, parsedTemp))
        : null;
    return {
      ...draft,
      name: draft.name.trim() || profile.id,
      baseUrl: draft.baseUrl.trim(),
      model: draft.model.trim(),
      temperature,
      maxTokens: Math.min(32000, Math.max(64, Math.round(draft.maxTokens))),
      timeoutSec: Math.min(300, Math.max(5, Math.round(draft.timeoutSec))),
      concurrency: Math.min(8, Math.max(1, Math.round(draft.concurrency))),
      retries: Math.min(5, Math.max(0, Math.round(draft.retries))),
      dailyRequests: Math.min(100000, Math.max(0, Math.round(draft.dailyRequests))),
      dailyTokens: Math.max(0, Math.round(draft.dailyTokens)),
    };
  };

  const ensurePermAndSave = async (): Promise<AiProfile | null> => {
    setPermError(null);
    // Request host permission directly in the click handler before other awaits
    const perm = await requestAiHostPermission(draft.baseUrl);
    if (!perm.ok) {
      const msg = perm.reason === 'invalid_url' ? m.ai.permInvalidUrl : m.ai.permDenied;
      setPermError(msg);
      onNotify(msg, 'error');
      return null;
    }
    const clean = buildSanitized();
    await onSave(clean);
    if (keyInput.trim()) {
      await uiApi.setApiKey(clean.id, keyInput.trim());
      setKeyInput('');
      setHasKey(true);
    }
    return clean;
  };

  const handleSave = async () => {
    setBusy(true);
    try {
      const saved = await ensurePermAndSave();
      if (saved) onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setBusy(true);
    setTestResult(null);
    try {
      const saved = await ensurePermAndSave();
      if (!saved) return;
      const res = await uiApi.testAiProfile(saved.id);
      setTestResult(res);
      onNotify(res.message, res.ok ? 'info' : 'error');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleFetchModels = async () => {
    setBusy(true);
    try {
      const saved = await ensurePermAndSave();
      if (!saved) return;
      const list = await uiApi.listModels(saved.id);
      setModels(list);
      onNotify(`${m.ai.modelsFetched} (${list.length})`, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveKeyOnly = async () => {
    if (!keyInput.trim()) return;
    setBusy(true);
    try {
      await uiApi.setApiKey(draft.id, keyInput.trim());
      setKeyInput('');
      setHasKey(true);
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleClearKey = async () => {
    setBusy(true);
    try {
      await uiApi.setApiKey(draft.id, null);
      setHasKey(false);
      setKeyInput('');
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const num = (v: string, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };

  return (
    <div className="border border-[var(--border-strong)] rounded-md p-4 bg-[var(--surface)] space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold m-0">{m.ai.editProfile}</h3>
        <span className="text-[11px] font-mono text-[var(--secondary)]">{draft.id}</span>
      </div>

      {permError ? <Notice tone="danger">{permError}</Notice> : null}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label htmlFor="ai-prof-name" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.profileName}</label>
          <input id="ai-prof-name" type="text" maxLength={60} className="w-full" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </div>
        <div>
          <label htmlFor="ai-prof-url" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.baseUrl}</label>
          <input id="ai-prof-url" type="url" maxLength={300} placeholder="https://api.openai.com/v1" className="w-full" value={draft.baseUrl} onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })} />
          <div className="text-[11px] text-[var(--secondary)] mt-0.5">{m.ai.baseUrlHint}</div>
        </div>

        <div>
          <label htmlFor="ai-prof-format" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.apiFormat}</label>
          <select id="ai-prof-format" className="w-full" value={draft.apiFormat} onChange={(e) => setDraft({ ...draft, apiFormat: e.target.value as AiProfile['apiFormat'] })}>
            <option value="auto">{m.ai.apiFormatAuto}（{WIRE_NAME[wireOf({ baseUrl: draft.baseUrl })]}）</option>
            {(Object.keys(WIRE_NAME) as Wire[]).map((w) => <option key={w} value={w}>{WIRE_NAME[w]}</option>)}
          </select>
        </div>

        <div>
          <label htmlFor="ai-prof-key" className="block text-xs text-[var(--secondary)] mb-1">
            {m.ai.apiKey} ({hasKey === null ? m.loading : hasKey ? m.ai.apiKeySet : m.ai.apiKeyUnset})
          </label>
          <div className="flex gap-1.5">
            <input
              id="ai-prof-key"
              type="password"
              autoComplete="off"
              className="flex-1"
              placeholder={m.ai.apiKeyPlaceholder}
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
            />
            <Button size="sm" disabled={busy || !keyInput.trim()} onClick={() => void handleSaveKeyOnly()}>{m.ai.saveKey}</Button>
            {hasKey ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => void handleClearKey()}>{m.ai.clearKey}</Button> : null}
          </div>
        </div>

        <div>
          <label htmlFor="ai-prof-key-storage" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.keyStorage}</label>
          <select id="ai-prof-key-storage" className="w-full" value={draft.keyStorage} onChange={(e) => setDraft({ ...draft, keyStorage: e.target.value as AiProfile['keyStorage'] })}>
            <option value="session">{m.ai.keyStorageSession}</option>
            <option value="local">{m.ai.keyStorageLocal}</option>
          </select>
        </div>

        <div className="md:col-span-2">
          <label htmlFor="ai-prof-model" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.model}</label>
          <div className="flex gap-2">
            <input id="ai-prof-model" type="text" maxLength={120} className="flex-1" value={draft.model} onChange={(e) => setDraft({ ...draft, model: e.target.value })} />
            <Button size="sm" disabled={busy} onClick={() => void handleFetchModels()}>{m.ai.fetchModels}</Button>
          </div>
          {models.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {models.map((mdl) => (
                <button
                  key={mdl}
                  type="button"
                  onClick={() => setDraft({ ...draft, model: mdl })}
                  className="text-xs px-2 py-0.5 rounded border border-[var(--border-strong)] bg-[var(--bg)] hover:border-[var(--accent)] cursor-pointer"
                >
                  {mdl}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div>
          <label htmlFor="ai-prof-conc" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.concurrency}</label>
          <input id="ai-prof-conc" type="number" min={1} max={8} className="w-full" value={draft.concurrency} onChange={(e) => setDraft({ ...draft, concurrency: num(e.target.value, draft.concurrency) })} />
          <div className="text-[11px] text-[var(--secondary)] mt-0.5">{m.ai.concurrencyHint}</div>
        </div>
      </div>

      {draft.keyStorage === 'local' ? <Notice tone="warning">{m.ai.keyStorageLocalWarn}</Notice> : null}

      <details>
        <summary className="text-xs text-[var(--secondary)] cursor-pointer select-none">{m.ai.advanced}</summary>
        <div className="space-y-4 pt-3">
        <div className="flex flex-wrap gap-5">
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={draft.vision} onChange={(e) => setDraft({ ...draft, vision: e.target.checked })} />
            <span>{m.ai.vision}</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={draft.structuredOutput} onChange={(e) => setDraft({ ...draft, structuredOutput: e.target.checked })} />
            <span>{m.ai.structuredOutput}</span>
          </label>
        </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div>
          <label htmlFor="ai-prof-temp" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.temperature}</label>
          <input id="ai-prof-temp" type="number" step="0.1" min={0} max={2} className="w-full" value={tempStr} onChange={(e) => setTempStr(e.target.value)} />
        </div>
        <div>
          <label htmlFor="ai-prof-maxtok" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.maxTokens}</label>
          <input id="ai-prof-maxtok" type="number" min={64} max={32000} className="w-full" value={draft.maxTokens} onChange={(e) => setDraft({ ...draft, maxTokens: num(e.target.value, draft.maxTokens) })} />
        </div>
        <div>
          <label htmlFor="ai-prof-timeout" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.timeoutSec}</label>
          <input id="ai-prof-timeout" type="number" min={5} max={300} className="w-full" value={draft.timeoutSec} onChange={(e) => setDraft({ ...draft, timeoutSec: num(e.target.value, draft.timeoutSec) })} />
        </div>
        <div>
          <label htmlFor="ai-prof-retries" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.retries}</label>
          <input id="ai-prof-retries" type="number" min={0} max={5} className="w-full" value={draft.retries} onChange={(e) => setDraft({ ...draft, retries: num(e.target.value, draft.retries) })} />
        </div>
        <div>
          <label htmlFor="ai-prof-dreq" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.dailyRequests}</label>
          <input id="ai-prof-dreq" type="number" min={0} max={100000} className="w-full" value={draft.dailyRequests} onChange={(e) => setDraft({ ...draft, dailyRequests: num(e.target.value, draft.dailyRequests) })} />
        </div>
        <div>
          <label htmlFor="ai-prof-dtok" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.dailyTokens}</label>
          <input id="ai-prof-dtok" type="number" min={0} className="w-full" value={draft.dailyTokens} onChange={(e) => setDraft({ ...draft, dailyTokens: num(e.target.value, draft.dailyTokens) })} />
        </div>
      </div>

      <div>
        <label htmlFor="ai-prof-prompt" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.systemPrompt}</label>
        <textarea id="ai-prof-prompt" rows={3} maxLength={8000} className="w-full" value={draft.systemPrompt} onChange={(e) => setDraft({ ...draft, systemPrompt: e.target.value })} />
      </div>
        </div>
      </details>

      {testResult ? (
        <Notice tone={testResult.ok ? 'info' : 'danger'}>
          {testResult.message} ({testResult.ms} ms)
        </Notice>
      ) : null}

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
        <div className="flex gap-2">
          <Button variant="primary" disabled={busy} onClick={() => void handleSave()}>{m.ai.saveProfile}</Button>
          <Button variant="secondary" disabled={busy} onClick={() => void handleTest()}>
            {busy ? m.ai.testing : m.ai.testConnection}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={onCancel}>{m.cancel}</Button>
        </div>
        {onDelete ? (
          <Button variant="danger" size="sm" disabled={busy} onClick={() => void onDelete(draft.id)}>
            {m.delete}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
