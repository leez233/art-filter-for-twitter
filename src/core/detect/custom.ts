import type { CustomRule } from '@/core/settings';

export interface CompiledRule { match: ((text: string) => string | null) | null; error: string | null }

const MAX_TEXT = 2000;
/** 单段文字的回溯步数上限（估算）。超出就缩短文字，缩到太短就拒绝这条规则 */
const BUDGET = 1e7;
const MIN_TEXT = 200;

/**
 * 估算最坏回溯量 n^k·c：k 是串联的无上限量词数，c 是有上限量词的倍数。
 * JS 正则无法中途打断，所以只能在编译前拦住嵌套量词这类指数级写法。
 */
function backtrackCost(src: string): { k: number; c: number } {
  let i = 0;
  const bad = (m: string): never => { throw new Error(m); };
  interface Cost { k: number; c: number; first: string | null }

  const quantifier = (): { min: number; max: number } | null => {
    const m = /^(?:[*+?]|\{(\d+)(,?)(\d*)\})\??/.exec(src.slice(i));
    if (!m) return null;
    i += m[0].length;
    const q = m[0][0];
    if (q === '*') return { min: 0, max: Infinity };
    if (q === '+') return { min: 1, max: Infinity };
    if (q === '?') return { min: 0, max: 1 };
    const min = Number(m[1]);
    return { min, max: m[2] ? (m[3] ? Number(m[3]) : Infinity) : min };
  };

  const alternation = (): Cost & { branches: (string | null)[] } => {
    let k = 0, c = 0;
    const branches: (string | null)[] = [];
    for (;;) {
      const s = sequence();
      k = Math.max(k, s.k); c += s.c; branches.push(s.first);
      if (src[i] !== '|') break;
      i++;
    }
    return { k, c, first: branches.length === 1 ? branches[0]! : null, branches };
  };

  const sequence = (): Cost => {
    let k = 0, c = 1, first: string | null = null, start = true;
    while (i < src.length && src[i] !== '|' && src[i] !== ')') {
      let inner: Cost = { k: 0, c: 1, first: null };
      let ambiguous = false;
      const ch = src[i]!;
      if (ch === '(') {
        i++;
        const open = /^\?(?:[:=!]|<[=!]|<[^>]+>)/.exec(src.slice(i));
        if (open) i += open[0].length;
        const alt = alternation();
        i++; // 右括号
        inner = alt;
        ambiguous = alt.branches.length > 1 && (alt.branches.includes(null) || new Set(alt.branches).size < alt.branches.length);
      } else if (ch === '[') {
        i++;
        while (i < src.length && src[i] !== ']') i += src[i] === '\\' ? 2 : 1;
        i++;
      } else if (ch === '\\') {
        if (/[1-9k]/.test(src[i + 1] ?? '')) bad('不支持反向引用');
        const esc = /^\\(?:[pP]\{[^}]*\}|u\{[^}]*\}|u[\da-f]{4}|x[\da-f]{2}|.)/iu.exec(src.slice(i));
        i += esc?.[0].length ?? 2;
      } else {
        if (!'.^$'.includes(ch)) inner.first = ch.toLowerCase();
        i++;
      }
      const q = quantifier();
      if (start) { first = q?.min === 0 ? null : inner.first; start = false; }
      if (q && q.max > 1) {
        if (inner.k > 0 || (inner.c > 1 && ambiguous) || (inner.c > 1 && q.max === Infinity && !alternatesCleanly(inner, ambiguous))) bad('量词嵌套，可能卡死页面，请改写');
        if (q.max === Infinity) k++;
        else c *= (q.max - q.min + 1) * inner.c ** q.max;
      } else {
        k += inner.k;
        c *= inner.c * (q ? 2 : 1);
      }
    }
    return { k, c, first };
  };
  // 各分支首字符都不同时，(?:甲|乙)+ 没有歧义
  const alternatesCleanly = (inner: Cost & { branches?: unknown[] }, ambiguous: boolean) => !ambiguous && inner.c === (inner.branches?.length ?? 1);

  return alternation();
}

function compile(rule: Pick<CustomRule, 'pattern' | 'isRegex'>): CompiledRule {
  const fail = (error: string): CompiledRule => ({ match: null, error });
  if (!rule.pattern.trim()) return fail('规则内容为空');
  if (rule.pattern.length > 300) return fail('规则太长（最多 300 字）');
  if (!rule.isRegex) {
    const key = rule.pattern.normalize('NFKC').toLowerCase();
    // 「AI」这类短词要求独立成词，免得命中 rain
    const short = /^[a-z0-9]{1,3}$/.test(key) ? new RegExp(`(?<![a-z0-9])${key}(?![a-z0-9])`) : null;
    return {
      error: null,
      match: (text) => {
        const t = text.slice(0, MAX_TEXT).normalize('NFKC').toLowerCase();
        return (short ? short.test(t) : t.includes(key)) ? rule.pattern : null;
      },
    };
  }
  let regex: RegExp;
  try { regex = new RegExp(rule.pattern, 'iu'); } catch {
    try { regex = new RegExp(rule.pattern, 'i'); } catch (e) { return fail(`正则写法有误：${e instanceof Error ? e.message : String(e)}`); }
  }
  let limit: number;
  try {
    const { k, c } = backtrackCost(rule.pattern);
    limit = Math.min(MAX_TEXT, Math.floor((BUDGET / c) ** (1 / (k + 1))));
  } catch (e) { return fail(e instanceof Error ? e.message : String(e)); }
  if (limit < MIN_TEXT) return fail('量词太多，可能卡死页面，请拆成几条规则');
  if (regex.test('')) return fail('这条正则会匹配空内容，请写得更具体');
  return { error: null, match: (text) => regex.exec(text.slice(0, limit))?.[0].slice(0, 80) || null };
}

const cache = new Map<string, CompiledRule>();
export function compileRule(rule: Pick<CustomRule, 'pattern' | 'isRegex'>): CompiledRule {
  const key = (rule.isRegex ? 'r' : 'k') + rule.pattern;
  let hit = cache.get(key);
  if (!hit) {
    if (cache.size > 500) cache.clear();
    cache.set(key, (hit = compile(rule)));
  }
  return hit;
}

export function matchCustomRule(rule: CustomRule, sample: string): { matched: string | null; error: string | null } {
  try {
    const c = compileRule(rule);
    return { matched: c.match?.(sample) ?? null, error: c.error };
  } catch (e) {
    return { matched: null, error: e instanceof Error ? e.message : String(e) };
  }
}
