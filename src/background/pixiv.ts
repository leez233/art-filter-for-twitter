import type { PixivCheck, XUser } from '@/core/types';

/**
 * 核对 Pixiv 上作者自己填的"是否 AI 生成"。只在用户点按钮时查，不带登录状态，一位画师两次请求。
 * 2026-12-28 实测 aiType：0 没填，1 不是 AI，2 是 AI 生成。
 */
export const PIXIV_ORIGIN = 'https://www.pixiv.net/*';
const BASE = 'https://www.pixiv.net/ajax/user/';
const SAMPLE = 48;
const AI_ERA = Date.UTC(2022, 7, 22);

export function pixivIdOf(u: Pick<XUser, 'bio' | 'website' | 'links'>): string | null {
  for (const s of [...u.links, u.website ?? '', u.bio ?? '']) {
    const m = /pixiv\.net\/(?:[a-z]{2}\/)?(?:users\/|member\.php\?(?:[^\s#]*&)?id=|u\/)(\d{1,12})/i.exec(s);
    if (m) return m[1]!;
  }
  return null;
}
type Fetch = (url: string, init: RequestInit) => Promise<Response>;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get(url: string, doFetch: Fetch): Promise<unknown> {
  let r: Response;
  try {
    r = await doFetch(url, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  } catch { throw new Error('连不上 Pixiv，请检查网络或代理'); }
  if (r.status === 404) throw new Error('Pixiv 上找不到这个账号');
  if (r.status === 403 || r.status === 429) throw new Error('Pixiv 暂时拒绝了请求，过一会儿再试');
  if (!r.ok) throw new Error(`Pixiv 返回错误（${r.status}）`);
  const j = (await r.json().catch(() => null)) as { error?: unknown; body?: unknown } | null;
  if (!j || j.error) throw new Error('Pixiv 返回的内容读不懂');
  return j.body;
}
const obj = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {});

export async function checkPixiv(id: string, now: number, doFetch: Fetch = (u, i) => fetch(u, i), gap = 500): Promise<PixivCheck> {
  const all = Object.keys(obj(obj(await get(`${BASE}${id}/profile/all`, doFetch)).illusts)).filter((x) => /^\d+$/.test(x)).sort((a, b) => Number(b) - Number(a));
  const out: PixivCheck = { id, total: all.length, checked: 0, ai: 0, nonAi: 0, early: 0, at: now };
  if (!all.length) return out;
  // 从最新到最早均匀抽，免得只看到某一段时期
  const pick = all.length <= SAMPLE ? all : [...new Set(Array.from({ length: SAMPLE }, (_, i) => all[Math.round((i * (all.length - 1)) / (SAMPLE - 1))]!))];
  await wait(gap);
  const q = pick.map((x) => `ids%5B%5D=${x}`).join('&');
  const works = Object.values(obj(obj(await get(`${BASE}${id}/profile/illusts?${q}&work_category=illust&is_first_page=0`, doFetch)).works));
  for (const w of works) {
    const { aiType, createDate } = obj(w);
    out.checked++;
    if (aiType === 2) out.ai++; else if (aiType === 1) out.nonAi++;
    const t = typeof createDate === 'string' ? Date.parse(createDate) : NaN;
    if (t < AI_ERA) out.early++;
  }
  return out;
}
