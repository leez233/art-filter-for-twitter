import type { BatchEstimate, BatchTarget } from '@/app/api';
import { localDay, type AiKind, type AiService } from '@/ai';
import { overridesFor } from '@/db/dossier';
import type { AppDb } from '@/db/schema';
import { queryIds } from './query';

const MAX_BATCH = 5000;
/** 每百万 token 美元价：输入、输出。只写核对过官方页面的（2026-12-28） */
const PRICES: Record<string, readonly [number, number]> = { 'claude-haiku-5-5': [0.1, 0.5] };
/** 还没有用量记录时的估计值 */
const FALLBACK = { text: [3000, 1500], vision: [6000, 1800] } as const;

export async function resolveTarget(db: AppDb, target: BatchTarget, viewer: string | null) {
  const all = 'ids' in target ? [...new Set(target.ids.map(String))] : await queryIds(db, target.query);
  const manual = await overridesFor(db, all, viewer);
  return { matched: all.length, manual: manual.size, ids: all.filter((id) => !manual.has(id)).slice(0, MAX_BATCH) };
}

export async function estimate(db: AppDb, ai: AiService, target: BatchTarget, kind: AiKind, viewer: string | null, now: number): Promise<BatchEstimate> {
  const { matched, manual, ids } = await resolveTarget(db, target, viewer);
  const p = await ai.profileFor(kind);
  const base = { matched, manual, eligible: ids.length };
  if (typeof p === 'string') return { ...base, profile: null, leftToday: null, tokens: 0, usd: null, error: p };
  const usage = (await ai.usage(30)).filter((u) => u.profileId === p.id);
  const ok = usage.reduce((a, u) => a + u.requests - u.errors, 0);
  // 用这个配置最近的真实平均用量来估；看图的更贵，至少按估计值算
  const mean = (k: 'promptTokens' | 'completionTokens', i: 0 | 1) => {
    const avg = ok >= 5 ? usage.reduce((a, u) => a + u[k], 0) / ok : FALLBACK[kind][i];
    return kind === 'vision' ? Math.max(avg, FALLBACK.vision[i]) : avg;
  };
  const input = mean('promptTokens', 0) * ids.length, output = mean('completionTokens', 1) * ids.length;
  const price = PRICES[p.model];
  const used = usage.find((u) => u.day === localDay(now))?.requests ?? 0;
  return {
    ...base, profile: { name: p.name, model: p.model }, leftToday: p.dailyRequests > 0 ? Math.max(0, p.dailyRequests - used) : null,
    tokens: Math.round(input + output), usd: price ? (input * price[0] + output * price[1]) / 1e6 : null, error: null,
  };
}
