import { useCallback, useEffect, useRef, useState } from 'react';
import type { Settings } from '@/core/settings';
import { uiApi } from './client';
import type { Lang } from './i18n';

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

export function formatInt(n: number | null, fallback = '—'): string {
  if (n === null || Number.isNaN(n)) return fallback;
  return n.toLocaleString();
}

export function formatRate(n: number | null, fallback = '—'): string {
  if (n === null || Number.isNaN(n)) return fallback;
  return n >= 10 ? n.toFixed(1) : n.toFixed(2);
}

export function formatDate(ms: number | null, lang: Lang, fallback = '—'): string {
  if (ms === null || !Number.isFinite(ms)) return fallback;
  try {
    return new Intl.DateTimeFormat(lang, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

export function formatDateTime(ms: number | null, lang: Lang, fallback = '—'): string {
  if (ms === null || !Number.isFinite(ms)) return fallback;
  try {
    return new Intl.DateTimeFormat(lang, {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function formatTime(ms: number, lang: Lang): string {
  try {
    return new Intl.DateTimeFormat(lang, {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toTimeString().slice(0, 5);
  }
}

export function formatBytes(bytes: number | null, unknownLabel: string): string {
  if (bytes === null || !Number.isFinite(bytes)) return unknownLabel;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function downloadTextFile(filename: string, content: string, mime = 'application/json'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useTheme(theme: Settings['theme']): void {
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = theme === 'system' ? (mq.matches ? 'dark' : 'light') : theme;
      root.dataset.theme = resolved;
    };
    apply();
    if (theme === 'system') {
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
    return undefined;
  }, [theme]);
}

const isPlain = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** 把 was → v 之间真正改动的部分套到 cur 上，一层层往里比 */
function onlyChanged(v: unknown, was: unknown, cur: unknown): unknown {
  if (JSON.stringify(v) === JSON.stringify(was)) return cur;
  if (!isPlain(v) || !isPlain(was) || !isPlain(cur)) return v;
  const out: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(cur), ...Object.keys(v)])) {
    if (k in v) out[k] = onlyChanged(v[k], was[k], cur[k]);
    else if (!(k in was)) out[k] = cur[k];
  }
  return out;
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /** latest：后台最近一次给的；shown：页面这次渲染用的 */
  const latest = useRef<Settings | null>(null), shown = useRef<Settings | null>(null), queue = useRef<Promise<unknown>>(Promise.resolve());
  shown.current = settings;
  latest.current ??= settings;

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const s = await uiApi.getSettings();
      latest.current = s;
      setSettings(s);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  // 页面会把 ai、actions 整块交上来。连着改两项时，后一块里还是旧值，会把前一次盖掉，所以只取这次真正改了的那几项
  const patch = useCallback((partial: Partial<Settings>): Promise<Settings> => {
    const base = shown.current;
    const p = queue.current.then(async () => {
      const now = latest.current;
      const merged = Object.fromEntries(Object.entries(partial).map(([k, v]) => [k, onlyChanged(v, base?.[k as keyof Settings], now?.[k as keyof Settings])])) as Partial<Settings>;
      const next = await uiApi.patchSettings(merged);
      latest.current = next;
      setSettings(next);
      return next;
    });
    queue.current = p.catch(() => {});
    return p;
  }, []);

  return { settings, loading, error, reload, patch };
}

export interface ToastState {
  message: string;
  kind: 'info' | 'error';
  id: number;
}

export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<number | null>(null);

  const show = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    setToast({ message, kind, id: Date.now() });
    timerRef.current = window.setTimeout(() => {
      setToast(null);
      timerRef.current = null;
    }, 3600);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  return { toast, show };
}

export function useHashRoute<T extends string>(valid: readonly T[], fallback: T): [T, (next: T) => void] {
  const parse = useCallback((): T => {
    const raw = window.location.hash.replace(/^#\/?/, '').split('?')[0] ?? '';
    return (valid as readonly string[]).includes(raw) ? (raw as T) : fallback;
  }, [valid, fallback]);

  const [route, setRoute] = useState<T>(parse);

  useEffect(() => {
    const onHashChange = () => setRoute(parse());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [parse]);

  const navigate = useCallback((next: T) => {
    if (window.location.hash !== `#${next}`) {
      window.location.hash = `#${next}`;
    }
    setRoute(next);
  }, []);

  return [route, navigate];
}
