import { z } from 'zod';
import { CLASSES, type ModelResult } from '@/core/types';

export type ParsedOutput = Omit<ModelResult, 'usedVision' | 'model' | 'at'>;

const MAX_ITEMS = 8;
const MAX_CHARS = 200;

/** 模型文字只作纯文本展示：去控制符和双向控制符，网址不保留 */
const plain = (s: string) => {
  const t = s
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]+/g, ' ')
    .replace(/(?:[a-z][a-z0-9+.-]*:\/\/|www\.|\bjavascript:|\bdata:)\S+/gi, '[链接]')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = [...t];
  return chars.length > MAX_CHARS ? `${chars.slice(0, MAX_CHARS - 1).join('')}…` : t;
};

const score = z
  .union([z.number(), z.string().trim().regex(/^-?\d+(\.\d+)?$/).transform(Number)])
  .refine(Number.isFinite)
  .transform((n) => Math.round(Math.min(100, Math.max(0, n))));

const list = z.preprocess(
  (v) => (v == null ? [] : Array.isArray(v) ? v : [v]),
  z.array(z.unknown()).transform((a) => a.filter((x): x is string => typeof x === 'string').map(plain).filter(Boolean).slice(0, MAX_ITEMS)),
);

const outputSchema = z.object({
  classification: z.preprocess((v) => (typeof v === 'string' ? v.trim().toLowerCase().replace(/[\s-]+/g, '_') : v), z.enum(CLASSES)),
  ai_score: score,
  human_score: score,
  evidence: list,
  counter_evidence: list,
  missing_information: list,
  requires_visual_review: z.preprocess((v) => v === true || v === 'true', z.boolean()),
  /** 0 表示没看图或看不出 */
  art_quality: z.preprocess((v) => (v == null || v === '' ? 0 : v), z.coerce.number()).catch(0).transform((n) => (Number.isFinite(n) && n >= 1 ? Math.min(10, Math.round(n)) : null)),
});

/** response_format 用的 JSON Schema。strict 模式要求全部必填；数值范围由上面的 Zod 处理 */
export const OUTPUT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['classification', 'ai_score', 'human_score', 'evidence', 'counter_evidence', 'missing_information', 'requires_visual_review', 'art_quality'],
  properties: {
    classification: { type: 'string', enum: [...CLASSES] },
    ai_score: { type: 'number' },
    human_score: { type: 'number' },
    evidence: { type: 'array', items: { type: 'string' } },
    counter_evidence: { type: 'array', items: { type: 'string' } },
    missing_information: { type: 'array', items: { type: 'string' } },
    requires_visual_review: { type: 'boolean' },
    art_quality: { type: 'integer' },
  },
} as const;

/** 从 content 字段取文字：可能是字符串，也可能是分段数组 */
export function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((p: unknown) => {
      if (typeof p === 'string') return p;
      const o = p as { type?: unknown; text?: unknown } | null;
      return o && typeof o.text === 'string' && (o.type === undefined || o.type === 'text' || o.type === 'output_text') ? o.text : '';
    })
    .join('');
}

/** 找出文字里所有最外层的 {...} */
function objects(text: string): string[] {
  const out: string[] = [];
  let tries = 0;
  for (let i = text.indexOf('{'); i >= 0 && tries++ < 50; i = text.indexOf('{', i)) {
    let depth = 0;
    let inString = false;
    let end = -1;
    for (let j = i; j < text.length; j++) {
      const c = text[j];
      if (inString) {
        if (c === '\\') j++;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        end = j;
        break;
      }
    }
    if (end < 0) i++;
    else {
      out.push(text.slice(i, end + 1));
      i = end + 1;
    }
  }
  return out;
}

/** 解析并校验；不合格一律抛错，绝不猜结论 */
export function parseModelOutput(content: unknown): ParsedOutput {
  const raw = contentText(content).slice(0, 100_000);
  const text = raw
    .replace(/<(think|thinking|reasoning)>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/^[\s\S]*<\/(think|thinking|reasoning)>/i, ' ')
    .replace(/<(think|thinking|reasoning)>[\s\S]*$/i, ' ');
  // 模型可能先复述格式示例，所以取最后一个合格的
  for (const candidate of [raw.trim(), ...objects(text).reverse()]) {
    let json: unknown;
    try {
      json = JSON.parse(candidate);
    } catch {
      continue;
    }
    const r = outputSchema.safeParse(json);
    if (r.success) {
      const d = r.data;
      return {
        classification: d.classification, aiScore: d.ai_score, humanScore: d.human_score, evidence: d.evidence,
        counterEvidence: d.counter_evidence, missingInformation: d.missing_information, requiresVisualReview: d.requires_visual_review, quality: d.art_quality,
      };
    }
  }
  throw new Error(raw.trim() ? '模型没有按要求的格式回答' : '模型返回了空内容');
}
