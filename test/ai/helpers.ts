import 'fake-indexeddb/auto';
import { vi } from 'vitest';
import { createAiService, type AiStorage, type StorageLike } from '@/ai';
import { DEFAULT_SETTINGS, newAiProfile, type AiProfile, type Settings } from '@/core/settings';
import type { Dossier, ModelResult, Verdict, XTweet } from '@/core/types';
import { AppDb } from '@/db/schema';

export const KEY = 'sk-test-SECRET-1234567890';
export const T0 = new Date(2026, 5, 15, 12).getTime();

export const good = {
  classification: 'suspected_ai', ai_score: 60, human_score: 10, evidence: ['简介提到使用 NovelAI'],
  counter_evidence: [], missing_information: ['没有过程图'], requires_visual_review: false,
};

export const reply = (content: unknown, extra: object = {}) =>
  new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20 }, ...extra }));
export const failWith = (status: number, message: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error: { message } }), { status, headers });

export function memoryArea(): StorageLike & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = {};
  return {
    data,
    get: async (k) => (k === null ? { ...data } : k in data ? { [k]: structuredClone(data[k]) } : {}),
    set: async (items) => void Object.assign(data, structuredClone(items)),
    remove: async (k) => { for (const x of [k].flat()) delete data[x]; },
  };
}

export const tweet = (id: string, text: string, over: Partial<XTweet> = {}): XTweet => ({
  id, authorId: '9001', createdAt: T0 - 864e5, text, lang: 'ja', hashtags: [], links: [], isRetweet: false, isQuote: false, isReply: false,
  refTweetId: null, refAuthorId: null, media: [], aiDisclosed: null, aiSource: null, likes: null, views: null, ...over,
});
export const photo = (key: string, url = `https://pbs.twimg.com/media/${key}.jpg`) =>
  ({ key, type: 'photo' as const, url, width: 1000, height: 1000, alt: null });

export function dossier(id = '9001', over: Partial<Dossier> = {}): Dossier {
  return {
    user: {
      id, handle: 'sakura_draws', name: 'さくら🌸お仕事募集中', bio: 'イラスト描きます NovelAI', createdAt: T0 - 400 * 864e5, website: null, links: [],
      followers: 1000, following: 100, tweets: 500, media: 200, viewerFollows: true, followsViewer: false, blocking: false, muting: false,
      verified: null, professional: null, pinnedTweetId: null, avatar: null,
    },
    tweets: [tweet('1700000000000000001', '新作です', { authorId: id })],
    snapshots: [], social: { trustedFollowers: [], trustedRetweeters: [], retweetedAi: [] }, model: null, override: null, now: T0, ...over,
  };
}
export const verdict = (over: Partial<Verdict> = {}): Verdict => ({
  userId: '9001', classification: 'suspected_ai', aiScore: 50, humanScore: 0, coverage: 0.5, evidence: [], by: 'rules', at: T0, engineVersion: 1, ...over,
});

let n = 0;
export function setup(profile: Partial<AiProfile> = {}, ai: Partial<Settings['ai']> = {}) {
  const p: AiProfile = { ...newAiProfile('p1'), baseUrl: 'https://api.example.com', model: 'm1', ...profile };
  const settings: Settings = { ...structuredClone(DEFAULT_SETTINGS), ai: { ...structuredClone(DEFAULT_SETTINGS.ai), mode: 'manual', textProfileId: 'p1', profiles: [p], ...ai } };
  const db = new AppDb(`ai-test-${++n}`);
  const storage = { session: memoryArea(), local: memoryArea() } satisfies AiStorage;
  const fetch = vi.fn(async (_url: string, _init?: RequestInit): Promise<Response> => reply(JSON.stringify(good)));
  const clock = { t: T0 };
  const dossiers = new Map<string, Dossier>([['9001', dossier()]]);
  const onResult = vi.fn(async (_id: string, _r: ModelResult) => {});
  const onChange = vi.fn();
  const onSettled = vi.fn((_id: string) => {});
  const make = () => createAiService({
    db, getSettings: async () => structuredClone(settings), loadDossier: async (id) => dossiers.get(id) ?? null,
    onResult, onChange, onSettled, fetch, now: () => clock.t, storage,
  });
  const body = (i = 0) => JSON.parse(fetch.mock.calls[i]![1]!.body as string) as Record<string, any>;
  return { p, settings, db, storage, fetch, clock, dossiers, onResult, onChange, onSettled, make, svc: make(), body };
}

/** 永不返回，直到被中止 */
export const hang = (_u: string, init?: RequestInit) =>
  new Promise<Response>((_r, reject) => init!.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));

export const go = async (x: ReturnType<typeof setup>) => { await x.svc.enqueue('9001', 'text', { auto: false }); await x.svc.run(); };
