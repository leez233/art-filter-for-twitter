import { useCallback, useEffect, useState } from 'react';
import { releaseUnusedAiOrigins } from '@/ui/permissions';
import { NumberField } from '@/ui/components/NumberField';
import type { AiTaskView, AiUsageDay } from '@/app/api';
import { PROVIDERS, providerProfile } from '@/core/providers';
import { newAiProfile } from '@/core/settings';
import type { AiProfile, Settings } from '@/core/settings';
import { uiApi } from '@/ui/client';
import { LimitBar } from '@/ui/components/LimitBar';
import { AiProfileEditor } from '@/ui/components/AiProfileEditor';
import { ConfirmDialog } from '@/ui/components/ConfirmDialog';
import { IconRefresh } from '@/ui/components/Icons';
import { Button, EmptyState, ErrorState, LoadingState, Section } from '@/ui/components/Primitives';
import { errorMessage, formatDateTime, formatInt } from '@/ui/hooks';
import { getMessages } from '@/ui/i18n';
import type { Lang } from '@/ui/i18n';

const IMAGE_USES = ['off', 'deep', 'auto'] as const;
type ImageUse = (typeof IMAGE_USES)[number];

export function AiPage({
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
  const [editing, setEditing] = useState<AiProfile | null>(null);
  const [usage, setUsage] = useState<AiUsageDay[]>([]);
  const [tasks, setTasks] = useState<AiTaskView[]>([]);
  const [loadingAux, setLoadingAux] = useState(true);
  const [auxError, setAuxError] = useState<string | null>(null);
  const [confirmCancelAll, setConfirmCancelAll] = useState(false);

  const loadAux = useCallback(async () => {
    setLoadingAux(true);
    setAuxError(null);
    try {
      const [u, t] = await Promise.all([uiApi.getAiUsage(14), uiApi.listTasks()]);
      setUsage(u);
      setTasks(t);
    } catch (err) {
      setAuxError(errorMessage(err));
    } finally {
      setLoadingAux(false);
    }
  }, []);

  useEffect(() => {
    void loadAux();
  }, [loadAux]);

  const patchAi = async (partial: Partial<Settings['ai']>) => {
    try {
      await onPatch({ ai: { ...settings.ai, ...partial } });
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    }
  };

  const saveProfile = async (next: AiProfile) => {
    const exists = settings.ai.profiles.some((p) => p.id === next.id);
    const profiles = exists
      ? settings.ai.profiles.map((p) => (p.id === next.id ? next : p))
      : [...settings.ai.profiles, next];
    await onPatch({ ai: { ...settings.ai, profiles } });
    await releaseUnusedAiOrigins(settings.ai.profiles, profiles);
    setEditing(next);
  };

  /** 先存好并选为文本模型，用户接着填密钥就能测试；模式不自动打开 */
  const addProvider = async (providerId: string) => {
    const p = providerProfile(providerId, `prof-${Date.now()}`);
    if (!p) return;
    try {
      await onPatch({ ai: { ...settings.ai, profiles: [...settings.ai.profiles, p], textProfileId: p.id } });
      setEditing(p);
      onNotify(p.model ? m.ai.providerAdded : m.ai.providerAddedNoModel, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    }
  };

  const deleteProfile = async (id: string) => {
    const profiles = settings.ai.profiles.filter((p) => p.id !== id);
    try { await onPatch({
      ai: {
        ...settings.ai,
        profiles,
        textProfileId: settings.ai.textProfileId === id ? null : settings.ai.textProfileId,
        visionProfileId: settings.ai.visionProfileId === id ? null : settings.ai.visionProfileId,
      },
    }); } catch (err) { onNotify(errorMessage(err), 'error'); return; }
    await releaseUnusedAiOrigins(settings.ai.profiles, profiles);
    setEditing(null);
    onNotify(m.saved, 'info');
  };

  const handleCancelTask = async (id: string) => {
    try {
      await uiApi.cancelTasks([id]);
      await loadAux();
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    }
  };

  const handleCancelAll = async () => {
    try {
      await uiApi.cancelTasks();
      setConfirmCancelAll(false);
      await loadAux();
      onNotify(m.saved, 'info');
    } catch (err) {
      onNotify(errorMessage(err), 'error');
    }
  };

  const activeTasks = tasks.filter((t) => t.status === 'queued' || t.status === 'running').length;
  const sendKeys: { key: keyof Settings['ai']['send']; label: string }[] = [
    { key: 'bio', label: m.ai.sendBio },
    { key: 'tweets', label: m.ai.sendTweets },
    { key: 'stats', label: m.ai.sendStats },
    { key: 'identity', label: m.ai.sendIdentity },
  ];

  const imageUse: ImageUse = !settings.ai.send.images ? 'off' : settings.ai.imageAuto ? 'auto' : 'deep';
  const visionReady = settings.ai.profiles.some((p) => p.id === settings.ai.visionProfileId && p.vision);
  const setImageUse = async (use: ImageUse) => {
    // 还没选看图模型时，文字用的那个能看图就直接用它，省得再去选一次
    const { profiles, textProfileId, visionProfileId, send } = settings.ai;
    const pick = visionProfileId ?? (profiles.find((p) => p.id === textProfileId && p.vision) ?? profiles.find((p) => p.vision))?.id ?? null;
    await patchAi({ send: { ...send, images: use !== 'off' }, imageAuto: use === 'auto', ...(use !== 'off' && { visionProfileId: pick }) });
  };
  const textProfile = settings.ai.profiles.find((p) => p.id === settings.ai.textProfileId) ?? null;
  const latest = usage.filter((u) => u.profileId === textProfile?.id && u.day === new Date().toLocaleDateString('sv'))[0];
  const usedToday = latest?.requests ?? 0;
  const dayLimit = textProfile?.dailyRequests ?? 0;
  const setLimit = async (n: number) => {
    if (!textProfile) return;
    await patchAi({ profiles: settings.ai.profiles.map((p) => (p.id === textProfile.id ? { ...p, dailyRequests: n } : p)) });
    setEditing(null);
    await loadAux();
  };

  const profileNameById = (id: string) => settings.ai.profiles.find((p) => p.id === id)?.name ?? id;

  return (
    <div>
      <h1 className="text-lg font-bold mt-0 mb-4">{m.ai.title}</h1>

      {textProfile ? (
        <div className="mb-6">
          <LimitBar used={usedToday} limit={dayLimit} lang={lang} onRaise={setLimit} />
        </div>
      ) : null}

      <Section title={m.ai.generalTitle}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label htmlFor="ai-mode" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.mode}</label>
            <select id="ai-mode" className="w-full" value={settings.ai.mode} onChange={(e) => void patchAi({ mode: e.target.value as Settings['ai']['mode'] })}>
              {(['off', 'manual', 'uncertain', 'all'] as const).map((mode) => (
                <option key={mode} value={mode}>{m.aiModes[mode]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ai-text-prof" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.textProfile}</label>
            <select id="ai-text-prof" className="w-full" value={settings.ai.textProfileId ?? ''} onChange={(e) => void patchAi({ textProfileId: e.target.value || null })}>
              <option value="">{m.ai.noProfileOption}</option>
              {settings.ai.profiles.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.model || m.dash})</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ai-vis-prof" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.visionProfile}</label>
            <select id="ai-vis-prof" className="w-full" value={settings.ai.visionProfileId ?? ''} onChange={(e) => void patchAi({ visionProfileId: e.target.value || null })}>
              <option value="">{m.ai.noProfileOption}</option>
              {settings.ai.profiles.filter((p) => p.vision).map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.model || m.dash})</option>
              ))}
            </select>
          </div>
        </div>
      </Section>

      <Section
        title={m.ai.profilesTitle}
        actions={
          <div className="flex gap-2">
            <select
              aria-label={m.ai.addProvider}
              className="text-xs"
              value=""
              onChange={(e) => void addProvider(e.target.value)}
            >
              <option value="">{m.ai.addProvider}</option>
              {PROVIDERS.map((x) => (
                <option key={x.id} value={x.id}>{x.local ? `${x.name}（${m.ai.providerLocal}）` : x.name}</option>
              ))}
            </select>
            <Button size="sm" variant="primary" onClick={() => setEditing(newAiProfile(`prof-${Date.now()}`))}>
              {m.ai.addProfile}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {settings.ai.profiles.length === 0 && !editing ? (
            <EmptyState label={m.ai.noProfiles} />
          ) : (
            <div className="border border-[var(--border)] rounded-md divide-y divide-[var(--border)]">
              {settings.ai.profiles.map((p) => (
                <div key={p.id} className="px-3 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text)] flex items-center gap-2">
                      <span>{p.name}</span>
                      {p.vision ? <span className="px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[11px]">Vision</span> : null}
                      <span className="text-[11px] text-[var(--secondary)]">{p.keyStorage}</span>
                    </div>
                    <div className="text-[11px] text-[var(--secondary)] truncate font-mono mt-0.5">
                      {p.baseUrl || m.dash} · {p.model || m.dash}
                    </div>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => setEditing(p)}>{m.edit}</Button>
                </div>
              ))}
            </div>
          )}

          {editing ? (
            <AiProfileEditor
              profile={editing}
              lang={lang}
              onSave={saveProfile}
              onDelete={settings.ai.profiles.some((p) => p.id === editing.id) ? deleteProfile : undefined}
              onCancel={() => setEditing(null)}
              onNotify={onNotify}
            />
          ) : null}
        </div>
      </Section>

      <Section title={m.ai.resultTitle} description={m.ai.resultDesc}>
        <label className="inline-flex items-center gap-2 text-xs">
          <span>{m.ai.resultDays}</span>
          <input id="ai-result-days" type="number" min={0} max={365} className="w-24" value={settings.ai.resultDays} onChange={(e) => void patchAi({ resultDays: Math.min(365, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
        </label>
      </Section>

      <Section title={m.ai.sendTitle}>
        <div className="flex flex-wrap gap-x-6 gap-y-2.5">
          {sendKeys.map((item) => (
            <label key={item.key} className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={settings.ai.send[item.key]}
                onChange={(e) => {
                  const send = { ...settings.ai.send };
                  send[item.key] = e.target.checked;
                  void patchAi({ send });
                }}
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
      </Section>

      <Section title={m.ai.imageTitle}>
        <div className="mb-3 max-w-2xl">
          <label htmlFor="ai-image-use" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.imageUse}</label>
          <select id="ai-image-use" value={imageUse} onChange={(e) => void setImageUse(e.target.value as ImageUse)}>
            {IMAGE_USES.map((x) => <option key={x} value={x}>{m.ai.imageUses[x]}</option>)}
          </select>
          <div className="text-[11px] text-[var(--secondary)] mt-1">{imageUse !== 'off' && !visionReady ? m.ai.imageNoVision : m.ai.imageUseHint}</div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-2xl">
          <div>
            <label htmlFor="ai-max-img" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.maxImages}</label>
            <input id="ai-max-img" type="number" min={1} max={8} className="w-full" value={settings.ai.maxImages} onChange={(e) => void patchAi({ maxImages: Math.min(8, Math.max(1, Number(e.target.value) || 1)) })} />
          </div>
          <div>
            <label htmlFor="ai-img-size" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.imageSize}</label>
            <select id="ai-img-size" className="w-full" value={settings.ai.imageSize} onChange={(e) => void patchAi({ imageSize: e.target.value as Settings['ai']['imageSize'] })}>
              <option value="small">{m.ai.imageSmall}</option>
              <option value="medium">{m.ai.imageMedium}</option>
            </select>
          </div>
          <div>
            <label htmlFor="ai-img-edge" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.imageMaxEdge}</label>
            <NumberField id="ai-img-edge" min={256} max={2048} step={64} value={settings.ai.imageMaxEdge} onSave={(n) => patchAi({ imageMaxEdge: Math.round(n) })} />
          </div>
          <div>
            <label htmlFor="ai-img-qual" className="block text-xs text-[var(--secondary)] mb-1">{m.ai.imageQuality}</label>
            <NumberField id="ai-img-qual" min={0.3} max={1} step={0.05} value={settings.ai.imageQuality} onSave={(n) => patchAi({ imageQuality: n })} />
          </div>
        </div>
      </Section>

      <Section
        title={m.ai.usageTitle}
        actions={
          <Button size="sm" variant="ghost" onClick={() => void loadAux()}>
            <IconRefresh size={14} /><span>{m.refresh}</span>
          </Button>
        }
      >
        {loadingAux ? <LoadingState label={m.loading} /> : null}
        {auxError ? <ErrorState message={auxError} retryLabel={m.retry} onRetry={() => void loadAux()} /> : null}
        {!loadingAux && !auxError && usage.length === 0 ? (
          <EmptyState label={m.ai.noUsage} />
        ) : !loadingAux && !auxError ? (
          <div className="border border-[var(--border)] rounded-md overflow-x-auto">
            <table className="text-xs xaf-tabular">
              <thead className="bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
                <tr>
                  <th className="px-3 py-2 font-medium">{m.ai.day}</th>
                  <th className="px-3 py-2 font-medium">{m.ai.profile}</th>
                  <th className="px-3 py-2 font-medium">{m.overview.requests}</th>
                  <th className="px-3 py-2 font-medium">{m.ai.promptTokens}</th>
                  <th className="px-3 py-2 font-medium" title={m.ai.cachedHint}>{m.ai.cachedTokens}</th>
                  <th className="px-3 py-2 font-medium">{m.ai.completionTokens}</th>
                  <th className="px-3 py-2 font-medium">{m.ai.errors}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {usage.map((u) => (
                  <tr key={`${u.day}-${u.profileId}`}>
                    <td className="px-3 py-2">{u.day}</td>
                    <td className="px-3 py-2">{profileNameById(u.profileId)}</td>
                    <td className="px-3 py-2">{formatInt(u.requests)}</td>
                    <td className="px-3 py-2">{formatInt(u.promptTokens)}</td>
                    <td className="px-3 py-2">{formatInt(u.cachedTokens ?? 0)}{u.promptTokens > 0 && u.cachedTokens ? `（${Math.round((u.cachedTokens / u.promptTokens) * 100)}%）` : ''}</td>
                    <td className="px-3 py-2">{formatInt(u.completionTokens)}</td>
                    <td className="px-3 py-2">{formatInt(u.errors)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Section>

      <Section
        title={m.ai.tasksTitle}
        actions={
          activeTasks > 0 ? (
            <Button size="sm" variant="danger" onClick={() => setConfirmCancelAll(true)}>
              {m.ai.cancelAll}
            </Button>
          ) : null
        }
      >
        {!loadingAux && !auxError && tasks.length === 0 ? (
          <EmptyState label={m.ai.noTasks} />
        ) : !loadingAux && !auxError ? (
          <div className="border border-[var(--border)] rounded-md overflow-x-auto">
            <table className="text-xs">
              <thead className="bg-[var(--surface)] border-b border-[var(--border)] text-[var(--secondary)]">
                <tr>
                  <th className="px-3 py-2 font-medium">{m.users.colArtist}</th>
                  <th className="px-3 py-2 font-medium">{m.ai.colTaskType}</th>
                  <th className="px-3 py-2 font-medium">{m.ai.colTaskStatus}</th>
                  <th className="px-3 py-2 font-medium">{m.users.colLastSeen}</th>
                  <th className="px-3 py-2 font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {tasks.map((t) => (
                  <tr key={t.id}>
                    <td className="px-3 py-2 font-medium">@{t.handle ?? t.userId}</td>
                    <td className="px-3 py-2">{t.kind === 'vision' ? m.ai.taskKindVision : m.ai.taskKindText}</td>
                    <td className="px-3 py-2">
                      <span>{m.taskStatuses[t.status]}</span>
                      {t.error ? <span className="block text-[11px] text-[var(--danger)]">{t.error}</span> : null}
                    </td>
                    <td className="px-3 py-2 text-[var(--secondary)] xaf-tabular">{formatDateTime(t.updatedAt, lang)}</td>
                    <td className="px-3 py-2 text-right">
                      {t.status === 'queued' || t.status === 'running' ? (
                        <Button size="sm" variant="ghost" onClick={() => void handleCancelTask(t.id)}>{m.cancel}</Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Section>

      <ConfirmDialog
        open={confirmCancelAll}
        title={m.ai.cancelAll}
        body={m.ai.cancelAllConfirm}
        confirmLabel={m.confirm}
        cancelLabel={m.cancel}
        onConfirm={() => void handleCancelAll()}
        onCancel={() => setConfirmCancelAll(false)}
      />
    </div>
  );
}
