import type { AiProfile } from '@/core/settings';
import { AiError, scrub } from './errors';
import { ADAPTERS, authHeaders, WIRE_NAME, wireOf, type Quirks } from './formats';
import type { ChatMessage } from './prompt';
import { baseCandidates, normalizeBaseUrl } from './url';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** 每次真正发请求前调用；额度用完时抛出 AiError('budget') */
export type Meter = (estimatedPromptTokens: number) => Promise<Settle>;
export type Settle = (r: { error: boolean; promptTokens: number; completionTokens: number; cachedTokens?: number }) => Promise<void>;

interface Common { profile: AiProfile; key: string | null; signal: AbortSignal }

const STATUS: Record<number, string> = {
  400: '接口不接受这个请求',
  401: '密钥无效或已过期',
  402: '账户余额不足',
  403: '没有权限使用这个接口或模型',
  404: '接口地址或模型不存在',
  413: '发送的内容太大',
  429: '请求太频繁，被接口限流',
};

const estimate = (messages: ChatMessage[]) => {
  let n = 0;
  const add = (s: string) => {
    for (const c of s) n += c.charCodeAt(0) < 128 ? 0.3 : 1;
  };
  for (const m of messages) {
    if (typeof m.content === 'string') add(m.content);
    else for (const p of m.content) p.type === 'text' ? add(p.text) : (n += 800);
  }
  return Math.ceil(n);
};

export function parseRetryAfter(value: string | null, now: number): number | undefined {
  if (!value) return undefined;
  const sec = Number(value);
  const ms = Number.isFinite(sec) ? sec * 1000 : Date.parse(value) - now;
  return Number.isFinite(ms) && ms > 0 ? Math.min(ms, 864e5) : undefined;
}

const errorText = (body: string): string => {
  try {
    const j = JSON.parse(body) as { error?: { message?: unknown; code?: unknown; param?: unknown } | string; message?: unknown; detail?: unknown };
    const e = j.error;
    if (typeof e === 'string') return e;
    const parts = [e?.message, e?.code, e?.param, j.message, j.detail].filter((x) => x != null && x !== '');
    return parts.length ? parts.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') : body;
  } catch {
    // 网关的 HTML 错误页对用户没用
    return /^\s*</.test(body) ? '' : body;
  }
};

export function createClient(deps: { fetch: FetchLike; now: () => number }) {
  const quirks = new Map<string, Quirks>();
  const quirkOf = (p: AiProfile) => {
    const id = `${p.id}|${p.baseUrl}|${p.model}|${wireOf(p)}`;
    let q = quirks.get(id);
    if (!q) quirks.set(id, (q = {}));
    return q;
  };

  async function request(url: string, body: unknown, { profile, key, signal }: Common) {
    if (signal.aborted) throw new AiError('cancelled', '已取消');
    const ctl = new AbortController();
    const abort = () => ctl.abort();
    signal.addEventListener('abort', abort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctl.abort();
    }, profile.timeoutSec * 1000);
    try {
      const res = await deps.fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...authHeaders(wireOf(profile), url, key) },
        body: body ? JSON.stringify(body) : undefined,
        // 不跟随跳转，密钥不会被带到别的主机
        redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: ctl.signal,
      });
      return { status: res.status, retryAfter: res.headers.get('retry-after'), text: await res.text() };
    } catch (e) {
      if (signal.aborted) throw new AiError('cancelled', '已取消');
      if (timedOut) throw new AiError('retry', `超过 ${profile.timeoutSec} 秒没有完成，已超时`);
      throw new AiError('retry', `连不上接口。请检查网络、地址，以及是否已允许扩展访问该域名（${scrub(e instanceof Error ? e.message : String(e), key, 100)}）`);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }

  function httpError(status: number, body: string, retryAfter: string | null, key: string | null): AiError {
    const detail = scrub(errorText(body), key);
    const message = `${STATUS[status] ?? (status >= 500 ? '接口服务器出错' : '接口返回错误')}（HTTP ${status}）${detail ? `：${detail}` : ''}`;
    // 有的服务用 429 表示欠费，重试没有意义
    if (status === 429 && /insufficient_quota|insufficient balance|余额不足|欠费/i.test(body)) return new AiError('pause', `账户额度不足（HTTP 429）${detail ? `：${detail}` : ''}`);
    if (/credit balance is too low/i.test(body)) return new AiError('pause', 'Claude 账户余额不足，请到控制台充值（这是服务商的余额，不是插件的每日上限）');
    if ([401, 402, 403, 404].includes(status)) return new AiError('pause', message);
    if (status === 429 || status === 408 || status >= 500) {
      return new AiError('retry', message, { retryAfterMs: parseRetryAfter(retryAfter, deps.now()), throttled: status === 429 || status === 503 });
    }
    return new AiError('fatal', message);
  }

  /** 按报错内容去掉不支持的参数。返回 false 表示没有可降级的 */
  function downgrade(q: Quirks, sent: Record<string, unknown>, body: string): boolean {
    const s = errorText(body);
    const unsupported = /unsupported|not support|unrecogni[sz]ed|unknown|unexpected|not permitted|not allowed|extra (inputs|fields)|instead|不支持/i.test(s);
    // 两种写法各试一次；都不行就报错，绝不发没有上限的请求
    if (/max_(completion_)?tokens/i.test(s) && unsupported && 'max_tokens' in sent) return (q.completionTokens = true);
    if (/cache_control/i.test(s) && !q.noCache && 'system' in sent) return (q.noCache = true);
    if (/temperature/i.test(s) && !q.noTemperature && ('temperature' in sent || 'generationConfig' in sent)) return (q.noTemperature = true);
    if (/response_format|json_?schema|structured|guided|grammar|output_config|output format|text\.format|responseMimeType|response_mime_type/i.test(s) && !q.noFormat && ('response_format' in sent || 'output_config' in sent || 'text' in sent || 'generationConfig' in sent)) return (q.noFormat = true);
    return false;
  }

  /** 发一次对话。参数降级和 404 换地址时会多发几次，每次都计入额度 */
  async function chat(messages: ChatMessage[], opts: Common & { meter: Meter }): Promise<{ content: string; truncated: boolean }> {
    const { profile, key } = opts;
    const wire = wireOf(profile), api = ADAPTERS[wire];
    const q = quirkOf(profile);
    const bases = q.base ? [q.base] : baseCandidates(normalizeBaseUrl(profile.baseUrl));
    const est = estimate(messages);
    const count = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : fallback);
    let at = 0;
    for (;;) {
      const base = bases[at]!;
      const body = api.body(profile, messages, q, base);
      const settle = await opts.meter(est);
      let r: Awaited<ReturnType<typeof request>>;
      try {
        r = await request(base + api.path(profile), body, opts);
      } catch (e) {
        // 超时或断线时对方可能已经计费，保留估算值
        await settle({ error: !(e instanceof AiError && e.kind === 'cancelled'), promptTokens: est, completionTokens: 0 });
        throw e;
      }
      if (r.status < 200 || r.status >= 300) {
        await settle({ error: true, promptTokens: 0, completionTokens: 0 });
        if ((r.status === 400 || r.status === 422) && downgrade(q, body, r.text)) continue;
        if ((r.status === 404 || r.status === 405) && at + 1 < bases.length) {
          at++;
          continue;
        }
        throw httpError(r.status, r.text, r.retryAfter, key);
      }
      let json: Record<string, any> | null = null;
      try {
        json = JSON.parse(r.text);
      } catch { /* 下面统一处理 */ }
      const got = json && typeof json === 'object' ? api.read(json) : null;
      await settle({
        error: !got,
        promptTokens: count(got?.prompt, est),
        completionTokens: count(got?.completion, estimate([{ role: 'user', content: got?.content ?? '' }])),
        cachedTokens: count(got?.cached, 0),
      });
      if (!got) {
        // 有的中转站用 200 返回错误
        if (json?.error) {
          const code = Number(json.error.code);
          throw httpError(code >= 400 && code < 600 ? code : 502, r.text, r.retryAfter, key);
        }
        throw new AiError('fatal', `返回的内容不是 ${WIRE_NAME[wire]} 格式，请检查接口地址和接口格式`);
      }
      q.base = base;
      if (got.stop === 'refusal') throw new AiError('fatal', '模型拒绝回答');
      if (got.stop === 'schema') throw new AiError('retry', '模型的回答不符合格式');
      return { content: got.content, truncated: got.truncated };
    }
  }

  async function models(opts: Common): Promise<string[]> {
    const bases = baseCandidates(normalizeBaseUrl(opts.profile.baseUrl));
    for (let i = 0; ; i++) {
      const native = wireOf(opts.profile) === 'gemini';
      const r = await request(`${bases[i]!}/models${native ? '?pageSize=1000' : ''}`, undefined, opts);
      if (r.status === 404 && i + 1 < bases.length) continue;
      if (r.status < 200 || r.status >= 300) throw httpError(r.status, r.text, r.retryAfter, opts.key);
      let json: unknown = null;
      try {
        json = JSON.parse(r.text);
      } catch { /* 下面统一处理 */ }
      const o = json as { data?: unknown; models?: unknown } | null;
      const rows = Array.isArray(json) ? json : Array.isArray(o?.data) ? o.data : Array.isArray(o?.models) ? o.models : null;
      if (!rows) throw new AiError('fatal', '接口没有返回模型列表，请手动填写模型名');
      const ids = rows.map((m: { id?: unknown; name?: unknown } | null) => m?.id ?? m?.name).filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 120).map((x) => (native ? x.replace(/^models\//, '') : x));
      return [...new Set(ids)].sort().slice(0, 1000);
    }
  }

  return { chat, models };
}
