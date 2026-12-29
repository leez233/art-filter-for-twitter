import { useEffect, useState } from 'react';

/** 数字输入框。边打字边限制范围的话，想输 512 刚打个 5 就被改成 256，所以离开或按回车时才检查和保存 */
export function NumberField({ id, value, min, max, step, onSave }: { id: string; value: number; min: number; max: number; step: number; onSave: (n: number) => Promise<void> | void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = draft.trim() === '' ? NaN : Number(draft), ok = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : value;
    setDraft(String(ok));
    if (ok !== value) void Promise.resolve(onSave(ok)).catch(() => setDraft(String(value)));
  };
  return <input id={id} type="number" min={min} max={max} step={step} className="w-full" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />;
}
