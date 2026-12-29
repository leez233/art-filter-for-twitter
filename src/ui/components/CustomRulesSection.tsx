import { useState } from 'react';
import type { CustomRule } from '@/core/settings';
import { uiApi } from '@/ui/client';
import { Button, EmptyState, Section, Switch } from '@/ui/components/Primitives';
import { errorMessage } from '@/ui/hooks';
import { getMessages } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';

const EMPTY_RULE = (): CustomRule => ({
  id: `custom-${Date.now()}`,
  name: '',
  pattern: '',
  isRegex: false,
  target: 'bio',
  side: 'ai',
  weight: 50,
  enabled: true,
});

export function CustomRulesSection({
  rules,
  lang,
  onSaveRules,
  onNotify,
}: {
  rules: CustomRule[];
  lang: Lang;
  onSaveRules: (next: CustomRule[]) => Promise<void>;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const m = getMessages(lang);
  const [editing, setEditing] = useState<CustomRule | null>(null);
  const [testSample, setTestSample] = useState('');
  const [testRes, setTestRes] = useState<{ matched: string | null; error: string | null } | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.pattern.trim()) {
      onNotify(m.rules.invalidPattern, 'error');
      return;
    }
    setBusy(true);
    try {
      const clean: CustomRule = {
        ...editing,
        name: editing.name.trim() || editing.pattern.trim().slice(0, 40),
        pattern: editing.pattern.trim(),
        weight: Math.min(100, Math.max(0, Math.round(editing.weight))),
      };
      const exists = rules.some((r) => r.id === clean.id);
      const next = exists ? rules.map((r) => (r.id === clean.id ? clean : r)) : [...rules, clean];
      await onSaveRules(next);
      setEditing(null);
      setTestRes(null);
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (id: string, enabled: boolean) => {
    try {
      await onSaveRules(rules.map((r) => (r.id === id ? { ...r, enabled } : r)));
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await onSaveRules(rules.filter((r) => r.id !== id));
      if (editing?.id === id) setEditing(null);
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    }
  };

  const handleTest = async () => {
    if (!editing) return;
    try {
      setTestRes(await uiApi.testRule(editing, testSample));
    } catch (err) {
      setTestRes({ matched: null, error: errorMessage(err) });
    }
  };

  return (
    <Section
      title={m.rules.customTitle}
      actions={
        <Button size="sm" variant="primary" onClick={() => { setEditing(EMPTY_RULE()); setTestRes(null); }}>
          {m.rules.addCustom}
        </Button>
      }
    >
      {editing ? (
        <div className="mb-4 border border-[var(--border-strong)] bg-[var(--surface)] rounded-md p-3.5 space-y-3">
          <div className="text-xs font-semibold">{m.rules.editCustom}</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="cr-name" className="block text-xs text-[var(--secondary)] mb-1">{m.rules.ruleName}</label>
              <input id="cr-name" type="text" maxLength={80} className="w-full" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </div>
            <div>
              <label htmlFor="cr-pat" className="block text-xs text-[var(--secondary)] mb-1">{m.rules.pattern}</label>
              <input id="cr-pat" type="text" maxLength={300} className="w-full font-mono" value={editing.pattern} onChange={(e) => setEditing({ ...editing, pattern: e.target.value })} />
            </div>
            <div>
              <label htmlFor="cr-target" className="block text-xs text-[var(--secondary)] mb-1">{m.rules.target}</label>
              <select id="cr-target" className="w-full" value={editing.target} onChange={(e) => setEditing({ ...editing, target: e.target.value as CustomRule['target'] })}>
                {(['bio', 'tweet', 'link', 'hashtag'] as const).map((t) => (
                  <option key={t} value={t}>{m.targets[t]}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="cr-side" className="block text-xs text-[var(--secondary)] mb-1">{m.rules.side}</label>
                <select id="cr-side" className="w-full" value={editing.side} onChange={(e) => setEditing({ ...editing, side: e.target.value as CustomRule['side'] })}>
                  {(['ai', 'human', 'mixed'] as const).map((s) => (
                    <option key={s} value={s}>{m.sides[s]}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="cr-weight" className="block text-xs text-[var(--secondary)] mb-1">{m.rules.weight}</label>
                <input id="cr-weight" type="number" min={0} max={100} className="w-full" value={editing.weight} onChange={(e) => setEditing({ ...editing, weight: Number(e.target.value) })} />
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-5">
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={editing.isRegex} onChange={(e) => setEditing({ ...editing, isRegex: e.target.checked })} />
              <span>{m.rules.isRegex}</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={editing.enabled} onChange={(e) => setEditing({ ...editing, enabled: e.target.checked })} />
              <span>{m.rules.enabled}</span>
            </label>
          </div>
          <div className="pt-2 border-t border-[var(--border)] space-y-2">
            <label htmlFor="cr-sample" className="block text-xs font-medium">{m.rules.testTitle}</label>
            <div className="flex gap-2">
              <input id="cr-sample" type="text" className="flex-1" placeholder={m.rules.testPlaceholder} value={testSample} onChange={(e) => setTestSample(e.target.value)} />
              <Button size="sm" onClick={() => void handleTest()}>{m.rules.testBtn}</Button>
            </div>
            {testRes ? (
              <div className="text-xs">
                {testRes.error ? (
                  <span className="text-[var(--danger)]">{testRes.error}</span>
                ) : testRes.matched !== null ? (
                  <span>{m.rules.testMatched}<code className="px-1 py-0.5 rounded bg-[var(--bg)] border border-[var(--border)]">{testRes.matched}</code></span>
                ) : (
                  <span className="text-[var(--secondary)]">{m.rules.testNoMatch}</span>
                )}
              </div>
            ) : null}
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void handleSave()}>{m.save}</Button>
            <Button size="sm" variant="ghost" onClick={() => { setEditing(null); setTestRes(null); }}>{m.cancel}</Button>
          </div>
        </div>
      ) : null}

      {rules.length === 0 ? (
        <EmptyState label={m.rules.noCustom} />
      ) : (
        <div className="border border-[var(--border)] rounded-md divide-y divide-[var(--border)]">
          {rules.map((r) => (
            <div key={r.id} className="px-3 py-2.5 flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <div className="font-medium text-[var(--text)] truncate">{r.name}</div>
                <div className="text-[var(--secondary)] mt-0.5 flex flex-wrap gap-x-2.5 gap-y-0.5">
                  <span className="font-mono">{r.isRegex ? `/${r.pattern}/` : r.pattern}</span>
                  <span>{m.targets[r.target]}</span>
                  <span>{m.sides[r.side]}</span>
                  <span className="xaf-tabular">+{r.weight}</span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Switch id={`cr-sw-${r.id}`} checked={r.enabled} label={r.name} onChange={(v) => void handleToggle(r.id, v)} />
                <Button size="sm" variant="ghost" onClick={() => { setEditing(r); setTestRes(null); }}>{m.edit}</Button>
                <Button size="sm" variant="ghost" onClick={() => void handleDelete(r.id)}>{m.delete}</Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}
