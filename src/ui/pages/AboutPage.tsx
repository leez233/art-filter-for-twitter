import type { Settings } from '@/core/settings';
import { Section } from '@/ui/components/Primitives';
import { errorMessage } from '@/ui/hooks';
import { getMessages } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';

function getExtensionVersion(): string {
  if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getManifest === 'function') {
    try {
      return chrome.runtime.getManifest().version;
    } catch {
      return '0.1.0';
    }
  }
  return '0.1.0 (preview)';
}

export function AboutPage({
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
  const version = getExtensionVersion();

  const save = async (partial: Partial<Settings>) => {
    try {
      await onPatch(partial);
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    }
  };

  return (
    <div>
      <div className="flex items-baseline justify-between mb-4">
        <h1 className="text-lg font-bold m-0">{m.about.title}</h1>
        <span className="text-xs text-[var(--secondary)] font-mono">
          {m.about.version} {version}
        </span>
      </div>

      <Section title={m.about.preferencesTitle}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg">
          <div>
            <label htmlFor="about-lang" className="block text-xs text-[var(--secondary)] mb-1">
              {m.about.language}
            </label>
            <select
              id="about-lang"
              className="w-full"
              value={settings.language}
              onChange={(e) => void save({ language: e.target.value as Settings['language'] })}
            >
              {(['zh-CN', 'en', 'ja'] as const).map((code) => (
                <option key={code} value={code}>{m.languages[code]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="about-theme" className="block text-xs text-[var(--secondary)] mb-1">
              {m.about.theme}
            </label>
            <select
              id="about-theme"
              className="w-full"
              value={settings.theme}
              onChange={(e) => void save({ theme: e.target.value as Settings['theme'] })}
            >
              {(['system', 'light', 'dark'] as const).map((th) => (
                <option key={th} value={th}>{m.themes[th]}</option>
              ))}
            </select>
          </div>
        </div>
      </Section>

      <Section title={m.about.notDoTitle}>
        <ul className="m-0 pl-5 space-y-1.5 text-xs text-[var(--text)] leading-relaxed">
          <li>{m.about.notDo1}</li>
          <li>{m.about.notDo2}</li>
          <li>{m.about.notDo3}</li>
        </ul>
      </Section>

      <Section title={m.about.privacyTitle}>
        <p className="m-0 text-xs text-[var(--secondary)] leading-relaxed max-w-2xl">
          {m.about.privacyBody}
        </p>
      </Section>
    </div>
  );
}
