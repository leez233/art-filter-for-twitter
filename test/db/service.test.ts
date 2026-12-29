import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createService } from '@/background/service';
import { DEFAULT_SETTINGS as S, newAiProfile } from '@/core/settings';
import { exportData, importData } from '@/db/maintain';
import { queryIds } from '@/background/query';
import { AppDb } from '@/db/schema';
import { tweet, user } from '../detect/helpers';

const area = () => {
  const m = new Map<string, unknown>();
  return {
    m, get: async (k?: string | string[] | null) => (k == null ? Object.fromEntries(m) : Object.fromEntries([k].flat().flatMap((x) => (m.has(x) ? [[x, m.get(x)]] : [])))),
    set: async (o: Record<string, unknown>) => { for (const [k, v] of Object.entries(o)) m.set(k, structuredClone(v)); }, remove: async (k: string | string[]) => { for (const x of [k].flat()) m.delete(x); },
  };
};
let db: AppDb, n = 0, local: ReturnType<typeof area>, asked = 0;
const within = <T>(p: Promise<T>, ms = 3000) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('后台卡死')), ms))]);

beforeEach(() => {
  db = new AppDb(`svc${n++}`); local = area(); asked = 0;
  vi.stubGlobal('chrome', {
    storage: { local, session: area() }, tabs: { query: async () => [], sendMessage: async () => undefined, update: async () => ({}) }, alarms: { get: async () => null, create: async () => {}, clear: async () => true },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {}, setTitle: async () => {} }, permissions: { contains: async () => true },
    windows: { create: async () => ({ id: 1, tabs: [{ id: 7 }] }), remove: async () => {}, get: async () => null, update: async () => {} }, runtime: { getManifest: () => ({ version: '0' }) },
  });
  vi.stubGlobal('fetch', async () => { asked++; return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ classification: 'unknown', ai_score: 20, human_score: 20, evidence: ['x'], counter_evidence: [], missing_information: [], requires_visual_review: false }) } }], usage: { prompt_tokens: 10, completion_tokens: 10 } }), { headers: { 'content-type': 'application/json' } }); });
});
afterEach(() => vi.unstubAllGlobals());

const row = (p = {}) => { const { viewerFollows: _a, followsViewer: _b, blocking: _c, muting: _d, ...u } = user({ bio: 'イラスト描く人。AIも少し触ってます', ...p }); return { ...u, handleLower: u.handle.toLowerCase(), firstSeen: 1, lastSeen: 1, previousHandles: [], lastSnapshot: null, model: null }; };

it('命中旧的模型结果时，抓取收尾不会把后台卡死', async () => {
  const p = { ...newAiProfile('p1'), baseUrl: 'https://api.example.com/v1', model: 'm' };
  local.m.set('xaf-settings', { ...S, ai: { ...S.ai, mode: 'all', profiles: [p], textProfileId: 'p1' } });
  const svc = createService(db);
  await svc.onRpc('setApiKey', ['p1', 'sk-synthetic'], 'global');
  await db.users.put(row());
  await db.tweets.bulkPut([1, 2, 3].map(() => { const t = tweet(); return { ...t, mediaKeys: t.media.map((m) => m.key), seenAt: 1 }; }));
  await within(svc.onRpc('analyze', ['u1', 'text'], 'global'));
  await vi.waitFor(async () => expect((await db.users.get('u1'))!.model).not.toBeNull(), 3000);
  expect(asked).toBe(1);
  await vi.waitFor(async () => expect(await db.ai_tasks.where('status').equals('done').count()).toBe(1), 3000);
  await db.users.update('u1', { model: null }); await db.ai_tasks.clear();
  await within(svc.onRpc('collectMore', ['u1'], 'me'));
  await within(svc.onPage({ type: 'collect', n: 3, end: 'bottom', hidden: false } as never, 7) as Promise<unknown>);
  await within(svc.onRpc('listTrusted', [], 'global') as Promise<unknown>);
  await vi.waitFor(async () => expect((await db.users.get('u1'))!.model).not.toBeNull(), 3000);
  expect(asked).toBe(1);
});

describe('备份', () => {
  const pixiv = { id: '1', total: 9, checked: 9, ai: 0, nonAi: 9, early: 0, at: 5 }, model = { classification: 'human' as const, aiScore: 0, humanScore: 90, evidence: [], counterEvidence: [], missingInformation: [], requiresVisualReview: false, usedVision: false, model: 'm', at: 5 };
  it('联网查来的带上；替换导入不清掉今天的额度', async () => {
    await db.users.put({ ...row({ id: '1' }), pixiv });
    const json = await exportData(db, S, { includeTweets: true }), other = new AppDb(`svc-b${n}`);
    await other.ai_usage.put({ day: 'd', profileId: 'p', requests: 9, promptTokens: 1, completionTokens: 1, errors: 0 } as never);
    await importData(other, json, 'replace');
    expect((await other.users.get('1'))!.pixiv).toEqual(pixiv); expect(await other.ai_usage.count()).toBe(1);
  });
  it('合并更新的备份：本机独有的结果留着，移出过的可信画师不回来', async () => {
    const other = new AppDb(`svc-c${n}`);
    await other.users.put({ ...row({ id: '1', handle: 'renamed' }), lastSeen: 9 });
    await other.trusted_artists.put({ userId: '1', handle: 'renamed', note: '', at: 3 });
    await other.taste.put({ userId: '1', liked: true, at: 3 });
    await db.users.put({ ...row({ id: '1' }), pixiv, model }); await db.trust_skip.put({ userId: '1', at: 4 }); await db.taste.put({ userId: '1', liked: false, at: 4 });
    await importData(db, await exportData(other, S, { includeTweets: true }), 'merge');
    expect(await db.users.get('1')).toMatchObject({ handle: 'renamed', pixiv, model }); expect(await db.trusted_artists.count()).toBe(0); expect((await db.taste.get('1'))!.liked).toBe(false);
  });
});

it('按粉丝数排序时，粉丝数未知的人排在最后，不会消失', async () => {
  await db.users.bulkPut([row({ id: '1', handle: 'a', followers: 5 }), row({ id: '2', handle: 'b' }), row({ id: '3', handle: 'c', followers: 9 })]);
  expect(await queryIds(db, { sort: 'followers' })).toEqual(['3', '1', '2']);
});
