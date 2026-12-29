export type HostPermResult =
  | { ok: true; origin: string }
  | { ok: false; reason: 'invalid_url' | 'denied'; origin?: string };

export function parseAiOrigin(baseUrl: string): string | null {
  const trimmed = baseUrl.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (!url.hostname) return null;
  if (url.protocol === 'https:') {
    return `${url.protocol}//${url.hostname}/*`;
  }
  if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {
    return `${url.protocol}//${url.hostname}/*`;
  }
  return null;
}

/**
 * Must be called directly inside a user click handler before other awaits
 * so Chrome preserves the user gesture for optional host permission prompts.
 */
export async function requestAiHostPermission(baseUrl: string): Promise<HostPermResult> {
  const origin = parseAiOrigin(baseUrl);
  if (!origin) {
    return { ok: false, reason: 'invalid_url' };
  }
  if (typeof chrome !== 'undefined' && chrome.permissions && typeof chrome.permissions.request === 'function') {
    try {
      const granted = await chrome.permissions.request({ origins: [origin] });
      if (!granted) {
        return { ok: false, reason: 'denied', origin };
      }
      return { ok: true, origin };
    } catch {
      return { ok: false, reason: 'denied', origin };
    }
  }
  return { ok: true, origin };
}

/** 删掉或改了接口地址后，收回不再用到的域名权限 */
export async function releaseUnusedAiOrigins(before: { baseUrl: string }[], after: { baseUrl: string }[]): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.permissions?.remove) return;
  const used = new Set(after.map((p) => parseAiOrigin(p.baseUrl)));
  const gone = [...new Set(before.map((p) => parseAiOrigin(p.baseUrl)))].filter((o): o is string => !!o && !used.has(o));
  if (gone.length) await chrome.permissions.remove({ origins: gone }).catch(() => false);
}
