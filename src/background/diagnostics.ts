import type { Diagnostics, FieldCoverage } from '@/app/api';
import type { CaptureBatch } from '@/core/types';
import type { Envelope } from '@/page/channel';

const KEY = 'xaf-diagnostics', SAMPLES = 'xaf-samples';
const USER_FIELDS = ['name', 'bio', 'createdAt', 'website', 'location', 'links', 'followers', 'following', 'tweets', 'media', 'viewerFollows', 'followsViewer', 'blocking', 'muting', 'verified', 'professional', 'pinnedTweetId', 'avatar'] as const;
const TWEET_FIELDS = ['createdAt', 'lang', 'hashtags', 'links', 'media', 'refAuthorId', 'aiDisclosed', 'aiSource'] as const;
const zero = () => ({ batches: 0, users: 0, tweets: 0 });
const blank = (): Diagnostics => ({
  startedAt: Date.now(), sources: { xhr: zero(), fetch: zero(), ssr: zero(), fiber: zero() }, ops: [],
  userFields: USER_FIELDS.map((field) => ({ field, present: 0, total: 0 })), tweetFields: TWEET_FIELDS.map((field) => ({ field, present: 0, total: 0 })),
  disclosureSources: {}, parse: { errors: 0, totalMs: 0, maxMs: 0, bytes: 0 },
});
let state: Diagnostics | null = null;
const load = async () => (state ??= ((await chrome.storage.session.get(KEY))[KEY] as Diagnostics | undefined) ?? blank());
let timer: ReturnType<typeof setTimeout> | undefined;
const save = () => { timer ??= setTimeout(() => { timer = undefined; void chrome.storage.session.set({ [KEY]: state }); }, 2000); };

const has = (v: unknown) => v !== null && !(Array.isArray(v) && v.length === 0);
const count = (fields: FieldCoverage[], items: object[]) => {
  for (const f of fields) { f.total += items.length; f.present += items.filter((x) => has((x as Record<string, unknown>)[f.field])).length; }
};
const safe = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0);

export async function record(batch: CaptureBatch, parse: Partial<Envelope['parse']> | undefined, now: number) {
  const d = await load();
  const s = d.sources[batch.source];
  s.batches++; s.users += batch.users.length; s.tweets += batch.tweets.length;
  const op = batch.op || `(${batch.source})`;
  let o = d.ops.find((x) => x.op === op);
  if (!o && d.ops.length < 100) d.ops.push((o = { op, batches: 0, users: 0, tweets: 0, edges: 0, lastAt: 0 }));
  if (o) { o.batches++; o.users += batch.users.length; o.tweets += batch.tweets.length; o.edges += batch.edges.length; o.lastAt = now; }
  count(d.userFields, batch.users);
  count(d.tweetFields, batch.tweets);
  for (const t of batch.tweets) if (t.aiDisclosed) { const k = t.aiSource ?? '(未说明)'; if (k in d.disclosureSources || Object.keys(d.disclosureSources).length < 20) d.disclosureSources[k] = (d.disclosureSources[k] ?? 0) + 1; }
  const ms = safe(parse?.ms);
  d.parse.errors += safe(parse?.errors); d.parse.totalMs += ms; d.parse.maxMs = Math.max(d.parse.maxMs, ms); d.parse.bytes += safe(parse?.bytes);
  save();
}
/** 样本已在页面里脱敏，这里只留最近 12 份，关浏览器即清除 */
export async function keepSample(sample: string) {
  const list = ((await chrome.storage.session.get(SAMPLES))[SAMPLES] as string[] | undefined) ?? [];
  await chrome.storage.session.set({ [SAMPLES]: [...list, sample.slice(0, 200_000)].slice(-12) });
}
export const getDiagnostics = load;
export async function resetDiagnostics() { state = blank(); await chrome.storage.session.set({ [KEY]: state, [SAMPLES]: [] }); }
export async function exportSample(): Promise<string> {
  const list = ((await chrome.storage.session.get(SAMPLES))[SAMPLES] as string[] | undefined) ?? [];
  const samples = list.map((s) => { try { return JSON.parse(s) as unknown; } catch { return '(样本过长，已截断)'; } });
  return JSON.stringify({ note: '已脱敏：只有结构、类型和字段有无', version: chrome.runtime.getManifest().version, diagnostics: await load(), samples }, null, 1);
}
