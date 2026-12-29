import { harvest, NO_SUBJECT, operationOf, redact, subjectOf, type Harvest } from '@/core/parse';
import type { CaptureBatch } from '@/core/types';
import { emit, EV, listen, type Envelope } from './channel';
import { readFiberTweet, readRelayTweets } from './fiber';

/** 私信、通知、书签、屏蔽和静音名单、账号设置等私密或与检测无关的响应不看 */
const IGNORE_OPS = /dm|message|inbox|chat|conversation|grok|notif|bookmark|mut(?:e|ing)|block|setting|account|password|session|payment|billing|passkey|email|phone|oauth|token|2fa/i;
const MAX_BYTES = 20_000_000;

let ready = false;
let diagnostics = false;
let samples = 0;
const waiting: Envelope[] = [];

function publish(source: CaptureBatch['source'], h: Harvest, parse: Envelope['parse'], raw?: unknown) {
  if (!h.users.length && !h.tweets.length && !parse.errors) return;
  const env: Envelope = { batch: { source, ...h }, parse };
  if (diagnostics && raw !== undefined && samples < 12) {
    samples++;
    env.sample = JSON.stringify({ op: h.op, source, body: redact(raw) }).slice(0, 200_000);
  }
  if (ready) emit(EV.batch, env);
  else if (waiting.length < 50) waiting.push(env);
}

/** data 是响应文本，或 X 已经解析好的对象（不重复解析） */
function digest(source: CaptureBatch['source'], url: string, data: unknown, body?: unknown) {
  if (typeof data === 'string' && (data.length < 20 || data.length > MAX_BYTES || !data.includes('"rest_id"'))) return;
  const op = operationOf(url);
  const t0 = performance.now();
  const parse = { ms: 0, bytes: typeof data === 'string' ? data.length : 0, errors: 0 };
  let json: unknown = typeof data === 'string' ? null : data;
  if (typeof data === 'string') {
    try { json = JSON.parse(data); } catch {
      // 流式响应一行一个 JSON
      const lines = data.split('\n').flatMap((l) => { try { return l.trim() ? [JSON.parse(l) as unknown] : []; } catch { return []; } });
      if (lines.length) json = lines; else parse.errors = 1;
    }
  }
  const empty: Harvest = { op, users: [], tweets: [], edges: [], list: null };
  let h = empty;
  let subject = subjectOf(url, body);
  // 名单随网页一起送来时，请求参数不一定读得到，用地址栏补
  if (source === 'ssr' && /follow/i.test(op) && !subject.id && !subject.handle) subject = { id: null, handle: /^\/(\w{1,15})\/(?:verified_followers|followers_you_follow|followers|following)\/?$/.exec(location.pathname)?.[1]?.toLowerCase() ?? null };
  try { if (json) h = harvest(json, { op, subject, now: Date.now() }); } catch { parse.errors = 1; }
  parse.ms = performance.now() - t0;
  publish(source, h, parse, json);
}
/** 让 X 自己的回调先跑完 */
const later = (fn: () => void) => setTimeout(() => { try { fn(); } catch { /* 解析失败不能影响 X */ } }, 0);

const wanted = (url: string) => {
  const op = operationOf(url);
  if (!op || IGNORE_OPS.test(op)) return false;
  try { return /(?:^|\.)(?:x|twitter)\.com$/.test(new URL(url, location.href).hostname); } catch { return false; }
};

function hookXhr() {
  const proto = XMLHttpRequest.prototype;
  const open = proto.open;
  proto.open = function (this: XMLHttpRequest, ...args: unknown[]) {
    try {
      const url = String(args[1]);
      if (wanted(url)) {
        this.addEventListener('load', () => {
          try {
            if (this.responseType === '' || this.responseType === 'text') { const text = this.responseText; later(() => digest('xhr', url, text)); }
            else if (this.responseType === 'json') { const json: unknown = this.response; later(() => digest('xhr', url, json)); }
          } catch { /* 读不到就算了 */ }
        }, { once: true });
      }
    } catch { /* 同上 */ }
    return Reflect.apply(open, this, args);
  } as typeof open;
}

function hookFetch() {
  const original = window.fetch;
  window.fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
    const result = Reflect.apply(original, this ?? window, args) as Promise<Response>;
    try {
      const [input, init] = args;
      const url = input instanceof Request ? input.url : String(input);
      if (wanted(url)) {
        // 不 await，也不改返回值：X 拿到的仍是原来的 Promise
        result.then((r) => (r.ok ? r.clone().text() : '')).then((text) => later(() => digest('fetch', url, text, init?.body))).catch(() => {});
      }
    } catch { /* 同上 */ }
    return result;
  };
}

/**
 * 新版前端首屏由服务器渲染，响应写在 HTML 内联脚本的 self.$R.tsr 数组里，不走 fetch。
 * 思路来自 twitter-web-exporter（MIT）：在它赋值前先占位，逐条旁听。
 */
function hookSsr() {
  const names = new Map<number, string>();
  const onMessage = (m: unknown) => {
    if (m === null || typeof m !== 'object') return;
    const { kind, requestId, name, key, result } = m as { kind?: unknown; requestId?: unknown; name?: unknown; key?: unknown; result?: { kind?: unknown; value?: unknown } };
    if (typeof requestId !== 'number') return;
    if (kind === 0 && typeof name === 'string') { names.set(requestId, name); return; }
    const op = names.get(requestId);
    if (kind !== 1 || !op || result?.kind !== 0 || typeof result.value !== 'string' || IGNORE_OPS.test(op)) return;
    const vars = typeof key === 'string' && key.includes('{') ? key.slice(key.indexOf('{')) : '';
    const text = result.value;
    later(() => digest('ssr', `https://x.com/graphql/ssr/${op}`, text, vars));
  };
  const wrap = (v: unknown) => {
    if (!Array.isArray(v)) return v;
    v.forEach((m) => { try { onMessage(m); } catch { /* 忽略 */ } });
    return new Proxy(v, {
      set(target, k, item) {
        try { onMessage(item); } catch { /* 忽略 */ }
        return Reflect.set(target, k, item);
      },
    });
  };
  const w = window as unknown as { $R?: Record<string, unknown> };
  const root = (w.$R ??= {});
  let refs = wrap(root.tsr);
  Object.defineProperty(root, 'tsr', { configurable: true, enumerable: true, get: () => refs, set: (v) => { refs = wrap(v); } });
}

function onNeed(ids: string[]) {
  const ctx = { op: '', subject: NO_SUBJECT, now: Date.now() };
  const left = new Set(ids.slice(0, 40).filter((x) => /^\d+$/.test(x)));
  let anchor: Element | null = null;
  const t0 = performance.now();
  const done = (h: Harvest) => publish('fiber', h, { ms: performance.now() - t0, bytes: 0, errors: 0 });
  for (const tid of [...left]) {
    const link = document.querySelector(`a[href*="/status/${tid}"], [data-href*="/status/${tid}"]`);
    const el = link?.closest('article, [data-href]') ?? link;
    if (!el) continue;
    anchor ??= el;
    const h = readFiberTweet(el, tid, ctx);
    if (h) { left.delete(tid); done(h); }
  }
  if (left.size && anchor) { const h = readRelayTweets(anchor, left, ctx); if (h) done(h); }
}

export function startCapture() {
  for (const hook of [hookXhr, hookFetch, hookSsr]) { try { hook(); } catch (e) { console.warn('[Art Filter for Twitter] 监听未启用', hook.name, e); } }
  listen(EV.ready, () => { ready = true; for (const e of waiting.splice(0)) emit(EV.batch, e); });
  listen<{ diagnostics: boolean }>(EV.config, (c) => { diagnostics = !!c?.diagnostics; if (!diagnostics) samples = 0; });
  listen<string[]>(EV.need, (ids) => { if (Array.isArray(ids)) later(() => onNeed(ids)); });
  emit(EV.hello);
}
