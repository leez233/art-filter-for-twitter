import type { HarvestContext } from '@/core/parse/harvest';
import { harvest, type Harvest } from '@/core/parse';

/**
 * 备用来源：监听没赶上首屏时，读页面内存里已有的数据。只在需要时、针对具体推文调用。
 * 旧版前端：推文对象在 React Fiber 的 props 里。新版前端：在 Relay store 里。
 */
type Obj = Record<string, unknown>;
const SKIP = new Set(['return', 'children', '_owner', 'stateNode', 'alternate', 'child', 'sibling']);
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object';

const fiberOf = (el: Element): Obj | null => {
  const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
  const f = key ? (el as unknown as Obj)[key] : null;
  return isObj(f) ? f : null;
};
const safeEntries = (o: Obj): [string, unknown][] =>
  Object.keys(o).flatMap((k) => { if (SKIP.has(k)) return []; try { return [[k, o[k]] as [string, unknown]]; } catch { return []; } });

/** 在 props 里找推文对象本身，找到再交给解析器，不遍历整棵树 */
function findTweet(start: unknown, tweetId: string, budget: { n: number }): Obj | null {
  const queue: [unknown, number][] = [[start, 0]];
  const seen = new Set<object>();
  while (queue.length && budget.n-- > 0) {
    const [o, depth] = queue.shift()!;
    if (!isObj(o) || seen.has(o) || o.nodeType || o.$$typeof) continue;
    seen.add(o);
    const own = o.rest_id === tweetId || o.id_str === tweetId;
    if (own && (o.legacy || o.details || o.full_text)) return o;
    if (depth < 6) for (const [, v] of safeEntries(o)) if (isObj(v)) queue.push([v, depth + 1]);
  }
  return null;
}
export function readFiberTweet(el: Element, tweetId: string, ctx: HarvestContext): Harvest | null {
  const budget = { n: 5000 };
  let f = fiberOf(el);
  for (let i = 0; f && i < 24 && budget.n > 0; i++) {
    const hit = findTweet(f.memoizedProps, tweetId, budget);
    if (hit) {
      const h = harvest(flatten(hit), ctx);
      return h.tweets.length ? h : null;
    }
    f = isObj(f.return) ? f.return : null;
  }
  return null;
}
/** 旧版前端把推文归一化了：作者平铺在 user 里。整理成接口的形状 */
function flatten(t: Obj): Obj {
  if (t.core || t.legacy || !isObj(t.user)) return t;
  const user = t.user;
  return { rest_id: t.id_str, legacy: t, core: { user_results: { result: { ...user, rest_id: user.id_str } } } };
}

interface RelaySource { getRecordIDs(): string[]; get(id: string): Obj | undefined }
let store: { getSource(): RelaySource } | null = null;
let tries = 0;
function findStore(el: Element) {
  let f = fiberOf(el);
  for (let i = 0; f && i < 60; i++) {
    const todo: [unknown, number][] = [[f.memoizedProps, 0], [f.memoizedState, 0]];
    const seen = new Set<object>();
    for (let n = 0; todo.length && n < 400; n++) {
      const [o, d] = todo.pop()!;
      if (!isObj(o) || seen.has(o) || o.nodeType) continue;
      seen.add(o);
      if (typeof o.getStore === 'function') return (o.getStore as () => { getSource(): RelaySource })();
      if (d < 4) for (const [, v] of safeEntries(o)) if (isObj(v)) todo.push([v, d + 1]);
    }
    f = isObj(f.return) ? f.return : null;
  }
  return null;
}
/** 只展开解析要用的字段，免得顺着引用拉出整条时间线 */
const FOLLOW = new Set(['core', 'user_results', 'result', 'tweet', 'details', 'legacy', 'media_entities2', 'url_entities', 'original_info', 'note_tweet', 'note_tweet_results', 'entity_set',
  'content_disclosure', 'ai_generated_disclosure', 'quoted_tweet_results', 'retweeted_status_results', 'reply_to_results', 'entities', 'hashtags', 'hashtag_entities', 'description', 'url', 'urls',
  'profile_bio', 'relationship_perspectives', 'relationship_counts', 'tweet_counts', 'website', 'location', 'verification', 'avatar', 'professional', 'category', 'pinned_items']);
/** Relay 用 __ref 互相引用，按需展开几层还原成接口形状 */
function unfold(src: RelaySource, rec: Obj | undefined, depth: number): Obj | undefined {
  if (!rec || depth < 0) return undefined;
  const out: Obj = {};
  for (const [k, v] of Object.entries(rec)) {
    if (k.startsWith('__') && k !== '__typename') continue;
    const name = k.split('(')[0]!;
    if (isObj(v) && (v.__ref || v.__refs) && !FOLLOW.has(name)) continue;
    if (isObj(v) && typeof v.__ref === 'string') out[name] = unfold(src, src.get(v.__ref), depth - 1);
    else if (isObj(v) && Array.isArray(v.__refs)) out[name] = v.__refs.slice(0, 20).map((r) => unfold(src, src.get(String(r)), depth - 1)).filter(Boolean);
    else out[name] = v;
  }
  return out;
}
/** 一次扫描 store，取出要找的几条推文 */
export function readRelayTweets(el: Element, ids: Set<string>, ctx: HarvestContext): Harvest | null {
  if (!store && tries < 20) { tries++; store = findStore(el); }
  if (!store) return null;
  try {
    const src = store.getSource();
    const found: Obj[] = [];
    for (const rid of src.getRecordIDs()) {
      const rec = src.get(rid);
      if (rec?.__typename !== 'Tweet' || !ids.has(String(rec.rest_id))) continue;
      const t = unfold(src, rec, 7);
      if (t) found.push(t);
      if (found.length >= ids.size) break;
    }
    const h = found.length ? harvest(found, ctx) : null;
    return h?.tweets.length ? h : null;
  } catch { store = null; return null; }
}
