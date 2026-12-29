import type { UserDetail } from '@/app/api';
import type { Evidence } from '@/core/types';
import { formatDate, formatDateTime, formatInt, formatRate } from '@/ui/hooks';
import { getMessages, sourceLabel } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';
import { SparklineChart } from './SparklineChart';

function EvidenceGroup({ title, items, lang, empty }: { title: string; items: Evidence[]; lang: Lang; empty: string }) {
  const m = getMessages(lang);
  return (
    <div>
      <div className="text-xs font-semibold text-[var(--text)] mb-1.5">{title} ({items.length})</div>
      {items.length === 0 ? (
        <div className="text-xs text-[var(--secondary)] py-1">{empty}</div>
      ) : (
        <ul className="m-0 p-0 list-none divide-y divide-[var(--border)] border border-[var(--border)] rounded-md">
          {items.map((ev, i) => (
            <li key={`${ev.code}-${i}`} className="px-2.5 py-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[var(--text)]">{ev.detail}</span>
                <span className="shrink-0 xaf-tabular text-[11px] px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[var(--secondary)]">
                  +{ev.weight}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--secondary)]">
                <span>{sourceLabel(ev.source, lang)}</span>
                <span>{m.strengths[ev.strength]}</span>
                <span className="font-mono">{ev.code}</span>
                {ev.at !== null ? <span>{formatDate(ev.at, lang)}</span> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function UserDetailSections({ detail, lang }: { detail: UserDetail; lang: Lang }) {
  const m = getMessages(lang);
  const boolLabel = (v: boolean | null) => (v === null ? m.unknown : v ? m.yes : m.no);

  const aiEv = detail.verdict.evidence.filter((e) => e.side === 'ai');
  const humanEv = detail.verdict.evidence.filter((e) => e.side === 'human');
  const otherEv = detail.verdict.evidence.filter((e) => e.side === 'mixed' || e.side === 'context');

  return (
    <>
      {/* Profile Facts */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--secondary)] m-0">
          {m.users.factsSection}
        </h3>
        {detail.user.bio ? (
          <p className="text-xs whitespace-pre-wrap rounded border border-[var(--border)] p-2.5 m-0">
            {detail.user.bio}
          </p>
        ) : (
          <p className="text-xs text-[var(--secondary)] m-0">{m.unknown}</p>
        )}
        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2 text-xs m-0 border border-[var(--border)] rounded-md p-2.5">
          <div><dt className="text-[var(--secondary)]">{m.users.colFollowers}</dt><dd className="m-0 font-medium xaf-tabular">{formatInt(detail.user.followers, m.unknown)}</dd></div>
          <div><dt className="text-[var(--secondary)]">{m.users.following}</dt><dd className="m-0 font-medium xaf-tabular">{formatInt(detail.user.following, m.unknown)}</dd></div>
          <div><dt className="text-[var(--secondary)]">{m.users.tweetsCount}</dt><dd className="m-0 font-medium xaf-tabular">{formatInt(detail.user.tweets, m.unknown)}</dd></div>
          <div><dt className="text-[var(--secondary)]">{m.users.mediaCount}</dt><dd className="m-0 font-medium xaf-tabular">{formatInt(detail.user.media, m.unknown)}</dd></div>
          <div><dt className="text-[var(--secondary)]">{m.users.seenTweets}</dt><dd className="m-0 font-medium xaf-tabular">{detail.seenTweets}</dd></div>
          <div><dt className="text-[var(--secondary)]">{m.users.seenMedia}</dt><dd className="m-0 font-medium xaf-tabular">{detail.seenMedia}</dd></div>
          <div><dt className="text-[var(--secondary)]">{m.users.disclosedTweets}</dt><dd className="m-0 font-medium xaf-tabular">{detail.disclosedTweets}</dd></div>
          <div><dt className="text-[var(--secondary)]">{m.users.createdAt}</dt><dd className="m-0 font-medium">{formatDate(detail.user.createdAt, lang, m.unknown)}</dd></div>
          <div><dt className="text-[var(--secondary)]">{m.users.viewerFollows}</dt><dd className="m-0 font-medium">{boolLabel(detail.user.viewerFollows)}</dd></div>
          <div><dt className="text-[var(--secondary)]">{m.users.followsViewer}</dt><dd className="m-0 font-medium">{boolLabel(detail.user.followsViewer)}</dd></div>
          <div><dt className="text-[var(--secondary)]">{m.users.verified}</dt><dd className="m-0 font-medium">{boolLabel(detail.user.verified)}</dd></div>
          <div><dt className="text-[var(--secondary)]">{m.users.professional}</dt><dd className="m-0 font-medium">{detail.user.professional ?? m.unknown}</dd></div>
        </dl>
      </div>

      {/* Evidence */}
      <div className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--secondary)] m-0">
          {m.users.evidenceSection}
        </h3>
        <EvidenceGroup title={m.users.evidenceAi} items={aiEv} lang={lang} empty={m.users.noEvidence} />
        <EvidenceGroup title={m.users.evidenceHuman} items={humanEv} lang={lang} empty={m.users.noEvidence} />
        <EvidenceGroup title={m.users.evidenceOther} items={otherEv} lang={lang} empty={m.users.noEvidence} />
      </div>

      {/* Media History */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--secondary)] m-0">
            {m.users.historySection}
          </h3>
          {!detail.rate.reliable ? (
            <span className="text-[11px] text-[var(--secondary)]">{m.users.rateUnreliable}</span>
          ) : null}
        </div>
        <p className="text-[11px] text-[var(--secondary)] m-0">{m.users.historyHint}</p>
        <SparklineChart snapshots={detail.snapshots} lang={lang} emptyLabel={m.unknown} />
        <div className="grid grid-cols-4 gap-2 text-xs xaf-tabular">
          <div className="border border-[var(--border)] rounded px-2 py-1.5">
            <div className="text-[11px] text-[var(--secondary)]">{m.users.rate7}</div>
            <div className="font-medium">{formatRate(detail.rate.d7, m.dash)}</div>
          </div>
          <div className="border border-[var(--border)] rounded px-2 py-1.5">
            <div className="text-[11px] text-[var(--secondary)]">{m.users.rate30}</div>
            <div className="font-medium">{formatRate(detail.rate.d30, m.dash)}</div>
          </div>
          <div className="border border-[var(--border)] rounded px-2 py-1.5">
            <div className="text-[11px] text-[var(--secondary)]">{m.users.rate90}</div>
            <div className="font-medium">{formatRate(detail.rate.d90, m.dash)}</div>
          </div>
          <div className="border border-[var(--border)] rounded px-2 py-1.5">
            <div className="text-[11px] text-[var(--secondary)]">{m.users.spanDays}</div>
            <div className="font-medium">{detail.rate.spanDays}</div>
          </div>
        </div>
      </div>

      {/* Relations */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--secondary)] m-0">
          {m.users.relationsSection}
        </h3>
        {detail.trustedFollowers.length > 0 ? (
          <div className="text-xs">
            <span className="text-[var(--secondary)]">{m.users.trustedFollowersTitle}: </span>
            {detail.trustedFollowers.map((t) => `@${t.handle ?? t.id}`).join(', ')}
          </div>
        ) : null}
        {detail.relations.length === 0 ? (
          <div className="text-xs text-[var(--secondary)]">{m.users.noRelations}</div>
        ) : (
          <ul className="m-0 p-0 list-none divide-y divide-[var(--border)] border border-[var(--border)] rounded-md text-xs">
            {detail.relations.map((r, i) => (
              <li key={`${r.userId}-${r.kind}-${i}`} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                <span>
                  <span className="text-[var(--secondary)]">{r.direction === 'in' ? m.users.dirIn : m.users.dirOut} </span>
                  <strong>@{r.handle ?? r.userId}</strong>
                  <span className="text-[var(--secondary)]"> · {m.edgeKinds[r.kind]} ×{r.count}</span>
                </span>
                <span className="text-[11px] text-[var(--secondary)]">{formatDateTime(r.at, lang)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Platforms */}
      <div className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--secondary)] m-0">
          {m.users.platformsSection}
        </h3>
        {detail.platforms.length === 0 && detail.user.links.length === 0 ? (
          <div className="text-xs text-[var(--secondary)]">{m.users.noPlatforms}</div>
        ) : (
          <div className="space-y-1.5">
            {detail.platforms.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {detail.platforms.map((p) => (
                  <span key={p} className="text-xs px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border-strong)]">
                    {p}
                  </span>
                ))}
              </div>
            ) : null}
            {detail.user.links.length > 0 ? (
              <ul className="m-0 p-0 list-none space-y-1 text-xs">
                {detail.user.links.map((lnk) => (
                  <li key={lnk} className="truncate text-[var(--secondary)] font-mono">{lnk}</li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
      </div>
    </>
  );
}
