import { dict } from './read';

/** 这些是 X 的枚举值，不含个人信息，保留才有诊断价值 */
const KEEP = new Set(['__typename', 'itemType', 'entryType', 'type', 'lang', 'ai_generated_detection_source', 'professional_type', 'tweetDisplayType', 'userDisplayType', 'component']);

/** 脱敏：只留结构、类型和字段有无。文字只留长度，数字只留数量级，列表最多留 3 项 */
export function redact(v: unknown, key = '', depth = 0): unknown {
  if (depth > 30) return '<deep>';
  if (Array.isArray(v)) {
    const head = v.slice(0, 3).map((x) => redact(x, key, depth + 1));
    return v.length > 3 ? [...head, `<+${v.length - 3}>`] : head;
  }
  const d = dict(v);
  if (d) {
    return Object.fromEntries(Object.entries(d).map(([k, x]) => [/^[A-Za-z_]\w{0,60}$/.test(k) && !/\d{6}/.test(k) ? k : '<id>', redact(x, k, depth + 1)]));
  }
  if (typeof v === 'string') return KEEP.has(key) && /^[\w-]{1,48}$/.test(v) && !/\d{5}/.test(v) ? v : /^\d{5,}$/.test(v) ? '<id>' : `<str:${v.length}>`;
  if (typeof v === 'number') return v === 0 ? 0 : `<num:1e${Math.floor(Math.log10(Math.abs(v)))}>`;
  return v;
}
