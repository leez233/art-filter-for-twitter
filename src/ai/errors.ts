export type AiErrorKind =
  /** 可以稍后重试：限流、服务器错误、网络、超时 */
  | 'retry'
  /** 密钥、余额、权限、模型不存在：暂停该配置 */
  | 'pause'
  | 'budget'
  | 'cancelled'
  | 'fatal';

export class AiError extends Error {
  constructor(readonly kind: AiErrorKind, message: string, readonly opts: { retryAfterMs?: number; throttled?: boolean } = {}) {
    super(message);
    this.name = 'AiError';
  }
}

/** 服务器可能在报错里原样返回密钥。先清除再截断，避免留下半截 */
export function scrub(text: string, key: string | null, max = 240): string {
  let s = text;
  if (key) {
    for (const k of new Set([key, JSON.stringify(key).slice(1, -1), encodeURIComponent(key)])) s = s.split(k).join('***');
  }
  s = s
    .replace(/Bearer\s+[^\s"',}]+/gi, 'Bearer ***')
    .replace(/\b(sk|rk|pk|key)-[\w*.-]{8,}/gi, '***')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}
