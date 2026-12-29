import type { AiProfile } from '@/core/settings';
import { contentText, OUTPUT_JSON_SCHEMA } from './parse';
import type { ChatMessage, ContentPart } from './prompt';

/** 四种主流接口格式。字段按各家官方文档核对于 2026-12-29 */
export type Wire = 'chat' | 'anthropic' | 'responses' | 'gemini';
export const WIRE_NAME: Record<Wire, string> = { chat: 'Chat Completions', anthropic: 'Claude Messages', responses: 'OpenAI Responses', gemini: 'Gemini' };
/** 某个接口不支持哪些参数，只记在内存 */
export interface Quirks { base?: string; noFormat?: boolean; noTemperature?: boolean; completionTokens?: boolean; noCache?: boolean }
export interface Reply { content: string; truncated: boolean; prompt: unknown; completion: unknown; cached: unknown; stop: 'refusal' | 'schema' | null }

/** 自动识别只看地址；中转站的地址看不出来时按最通用的 Chat Completions */
export function wireOf(p: Pick<AiProfile, 'baseUrl'> & { apiFormat?: AiProfile['apiFormat'] }): Wire {
  if (p.apiFormat && p.apiFormat !== 'auto') return p.apiFormat;
  let u: URL;
  try { u = new URL(p.baseUrl.trim()); } catch { return 'chat'; }
  const path = u.pathname.replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(path)) return 'chat';
  if (u.hostname === 'api.anthropic.com' || /\/messages$/i.test(path)) return 'anthropic';
  if (/\/responses$/i.test(path)) return 'responses';
  if (/:generateContent$/i.test(path) || (u.hostname === 'generativelanguage.googleapis.com' && !/\/openai/i.test(path))) return 'gemini';
  return 'chat';
}

const hostOf = (url: string) => new URL(url).hostname;
export function authHeaders(wire: Wire, url: string, key: string | null): Record<string, string> {
  const official = hostOf(url) === 'api.anthropic.com';
  return {
    // Claude 要求浏览器直连的请求明确声明
    ...(official && { 'anthropic-dangerous-direct-browser-access': 'true' }),
    ...(wire === 'anthropic' && { 'anthropic-version': '2023-06-01' }),
    ...(key && (wire === 'gemini' ? { 'x-goog-api-key': key }
      // 中转站有的认 x-api-key，有的认 Bearer，两个都带
      : wire === 'anthropic' ? { 'x-api-key': key, ...(!official && { authorization: `Bearer ${key}` }) }
        : { authorization: `Bearer ${key}` })),
  };
}

const systemOf = (ms: ChatMessage[]) => ms.filter((m) => m.role === 'system').map((m) => contentText(m.content)).join('\n');
const parts = (ms: ChatMessage[]): ContentPart[] => ms.filter((m) => m.role === 'user').flatMap((m): ContentPart[] => (typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content));
const inline = (url: string) => { const m = /^data:([^;,]+);base64,(.+)$/s.exec(url); return m && { type: m[1]!, data: m[2]! }; };

type Json = Record<string, any>;
interface Adapter {
  path(p: AiProfile): string;
  body(p: AiProfile, ms: ChatMessage[], q: Quirks, base: string): Json;
  /** 不是这种格式时返回 null */
  read(j: Json): Reply | null;
}
const textOf = (list: unknown, ok: (x: Json) => boolean) => (Array.isArray(list) ? (list as Json[]).filter((x) => x && ok(x) && typeof x.text === 'string').map((x) => x.text as string).join('') : '');
const temp = (p: AiProfile, q: Quirks) => (p.temperature !== null && !q.noTemperature ? { temperature: p.temperature } : {});
const strict = (p: AiProfile, q: Quirks) => p.structuredOutput && !q.noFormat;
/** 说明相同的请求尽量分到一起，提高缓存命中。只发给 OpenAI 自家，别家可能不认 */
const cacheKey = (base: string) => (hostOf(base) === 'api.openai.com' ? { prompt_cache_key: 'x-art-filter' } : {});

export const ADAPTERS: Record<Wire, Adapter> = {
  chat: {
    path: () => '/chat/completions',
    body: (p, messages, q, base) => ({
      model: p.model, messages, stream: false, ...cacheKey(base),
      [q.completionTokens ? 'max_completion_tokens' : 'max_tokens']: p.maxTokens, ...temp(p, q),
      ...(strict(p, q) && { response_format: { type: 'json_schema', json_schema: { name: 'art_account_review', strict: true, schema: OUTPUT_JSON_SCHEMA } } }),
    }),
    read(j) {
      const c = j.choices?.[0];
      if (!c) return null;
      const content = contentText(c.message?.content);
      // DeepSeek 用自己的字段名
      return { content, truncated: c.finish_reason === 'length', prompt: j.usage?.prompt_tokens, completion: j.usage?.completion_tokens, cached: j.usage?.prompt_tokens_details?.cached_tokens ?? j.usage?.prompt_cache_hit_tokens, stop: !content.trim() && typeof c.message?.refusal === 'string' ? 'refusal' : null };
    },
  },
  anthropic: {
    path: () => '/messages',
    body: (p, ms, q) => ({
      model: p.model, max_tokens: p.maxTokens, ...temp(p, q),
      // 固定说明放在最前并标记缓存，5 分钟内重复的部分按缓存价计。兼容接口不支持缓存，所以走原生
      system: [{ type: 'text', text: systemOf(ms), ...(!q.noCache && { cache_control: { type: 'ephemeral' } }) }],
      messages: [{ role: 'user', content: parts(ms).map((x) => {
        if (x.type === 'text') return x;
        const d = inline(x.image_url.url);
        return { type: 'image', source: d ? { type: 'base64', media_type: d.type, data: d.data } : { type: 'url', url: x.image_url.url } };
      }) }],
      ...(strict(p, q) && { output_config: { format: { type: 'json_schema', schema: OUTPUT_JSON_SCHEMA } } }),
    }),
    read(j) {
      if (!Array.isArray(j.content)) return null;
      const n = (k: string) => (typeof j.usage?.[k] === 'number' ? (j.usage[k] as number) : 0);
      const cached = n('cache_read_input_tokens');
      // 这家的 input_tokens 不含缓存部分，合起来才是总输入
      return { content: textOf(j.content, (x) => x.type === 'text'), truncated: j.stop_reason === 'max_tokens', prompt: n('input_tokens') + n('cache_creation_input_tokens') + cached || undefined, completion: j.usage?.output_tokens, cached,
        stop: j.stop_reason === 'refusal' ? 'refusal' : j.stop_reason === 'schema_enforcement_failed' ? 'schema' : null };
    },
  },
  responses: {
    path: () => '/responses',
    body: (p, ms, q, base) => ({
      // store: false，不让服务商留存内容
      model: p.model, instructions: systemOf(ms), max_output_tokens: p.maxTokens, store: false, ...cacheKey(base), ...temp(p, q),
      input: [{ role: 'user', content: parts(ms).map((x) => (x.type === 'text' ? { type: 'input_text', text: x.text } : { type: 'input_image', image_url: x.image_url.url })) }],
      ...(strict(p, q) && { text: { format: { type: 'json_schema', name: 'art_account_review', strict: true, schema: OUTPUT_JSON_SCHEMA } } }),
    }),
    read(j) {
      if (!Array.isArray(j.output)) return null;
      const all = (j.output as Json[]).filter((x) => x?.type === 'message' && Array.isArray(x.content)).flatMap((x) => x.content as Json[]);
      const content = textOf(all, (x) => x.type === 'output_text');
      return { content, truncated: j.status === 'incomplete' && j.incomplete_details?.reason === 'max_output_tokens', prompt: j.usage?.input_tokens, completion: j.usage?.output_tokens, cached: j.usage?.input_tokens_details?.cached_tokens, stop: !content.trim() && all.some((x) => x?.type === 'refusal') ? 'refusal' : null };
    },
  },
  gemini: {
    path: (p) => `/models/${encodeURIComponent(p.model.replace(/^models\//, ''))}:generateContent`,
    body: (p, ms, q) => ({
      systemInstruction: { parts: [{ text: systemOf(ms) }] },
      contents: [{ role: 'user', parts: parts(ms).flatMap((x): Json[] => { if (x.type === 'text') return [{ text: x.text }]; const d = inline(x.image_url.url); return d ? [{ inlineData: { mimeType: d.type, data: d.data } }] : []; }) }],
      generationConfig: { maxOutputTokens: p.maxTokens, ...temp(p, q), ...(strict(p, q) && { responseMimeType: 'application/json', responseJsonSchema: OUTPUT_JSON_SCHEMA }) },
    }),
    read(j) {
      const c = j.candidates?.[0], blocked = !!j.promptFeedback?.blockReason;
      if (!c && !blocked) return null;
      const u = j.usageMetadata, content = textOf(c?.content?.parts, (x) => x.thought !== true);
      return { content, truncated: c?.finishReason === 'MAX_TOKENS', prompt: u?.promptTokenCount, completion: typeof u?.candidatesTokenCount === 'number' ? u.candidatesTokenCount + (u.thoughtsTokenCount ?? 0) : undefined, cached: u?.cachedContentTokenCount,
        stop: blocked || (!content.trim() && /SAFETY|PROHIBITED|BLOCKLIST|SPII|RECITATION/.test(String(c?.finishReason))) ? 'refusal' : null };
    },
  },
};
