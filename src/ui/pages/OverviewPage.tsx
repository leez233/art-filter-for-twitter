import { useCallback, useEffect, useState } from 'react';
import type { Overview } from '@/app/api';
import { CLASSES } from '@/core/types';
import { uiApi } from '@/ui/client';
import { IconRefresh } from '@/ui/components/Icons';
import { Button, ClassBadge, EmptyState, ErrorState, LoadingState, Section, StatCell, classBarColor } from '@/ui/components/Primitives';
import { errorMessage, formatBytes, formatInt } from '@/ui/hooks';
import { classLabel, getMessages } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';

export function OverviewPage({ lang }: { lang: Lang }) {
  const m = getMessages(lang);
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await uiApi.getOverview());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) return <LoadingState label={m.loading} />;
  if (error && !data) return <ErrorState message={error} retryLabel={m.retry} onRetry={() => void load()} />;
  if (!data) return <EmptyState label={m.overview.noUsers} />;

  const totalClassified = CLASSES.reduce((sum, c) => sum + (data.byClass[c] ?? 0), 0);

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-lg font-bold m-0">{m.overview.title}</h1>
        <Button size="sm" variant="secondary" disabled={loading} onClick={() => void load()}>
          <IconRefresh size={14} />
          <span>{m.refresh}</span>
        </Button>
      </div>

      {error ? (
        <div className="mb-4">
          <ErrorState message={error} retryLabel={m.retry} onRetry={() => void load()} />
        </div>
      ) : null}

      <Section title={m.overview.title}>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <StatCell label={m.overview.users} value={formatInt(data.users)} />
          <StatCell label={m.overview.tweets} value={formatInt(data.tweets)} />
          <StatCell label={m.overview.snapshots} value={formatInt(data.snapshots)} />
          <StatCell label={m.overview.edges} value={formatInt(data.edges)} />
          <StatCell label={m.overview.trusted} value={formatInt(data.trusted)} />
          <StatCell label={m.overview.overrides} value={formatInt(data.overrides)} />
        </div>
      </Section>

      <Section title={m.overview.distribution}>
        {totalClassified === 0 ? (
          <EmptyState label={m.overview.noUsers} />
        ) : (
          <div className="space-y-3">
            <div
              className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--surface)] border border-[var(--border)]"
              role="img"
              aria-label={m.overview.distribution}
            >
              {CLASSES.map((c) => {
                const count = data.byClass[c] ?? 0;
                if (count <= 0) return null;
                const pct = (count / totalClassified) * 100;
                return (
                  <div
                    key={c}
                    style={{ width: `${pct}%`, backgroundColor: classBarColor(c) }}
                    title={`${classLabel(c, lang)}: ${count}`}
                  />
                );
              })}
            </div>
            <div className="flex flex-wrap gap-3">
              {CLASSES.map((c) => {
                const count = data.byClass[c] ?? 0;
                return (
                  <div key={c} className="inline-flex items-center gap-1.5 text-xs xaf-tabular">
                    <ClassBadge classification={c} lang={lang} />
                    <span className="font-medium text-[var(--text)]">{formatInt(count)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Section>

      <Section title={m.overview.aiToday}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <StatCell
            label={m.overview.requests}
            value={`${formatInt(data.aiToday.requests)} / ${data.aiToday.limit > 0 ? formatInt(data.aiToday.limit) : m.unlimited}`}
          />
          <StatCell label={m.overview.tokens} value={formatInt(data.aiToday.tokens)} />
          <StatCell label={m.overview.dbSize} value={formatBytes(data.dbBytes, m.unknown)} />
        </div>
      </Section>

      <Section title={m.overview.queue}>
        <div className="grid grid-cols-3 gap-2.5">
          <StatCell label={m.overview.queued} value={formatInt(data.queue.queued)} />
          <StatCell label={m.overview.running} value={formatInt(data.queue.running)} />
          <StatCell label={m.overview.failed} value={formatInt(data.queue.failed)} />
        </div>
      </Section>
    </div>
  );
}
