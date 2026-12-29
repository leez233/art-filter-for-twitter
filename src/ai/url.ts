const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

export type UrlCheck = { ok: true; url: string; origin: string } | { ok: false; error: string };

/**
 * 整理成可以直接拼 /chat/completions 的地址。
 * 只写了域名时补 /v1；已有路径的（例如 /v1beta/openai）保持原样。
 */
export function validateBaseUrl(input: string): UrlCheck {
  const text = input.trim();
  if (!text) return { ok: false, error: '请填写接口地址' };
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return { ok: false, error: '接口地址格式不对，应以 https:// 开头' };
  }
  if (u.protocol === 'http:') {
    if (!LOOPBACK.has(u.hostname)) return { ok: false, error: 'http 只能用于本机（localhost、127.0.0.1、[::1]），其他地址必须用 https' };
  } else if (u.protocol !== 'https:') {
    return { ok: false, error: '接口地址只支持 https，或本机的 http' };
  }
  if (u.username || u.password) return { ok: false, error: '不要把账号密码写进地址，密钥请填在密钥栏' };
  if (u.search || u.hash) return { ok: false, error: '接口地址不能带 ? 或 # 后面的内容' };
  let path = u.pathname.replace(/\/+$/, '').replace(/\/(chat\/completions|responses|messages|models(\/[^/]+:generateContent)?)$/i, '').replace(/\/+$/, '');
  if (!path) path = u.hostname === 'generativelanguage.googleapis.com' ? '/v1beta' : '/v1';
  return { ok: true, url: u.origin + path, origin: u.origin };
}

/** 地址无效时抛出中文错误 */
export function normalizeBaseUrl(input: string): string {
  const r = validateBaseUrl(input);
  if (!r.ok) throw new Error(r.error);
  return r.url;
}

/** chrome.permissions 用的匹配模式，只含这一个主机（按 Chrome 规则，不写端口即匹配该主机所有端口） */
export function originPattern(input: string): string {
  const u = new URL(normalizeBaseUrl(input));
  return `${u.protocol}//${u.hostname}/*`;
}

/** 有路径但看不出版本号的地址，404 时再试一次加 /v1 的 */
export function baseCandidates(base: string): string[] {
  return /\/(v\d+\w*)(\/|$)/i.test(new URL(base).pathname) ? [base] : [base, `${base}/v1`];
}
