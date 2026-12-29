import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { isExtensionRuntime } from './client';
import {
  IconAbout,
  IconAi,
  IconBehavior,
  IconData,
  IconDiagnostics,
  IconDiscover,
  IconLists,
  IconOverview,
  IconPolicy,
  IconRules,
  IconTrusted,
  IconUsers,
} from './components/Icons';
import { ErrorState, LoadingState, ToastBar } from './components/Primitives';
import { useHashRoute, useSettings, useTheme, useToast } from './hooks';
import { getMessages } from './i18n';
import { AboutPage } from './pages/AboutPage';
import { AiPage } from './pages/AiPage';
import { BehaviorPage } from './pages/BehaviorPage';
import { DataPage } from './pages/DataPage';
import { DiscoverPage } from './pages/DiscoverPage';
import { DiagnosticsPage } from './pages/DiagnosticsPage';
import { ListsPage } from './pages/ListsPage';
import { OverviewPage } from './pages/OverviewPage';
import { PolicyPage } from './pages/PolicyPage';
import { RulesPage } from './pages/RulesPage';
import { TrustedPage } from './pages/TrustedPage';
import { UsersPage } from './pages/UsersPage';

const ROUTES = [
  'overview',
  'discover',
  'rules',
  'policy',
  'ai',
  'users',
  'trusted',
  'lists',
  'behavior',
  'data',
  'diagnostics',
  'about',
] as const;

type RouteId = (typeof ROUTES)[number];

const NAV_ICONS: Record<RouteId, ReactNode> = {
  overview: <IconOverview size={16} />,
  discover: <IconDiscover size={16} />,
  rules: <IconRules size={16} />,
  policy: <IconPolicy size={16} />,
  ai: <IconAi size={16} />,
  users: <IconUsers size={16} />,
  trusted: <IconTrusted size={16} />,
  lists: <IconLists size={16} />,
  behavior: <IconBehavior size={16} />,
  data: <IconData size={16} />,
  diagnostics: <IconDiagnostics size={16} />,
  about: <IconAbout size={16} />,
};

export function OptionsApp() {
  const { settings, loading, error, reload, patch } = useSettings();
  const [route, navigate] = useHashRoute<RouteId>(ROUTES, 'overview');
  const { toast, show } = useToast();

  const lang = settings?.language ?? 'zh-CN';
  const m = getMessages(lang);
  useTheme(settings?.theme ?? 'system');

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = `${m.nav[route]} — ${m.appName}`;
  }, [lang, route, m]);

  return (
    <div className="min-h-screen flex bg-[var(--bg)] text-[var(--text)]">
      {/* Left Navigation */}
      <aside className="w-[220px] shrink-0 border-r border-[var(--border)] bg-[var(--bg)] flex flex-col sticky top-0 h-screen">
        <div className="px-4 py-4 border-b border-[var(--border)]">
          <div className="text-[15px] font-bold tracking-tight">{m.appName}</div>
        </div>
        <nav aria-label="Settings navigation" className="flex-1 overflow-y-auto py-2 px-2 space-y-0.5">
          {ROUTES.map((id) => {
            const active = route === id;
            return (
              <a
                key={id}
                href={`#${id}`}
                aria-current={active ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(id);
                }}
                className="flex items-center gap-2.5 px-3 py-2 rounded-md text-[13px] no-underline transition-colors"
                style={{
                  backgroundColor: active ? 'var(--accent-subtle)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text)',
                  fontWeight: active ? 600 : 400,
                }}
              >
                <span className="shrink-0 opacity-90">{NAV_ICONS[id]}</span>
                <span className="truncate">{m.nav[id]}</span>
              </a>
            );
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0">
        {!isExtensionRuntime() ? (
          <div className="px-6 py-2 text-xs bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
            {m.previewNotice}
          </div>
        ) : null}

        <div className="max-w-[1040px] px-6 py-6">
          {loading && !settings ? <LoadingState label={m.loading} /> : null}
          {error && !settings ? <ErrorState message={error} retryLabel={m.retry} onRetry={() => void reload()} /> : null}

          {settings ? (
            <>
              {route === 'overview' ? <OverviewPage lang={lang} /> : null}
              {route === 'discover' ? <DiscoverPage lang={lang} onNotify={show} /> : null}
              {route === 'rules' ? <RulesPage settings={settings} lang={lang} onPatch={patch} onNotify={show} /> : null}
              {route === 'policy' ? <PolicyPage settings={settings} lang={lang} onPatch={patch} onNotify={show} /> : null}
              {route === 'ai' ? <AiPage settings={settings} lang={lang} onPatch={patch} onNotify={show} /> : null}
              {route === 'users' ? <UsersPage lang={lang} onNotify={show} /> : null}
              {route === 'trusted' ? <TrustedPage settings={settings} lang={lang} onPatch={patch} onNotify={show} /> : null}
              {route === 'lists' ? <ListsPage lang={lang} onNotify={show} /> : null}
              {route === 'behavior' ? <BehaviorPage lang={lang} onNotify={show} /> : null}
              {route === 'data' ? <DataPage settings={settings} lang={lang} onPatch={patch} onNotify={show} onReload={reload} /> : null}
              {route === 'diagnostics' ? <DiagnosticsPage settings={settings} lang={lang} onPatch={patch} onNotify={show} /> : null}
              {route === 'about' ? <AboutPage settings={settings} lang={lang} onPatch={patch} onNotify={show} /> : null}
            </>
          ) : null}
        </div>
      </main>

      <ToastBar toast={toast} />
    </div>
  );
}
