import { reviveSettings, settingsSchema, type Settings } from '@/core/settings';
import type { PageSettings } from '@/page/protocol';

const KEY = 'xaf-settings';
let cached: Settings | null = null;

export async function getSettings(): Promise<Settings> {
  cached ??= reviveSettings((await chrome.storage.local.get(KEY))[KEY]);
  return cached;
}
export async function saveSettings(next: Settings): Promise<Settings> {
  const r = settingsSchema.safeParse(next);
  if (!r.success) throw new Error(`设置无效：${r.error.issues[0]?.path.join('.') ?? ''}`);
  await chrome.storage.local.set({ [KEY]: r.data });
  return (cached = r.data);
}
export const toPageSettings = ({ ai, customRules: _c, ruleWeights: _r, ...s }: Settings): PageSettings => ({ ...s, aiMode: ai.mode, aiVision: ai.send.images && !!ai.visionProfileId });
