import type { ComponentPropsWithRef, ReactNode } from 'react';
import type { Classification } from '@/core/types';
import { classLabel } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';
import type { ToastState } from '@/ui/hooks';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  ...rest
}: ComponentPropsWithRef<'button'> & { variant?: ButtonVariant; size?: 'sm' | 'md' }) {
  const pad = size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-[13px]';
  const base =
    'inline-flex items-center justify-center gap-1.5 rounded-full font-medium transition-colors cursor-pointer whitespace-nowrap select-none';
  const styles: Record<ButtonVariant, string> = {
    primary: 'bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] border border-transparent',
    secondary: 'bg-transparent text-[var(--text)] border border-[var(--border-strong)] hover:bg-[var(--surface-hover)]',
    ghost: 'bg-transparent text-[var(--secondary)] border border-transparent hover:bg-[var(--surface-hover)] hover:text-[var(--text)]',
    danger: 'bg-[var(--danger-bg)] text-[var(--danger)] border border-[var(--danger-border)] hover:opacity-90',
  };
  return <button type={type} className={`${base} ${pad} ${styles[variant]} ${className}`} {...rest} />;
}

const RISK_STYLES: Record<Classification, { fg: string; bg: string; bd: string; bar: string }> = {
  ai: { fg: 'var(--risk-ai-fg)', bg: 'var(--risk-ai-bg)', bd: 'var(--risk-ai-bd)', bar: 'var(--risk-ai-bar)' },
  suspected_ai: { fg: 'var(--risk-suspected-fg)', bg: 'var(--risk-suspected-bg)', bd: 'var(--risk-suspected-bd)', bar: 'var(--risk-suspected-bar)' },
  mixed: { fg: 'var(--risk-mixed-fg)', bg: 'var(--risk-mixed-bg)', bd: 'var(--risk-mixed-bd)', bar: 'var(--risk-mixed-bar)' },
  human: { fg: 'var(--risk-human-fg)', bg: 'var(--risk-human-bg)', bd: 'var(--risk-human-bd)', bar: 'var(--risk-human-bar)' },
  unknown: { fg: 'var(--risk-unknown-fg)', bg: 'var(--risk-unknown-bg)', bd: 'var(--risk-unknown-bd)', bar: 'var(--risk-unknown-bar)' },
  non_artist: { fg: 'var(--risk-unknown-fg)', bg: 'var(--risk-unknown-bg)', bd: 'var(--risk-unknown-bd)', bar: 'var(--risk-unknown-bar)' },
  reposter: { fg: 'var(--risk-unknown-fg)', bg: 'var(--risk-unknown-bg)', bd: 'var(--risk-unknown-bd)', bar: 'var(--risk-unknown-bar)' },
};

export function classBarColor(c: Classification): string {
  return RISK_STYLES[c].bar;
}

export function ClassBadge({ classification, lang, suffix }: { classification: Classification; lang: Lang; suffix?: string }) {
  const s = RISK_STYLES[classification];
  return (
    <span
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium border leading-tight whitespace-nowrap"
      style={{ color: s.fg, backgroundColor: s.bg, borderColor: s.bd }}
    >
      <span className="inline-block w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: s.bar }} />
      <span>{classLabel(classification, lang)}</span>
      {suffix ? <span className="opacity-75">· {suffix}</span> : null}
    </span>
  );
}

export function Switch({
  id,
  checked,
  onChange,
  disabled,
  label,
}: {
  id: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer"
      style={{
        backgroundColor: checked ? 'var(--accent)' : 'var(--surface-hover)',
        borderColor: checked ? 'var(--accent)' : 'var(--border-strong)',
      }}
    >
      <span
        className="inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform"
        style={{ transform: checked ? 'translateX(17px)' : 'translateX(2px)' }}
      />
    </button>
  );
}

export function Section({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border-b border-[var(--border)] py-5 first:pt-0 last:border-b-0">
      <div className="flex items-start justify-between gap-4 mb-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--text)] m-0">{title}</h2>
          {description ? <p className="text-xs text-[var(--secondary)] mt-1 mb-0">{description}</p> : null}
        </div>
        {actions ? <div className="flex items-center gap-2 shrink-0">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function StatCell({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="border border-[var(--border)] bg-[var(--surface)] rounded-md px-3 py-2.5">
      <div className="text-xs text-[var(--secondary)]">{label}</div>
      <div className="text-lg font-semibold text-[var(--text)] mt-0.5 xaf-tabular">{value}</div>
      {sub ? <div className="text-xs text-[var(--secondary)] mt-0.5">{sub}</div> : null}
    </div>
  );
}

export function Notice({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'warning' | 'danger';
  children: ReactNode;
}) {
  const styles = {
    info: { bg: 'var(--surface)', bd: 'var(--border-strong)', fg: 'var(--text)' },
    warning: { bg: 'var(--warning-bg)', bd: 'var(--warning-border)', fg: 'var(--warning)' },
    danger: { bg: 'var(--danger-bg)', bd: 'var(--danger-border)', fg: 'var(--danger)' },
  }[tone];
  return (
    <div
      className="rounded-md border px-3 py-2.5 text-xs leading-relaxed"
      style={{ backgroundColor: styles.bg, borderColor: styles.bd, color: styles.fg }}
    >
      {children}
    </div>
  );
}

/** 只显示首字母：加载真实头像会向 X 的图片服务器发请求，违背"不发额外请求" */
export function Avatar({ handle, size = 28 }: { handle: string; size?: number }) {
  const initial = (handle.charAt(0) || '?').toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="inline-flex items-center justify-center rounded-full shrink-0 border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--secondary)] font-semibold select-none"
      style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.42)) }}
    >
      {initial}
    </span>
  );
}

export function LoadingState({ label }: { label: string }) {
  return <div className="py-10 text-center text-sm text-[var(--secondary)]">{label}</div>;
}

export function EmptyState({ label }: { label: string }) {
  return (
    <div className="py-8 px-4 text-center text-xs text-[var(--secondary)] border border-dashed border-[var(--border-strong)] rounded-md">
      {label}
    </div>
  );
}

export function ErrorState({ message, retryLabel, onRetry }: { message: string; retryLabel: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 py-3 text-xs text-[var(--danger)] flex items-center justify-between gap-3">
      <span className="break-all">{message}</span>
      {onRetry ? (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}

export function ToastBar({ toast }: { toast: ToastState | null }) {
  return (
    <div aria-live="polite" aria-atomic="true" className="fixed bottom-4 right-4 z-50 pointer-events-none">
      {toast ? (
        <div
          className="pointer-events-auto rounded-md border px-3.5 py-2 text-xs font-medium shadow-sm"
          style={{
            backgroundColor: toast.kind === 'error' ? 'var(--danger-bg)' : 'var(--bg)',
            borderColor: toast.kind === 'error' ? 'var(--danger-border)' : 'var(--border-strong)',
            color: toast.kind === 'error' ? 'var(--danger)' : 'var(--text)',
          }}
        >
          {toast.message}
        </div>
      ) : null}
    </div>
  );
}
