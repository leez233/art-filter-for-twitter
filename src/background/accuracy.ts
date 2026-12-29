import type { AccuracyOptions } from '@/app/api';
import { accuracyExport, summarizeAccuracy, type AccuracySample } from '@/core/accuracy';
import { ENGINE_VERSION, evaluate } from '@/core/detect';
import type { Settings } from '@/core/settings';
import { loadDossiers } from '@/db/dossier';
import type { AppDb } from '@/db/schema';

const BATCH_SIZE = 100;

async function collect(db: AppDb, viewer: string | null, settings: Settings, opts: AccuracyOptions, at: number) {
  const includeImported = opts?.includeImported === true;
  // 先从主键取名单。每批由 loadDossiers 内的 overridesFor 选出生效的指定。
  const ids = new Set<string>();
  for (const [scope, id] of await db.manual_overrides.toCollection().primaryKeys()) {
    if (scope === 'global' || scope === viewer) ids.add(id);
  }
  const pending = await db.pending_list.filter((e) => e.target === 'ai' || e.target === 'human').count();
  const samples: AccuracySample[] = [];
  const users = [...ids];
  let imported = 0, noProfile = 0;
  for (let i = 0; i < users.length; i += BATCH_SIZE) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, 0));
    const batch = users.slice(i, i + BATCH_SIZE);
    const dossiers = await loadDossiers(db, batch, viewer, at);
    noProfile += batch.length - dossiers.size;
    for (const dossier of dossiers.values()) {
      const { user, override } = dossier;
      if (!override) continue; // 读取期间可能已取消指定
      const isImported = override.note === '导入';
      if (isImported) {
        imported++;
        if (!includeImported) continue;
      }
      samples.push({
        userId: user.id, handle: user.handle, name: user.name, manual: override.classification, imported: isImported,
        verdict: evaluate({ ...dossier, override: null }, settings),
      });
    }
  }
  return { samples, counts: { at, engineVersion: ENGINE_VERSION, viewer, includeImported, imported, noProfile, pending } };
}

export async function getAccuracyStats(db: AppDb, viewer: string | null, settings: Settings, opts: AccuracyOptions, now = Date.now()) {
  const { samples, counts } = await collect(db, viewer, settings, opts, now);
  return summarizeAccuracy(samples, counts);
}

export async function exportAccuracyStats(db: AppDb, viewer: string | null, settings: Settings, opts: AccuracyOptions, now = Date.now()) {
  const { samples, counts } = await collect(db, viewer, settings, opts, now);
  return JSON.stringify(accuracyExport(samples, counts), null, 2);
}
