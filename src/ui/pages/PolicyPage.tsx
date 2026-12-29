import { ACCOUNT_ACTIONS, ACTIONS, CARDS, DISPLAYS } from '@/core/settings';
import type { AccountAction, Action, CardLevel, Display, Settings } from '@/core/settings';
import { CLASSES } from '@/core/types';
import type { Classification } from '@/core/types';
import { ClassBadge, Notice, Section, Switch } from '@/ui/components/Primitives';
import { errorMessage } from '@/ui/hooks';
import { actionLabel, getMessages } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';

type PolicyBoolKey =
  | 'allLabels'
  | 'discoverBadges'
  | 'exemptFollowed'
  | 'filterQuotes'
  | 'filterRetweets'
  | 'filterReplies'
  | 'onlyWithImages';

export function PolicyPage({
  settings,
  lang,
  onPatch,
  onNotify,
}: {
  settings: Settings;
  lang: Lang;
  onPatch: (p: Partial<Settings>) => Promise<Settings>;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const m = getMessages(lang);

  const save = async (partial: Partial<Settings>) => {
    try {
      await onPatch(partial);
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    }
  };

  const setClassAction = (c: Classification, a: Action) => {
    const nextActions: Record<Classification, Action> = { ...settings.actions };
    nextActions[c] = a;
    void save({ actions: nextActions });
  };

  const setBool = (key: PolicyBoolKey, value: boolean) => {
    const partial: Partial<Settings> = {};
    partial[key] = value;
    void save(partial);
  };

  const toggleRows: { key: PolicyBoolKey; label: string; desc?: string }[] = [
    { key: 'allLabels', label: m.policy.allLabels, desc: m.policy.allLabelsDesc },
    { key: 'discoverBadges', label: m.policy.discoverBadges, desc: m.policy.discoverBadgesDesc },
    { key: 'exemptFollowed', label: m.policy.exemptFollowed, desc: m.policy.exemptFollowedDesc },
    { key: 'onlyWithImages', label: m.policy.onlyWithImages },
    { key: 'filterRetweets', label: m.policy.filterRetweets },
    { key: 'filterQuotes', label: m.policy.filterQuotes },
    { key: 'filterReplies', label: m.policy.filterReplies },
  ];

  return (
    <div>
      <h1 className="text-lg font-bold mt-0 mb-4">{m.policy.title}</h1>

      <div className="mb-5">
        <Notice tone="info">{m.policy.safeNotice}</Notice>
      </div>

      <Section title={m.policy.perClassTitle}>
        <div className="border border-[var(--border)] rounded-md divide-y divide-[var(--border)]">
          {CLASSES.map((c) => {
            const current = settings.actions[c];
            return (
              <div key={c} className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                <ClassBadge classification={c} lang={lang} />
                <div className="flex items-center gap-1" role="radiogroup" aria-label={m.classes[c]}>
                  {ACTIONS.map((a) => {
                    const active = current === a;
                    return (
                      <button
                        key={a}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setClassAction(c, a)}
                        className="px-2.5 py-1 text-xs rounded border cursor-pointer transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--accent)' : 'transparent',
                          borderColor: active ? 'var(--accent)' : 'var(--border-strong)',
                          color: active ? '#ffffff' : 'var(--text)',
                        }}
                      >
                        {actionLabel(a, lang)}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section title={m.policy.deepTitle} description={m.policy.deepDesc}>
        <div className="flex flex-wrap items-end gap-6">
          <div>
            <label htmlFor="deep-posts" className="block text-xs text-[var(--secondary)] mb-1">{m.policy.deepPosts}</label>
            <input
              id="deep-posts" type="number" min={20} max={400} step={20} className="w-24" key={settings.deepPosts} defaultValue={settings.deepPosts}
              onBlur={(e) => { const n = Math.min(400, Math.max(20, Math.round(Number(e.target.value) || 60))); e.target.value = String(n); if (n !== settings.deepPosts) void save({ deepPosts: n }); }}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer pb-2">
            <input type="checkbox" checked={settings.deepFollowers} onChange={(e) => void save({ deepFollowers: e.target.checked })} />
            <span>{m.policy.deepFollowers}</span>
          </label>
        </div>
      </Section>

      <Section title={m.policy.accountTitle} description={m.policy.accountDesc}>
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="account-action" className="block text-xs text-[var(--secondary)] mb-1">{m.policy.accountAction}</label>
            <select id="account-action" value={settings.accountAction} onChange={(e) => void save({ accountAction: e.target.value as AccountAction })}>
              {ACCOUNT_ACTIONS.map((a) => <option key={a} value={a}>{m.policy.accountActions[a]}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="account-threshold" className="block text-xs text-[var(--secondary)] mb-1">{m.policy.accountThreshold}</label>
            <input
              id="account-threshold" type="number" min={10} max={100} className="w-24" key={settings.accountThreshold} defaultValue={settings.accountThreshold} disabled={settings.accountAction === 'none'}
              onBlur={(e) => { const n = Math.min(100, Math.max(10, Math.round(Number(e.target.value) || 80))); e.target.value = String(n); if (n !== settings.accountThreshold) void save({ accountThreshold: n }); }}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            />
          </div>
        </div>
      </Section>

      <Section title={m.policy.disclosureTitle} description={m.policy.disclosureDesc}>
        <div className="flex items-center gap-2">
          <label htmlFor="pol-disclosed" className="text-xs text-[var(--secondary)]">
            {m.policy.disclosureTitle}
          </label>
          <select
            id="pol-disclosed"
            value={settings.disclosedTweetAction}
            onChange={(e) => void save({ disclosedTweetAction: e.target.value as Action })}
          >
            {ACTIONS.map((a) => (
              <option key={a} value={a}>{actionLabel(a, lang)}</option>
            ))}
          </select>
        </div>
      </Section>

      <Section title={m.policy.displayTitle}>
        <p className="text-xs text-[var(--secondary)] mt-0 mb-3">{m.policy.displayDesc}</p>
        <div className="grid grid-cols-2 gap-3 max-w-xl">
          {(['timelineDisplay', 'detailDisplay'] as const).map((key) => (
            <div key={key}>
              <label htmlFor={key} className="block text-xs text-[var(--secondary)] mb-1">{m.policy[key]}</label>
              <select id={key} className="w-full" value={settings[key]} onChange={(e) => void save({ [key]: e.target.value as Display })}>
                {DISPLAYS.map((d) => (
                  <option key={d} value={d}>{m.policy.displays[d]}</option>
                ))}
              </select>
            </div>
          ))}
          {(['hoverCard', 'clickCard'] as const).map((key) => (
            <div key={key}>
              <label htmlFor={key} className="block text-xs text-[var(--secondary)] mb-1">{m.policy[key]}</label>
              <select id={key} className="w-full" value={settings[key]} onChange={(e) => void save({ [key]: e.target.value as CardLevel })}>
                {CARDS.map((d) => <option key={d} value={d}>{m.policy.cards[d]}</option>)}
              </select>
            </div>
          ))}
        </div>
        <p className="text-xs text-[var(--secondary)] mt-3 mb-0">{m.policy.cardsDesc}</p>
      </Section>

      <Section title={m.policy.filtersTitle}>
        <div className="border border-[var(--border)] rounded-md divide-y divide-[var(--border)]">
          {toggleRows.map((row) => (
            <div key={row.key} className="px-3.5 py-3 flex items-center justify-between gap-4">
              <label htmlFor={`pol-${row.key}`} className="cursor-pointer">
                <div className="text-xs font-medium text-[var(--text)]">{row.label}</div>
                {row.desc ? <div className="text-[11px] text-[var(--secondary)] mt-0.5">{row.desc}</div> : null}
              </label>
              <Switch
                id={`pol-${row.key}`}
                checked={settings[row.key]}
                onChange={(v) => setBool(row.key, v)}
              />
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
