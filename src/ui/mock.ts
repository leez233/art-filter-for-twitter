import type { AppApi, AiTaskView, Overview, UserDetail, UserQuery, UserRow } from '@/app/api';
import { DEFAULT_SETTINGS, newAiProfile } from '@/core/settings';
import type { CustomRule, Settings } from '@/core/settings';
import { CLASSES } from '@/core/types';
import type { Classification } from '@/core/types';
import {
  INITIAL_BUILTIN_RULES,
  createMockAccuracyExport,
  createMockAccuracyReport,
  createSeedDetails,
  createSeedDiagnostics,
  createSeedOverrides,
  createSeedTasks,
  createSeedTrusted,
  createSeedUsage,
} from './mockData';

let settings: Settings = structuredClone({
  ...DEFAULT_SETTINGS,
  customRules: [
    {
      id: 'custom-mock-1',
      name: '示例：简介含常见提示词站',
      enabled: true,
      target: 'bio',
      pattern: 'promptbase',
      isRegex: false,
      side: 'ai',
      weight: 30,
    },
  ],
  ai: {
    ...DEFAULT_SETTINGS.ai,
    mode: 'manual',
    textProfileId: 'prof-default',
    profiles: [
      {
        ...newAiProfile('prof-default'),
        name: '本地预览接口 (示例)',
        baseUrl: 'http://localhost:11434/v1',
        model: 'qwen2.5:14b',
        vision: false,
      },
    ],
  },
});

let details = createSeedDetails();
let trusted = createSeedTrusted();
let overrides = createSeedOverrides();
let tasks = createSeedTasks();
let usage = createSeedUsage();
let diagnostics = createSeedDiagnostics();
const apiKeys = new Map<string, string>([['prof-default', 'mock-key']]);

function toRow(d: UserDetail): UserRow {
  return {
    id: d.user.id,
    handle: d.user.handle,
    name: d.user.name,
    avatar: d.user.avatar,
    classification: d.verdict.classification,
    by: d.verdict.by,
    aiScore: d.verdict.aiScore,
    humanScore: d.verdict.humanScore,
    coverage: d.verdict.coverage,
    mediaPerDay30: d.rate.d30,
    media: d.user.media,
    followers: d.user.followers,
    trustedFollowers: d.trustedFollowers.length,
    reasons: d.verdict.evidence.slice(0, 3).map((e) => e.detail),
    lastSeen: d.verdict.at,
    discovery: d.verdict.classification === 'human' ? { tier: 'rising', score: 62, quality: 8, chinese: false, nonAi: true, medianLikes: 1800, reasons: ['模型看图 8/10', '作品点赞中位数 1800，粉丝只有 5000'] } : null,
    liked: null,
  };
}

function parseHandles(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/(?:https?:\/\/(?:x|twitter)\.com\/)?@?([A-Za-z0-9_]{1,30})/i);
    if (m?.[1]) out.push(m[1].toLowerCase());
  }
  return out;
}

export const mockApi: AppApi = {
  async getSettings() {
    return structuredClone(settings);
  },

  async patchSettings(patch) {
    settings = {
      ...settings,
      ...patch,
      actions: patch.actions ? { ...settings.actions, ...patch.actions } : settings.actions,
      thresholds: patch.thresholds ? { ...settings.thresholds, ...patch.thresholds } : settings.thresholds,
      ruleWeights: patch.ruleWeights ? { ...patch.ruleWeights } : settings.ruleWeights,
      customRules: patch.customRules ? structuredClone(patch.customRules) : settings.customRules,
      ai: patch.ai ? structuredClone(patch.ai) : settings.ai,
    };
    return structuredClone(settings);
  },

  async listBuiltinRules() {
    return structuredClone(INITIAL_BUILTIN_RULES);
  },

  async testRule(rule: CustomRule, sample: string) {
    if (!rule.pattern.trim()) return { matched: null, error: 'Empty pattern' };
    try {
      if (rule.isRegex) {
        const re = new RegExp(rule.pattern, 'i');
        const m = sample.match(re);
        return { matched: m ? m[0] : null, error: null };
      }
      const idx = sample.toLowerCase().indexOf(rule.pattern.toLowerCase());
      return { matched: idx >= 0 ? sample.slice(idx, idx + rule.pattern.length) : null, error: null };
    } catch (err) {
      return { matched: null, error: err instanceof Error ? err.message : String(err) };
    }
  },

  async getOverview(): Promise<Overview> {
    const byClass = Object.fromEntries(CLASSES.map((c) => [c, 0])) as Record<Classification, number>;
    for (const d of details) {
      byClass[d.verdict.classification] = (byClass[d.verdict.classification] ?? 0) + 1;
    }
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayUsage = usage.filter((u) => u.day === todayStr);
    const activeProfile = settings.ai.profiles.find((p) => p.id === settings.ai.textProfileId) ?? settings.ai.profiles[0];
    return {
      users: details.length,
      tweets: details.reduce((s, d) => s + d.seenTweets, 0),
      snapshots: details.reduce((s, d) => s + d.snapshots.length, 0),
      edges: details.reduce((s, d) => s + d.relations.length, 0),
      trusted: trusted.length,
      overrides: overrides.length,
      byClass,
      aiToday: {
        requests: todayUsage.reduce((s, u) => s + u.requests, 0),
        tokens: todayUsage.reduce((s, u) => s + u.promptTokens + u.completionTokens, 0),
        limit: activeProfile?.dailyRequests ?? 50,
      },
      queue: {
        queued: tasks.filter((t) => t.status === 'queued').length,
        running: tasks.filter((t) => t.status === 'running').length,
        failed: tasks.filter((t) => t.status === 'failed').length,
      },
      dbBytes: 1_842_000,
    };
  },

  async getPageStats() {
    return { scanned: 48, marked: 11, hidden: 0 };
  },

  async queryUsers(q: UserQuery) {
    let list = details.slice();
    if (q.search?.trim()) {
      const s = q.search.trim().toLowerCase();
      list = list.filter((d) => d.user.handle.toLowerCase().includes(s) || (d.user.name ?? '').toLowerCase().includes(s));
    }
    if (q.classification && q.classification !== 'all') {
      list = list.filter((d) => d.verdict.classification === q.classification);
    }
    if (q.evidence && q.evidence !== 'all') {
      list = list.filter((d) => d.verdict.evidence.some((e) => e.source === q.evidence));
    }
    if (q.by && q.by !== 'all') {
      list = list.filter((d) => d.verdict.by === q.by);
    }
    const rows = list.map(toRow).filter((r) => !q.tier || (q.tier === 'any' ? !!r.discovery?.tier : r.discovery?.tier === q.tier));
    const sort = q.sort ?? 'lastSeen';
    const dir = q.desc === false ? 1 : -1;
    rows.sort((a, b) => {
      if (sort === 'handle') return a.handle.localeCompare(b.handle) * dir;
      const val = (r: UserRow) => (sort === 'discoverScore' ? r.discovery?.score : r[sort]) ?? -Infinity;
      const av = val(a);
      const bv = val(b);
      return (av - bv) * dir;
    });
    const offset = q.offset ?? 0;
    const limit = q.limit ?? 25;
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  },

  async getUser(idOrHandle) {
    const key = idOrHandle.toLowerCase();
    const found = details.find((d) => d.user.id === idOrHandle || d.user.handle.toLowerCase() === key);
    return found ? structuredClone(found) : null;
  },

  async setOverride(userIds, classification, note = '') {
    const now = Date.now();
    for (const id of userIds) {
      const d = details.find((u) => u.user.id === id);
      if (!d) continue;
      if (classification === null) {
        d.override = null;
        overrides = overrides.filter((o) => o.userId !== id);
        d.verdict = { ...d.verdict, by: 'rules', at: now };
      } else {
        const ov = { scope: 'global', userId: id, handle: d.user.handle, classification, note, at: now };
        d.override = ov;
        overrides = [...overrides.filter((o) => o.userId !== id), ov];
        d.verdict = { ...d.verdict, classification, by: 'user', at: now };
      }
    }
  },

  async listOverrides() {
    return structuredClone(overrides);
  },

  async removeOverride(scope, userId) {
    overrides = overrides.filter((o) => !(o.scope === scope && o.userId === userId));
    const d = details.find((u) => u.user.id === userId);
    if (d) {
      d.override = null;
      d.verdict = { ...d.verdict, by: 'rules', at: Date.now() };
    }
  },

  async recompute(userIds) {
    return userIds ? userIds.length : details.length;
  },

  async listTrusted() {
    return structuredClone(trusted);
  },

  async setTrusted(userId, isTrustedFlag, note = '') {
    const d = details.find((u) => u.user.id === userId);
    if (d) d.isTrusted = isTrustedFlag;
    if (isTrustedFlag) {
      const handle = d?.user.handle ?? userId;
      trusted = [...trusted.filter((t) => t.userId !== userId), { userId, handle, note, at: Date.now(), followingKnown: 0 }];
    } else {
      trusted = trusted.filter((t) => t.userId !== userId);
    }
  },

  async importList(list) {
    const handles = parseHandles(list.text);
    let added = 0;
    let updated = 0;
    const now = Date.now();
    for (const h of handles) {
      if (list.target === 'trusted') {
        const exists = trusted.some((t) => t.handle.toLowerCase() === h);
        if (exists) {
          updated += 1;
        } else {
          trusted.push({ userId: `imp-${h}`, handle: h, note: '', at: now, followingKnown: 0 });
          added += 1;
        }
      } else {
        const exists = overrides.some((o) => o.handle.toLowerCase() === h);
        const ov = { scope: 'global', userId: `imp-${h}`, handle: h, classification: list.target, note: '', at: now };
        overrides = [...overrides.filter((o) => o.handle.toLowerCase() !== h), ov];
        if (exists) updated += 1;
        else added += 1;
      }
    }
    return { added, updated, skipped: Math.max(0, list.text.split(/\r?\n/).filter((l) => l.trim()).length - handles.length) };
  },

  async setApiKey(profileId, key) {
    if (key === null || !key.trim()) apiKeys.delete(profileId);
    else apiKeys.set(profileId, key.trim());
  },

  async hasApiKey(profileId) {
    return apiKeys.has(profileId);
  },

  async testAiProfile(profileId) {
    const prof = settings.ai.profiles.find((p) => p.id === profileId);
    if (!prof) return { ok: false, message: 'Profile not found', ms: 12 };
    return { ok: true, message: `Connected to ${prof.baseUrl || 'mock'} (${prof.model || 'default'})`, ms: 142 };
  },

  async listModels() {
    return ['qwen2.5:14b', 'gpt-4o-mini', 'claude-3-5-sonnet', 'gemini-2.0-flash'];
  },

  async analyze(userId, kind): Promise<AiTaskView> {
    const d = details.find((u) => u.user.id === userId);
    const now = Date.now();
    const task: AiTaskView = {
      id: `task-${now}`, userId, handle: d?.user.handle ?? null, kind, status: 'queued',
      attempts: 0, error: null, createdAt: now, updatedAt: now,
    };
    tasks = [task, ...tasks];
    if (d) d.aiTask = task;
    return structuredClone(task);
  },

  async listTasks() {
    return structuredClone(tasks);
  },

  async reanalyze() {
    return { modelSkipped: null };
  },
  async setTaste() {},
  async collectMore() {},
  async deepAnalyze() {},
  async showCollector() {},
  async resetUser(who: string) { return who; },
  async checkPixiv() {
    return { id: '1', total: 60, checked: 48, ai: 0, nonAi: 48, early: 0, at: Date.now() };
  },
  async estimateBatch(target) {
    const n = 'ids' in target ? target.ids.length : 12;
    return { matched: n, manual: 0, eligible: n, profile: { name: 'Claude', model: 'claude-haiku-5-5' }, leftToday: 950, tokens: n * 4500, usd: n * 0.00105, error: null };
  },
  async analyzeBatch(target) {
    return { queued: 'ids' in target ? target.ids.length : 12, reused: 0, skipped: 0 };
  },
  async cancelTasks(ids) {
    let count = 0;
    const set = ids ? new Set(ids) : null;
    tasks = tasks.map((t) => {
      const match = set ? set.has(t.id) : t.status === 'queued' || t.status === 'running';
      if (match && (t.status === 'queued' || t.status === 'running')) {
        count += 1;
        return { ...t, status: 'cancelled', updatedAt: Date.now() };
      }
      return t;
    });
    return count;
  },

  async getAiUsage(days) {
    return structuredClone(usage.slice(0, Math.max(1, days)));
  },

  async exportData(opts) {
    return JSON.stringify({ exportedAt: Date.now(), includeTweets: opts.includeTweets, users: details.map((d) => d.user), overrides, trusted }, null, 2);
  },

  async importData(json, mode) {
    const parsed = JSON.parse(json) as { users?: unknown[] };
    const count = Array.isArray(parsed.users) ? parsed.users.length : 0;
    if (mode === 'replace') {
      details = createSeedDetails();
    }
    return { added: count, updated: 0, skipped: 0 };
  },

  async cleanup() {
    return { removedUsers: 2, removedTweets: 18 };
  },

  async wipe() {
    details = [];
    trusted = [];
    overrides = [];
    tasks = [];
    usage = [];
  },

  async getDiagnostics() {
    return structuredClone(diagnostics);
  },

  async resetDiagnostics() {
    diagnostics = {
      startedAt: Date.now(),
      sources: { xhr: { batches: 0, users: 0, tweets: 0 }, fetch: { batches: 0, users: 0, tweets: 0 }, ssr: { batches: 0, users: 0, tweets: 0 }, fiber: { batches: 0, users: 0, tweets: 0 } },
      ops: [], userFields: [], tweetFields: [], disclosureSources: {},
      parse: { errors: 0, totalMs: 0, maxMs: 0, bytes: 0 },
    };
  },

  async exportDebugSample() {
    return JSON.stringify({ redacted: true, generatedAt: Date.now(), fields: { user: ['id', 'handle', 'bio', 'media', 'followers'], tweet: ['id', 'text', 'media', 'aiDisclosed'] } }, null, 2);
  },

  async getAccuracyStats(opts) {
    return createMockAccuracyReport(opts.includeImported);
  },

  async exportAccuracyStats(opts) {
    return createMockAccuracyExport(opts.includeImported);
  },
};
