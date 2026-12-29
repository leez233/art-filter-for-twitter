import { describe, expect, it, vi } from 'vitest';
import { checkPixiv, pixivIdOf } from '@/background/pixiv';
import type { PixivCheck } from '@/core/types';
import { codes, NOW, run } from '../detect/helpers';

const site = (n: number, aiType: (i: number) => number, date = '2025-01-01T00:00:00+09:00') => vi.fn(async (url: string, _init: RequestInit) => {
  const body = url.endsWith('/profile/all') ? { illusts: Object.fromEntries(Array.from({ length: n }, (_, i) => [String(1000 + i), null])) }
    : { works: Object.fromEntries([...url.matchAll(/ids%5B%5D=(\d+)/g)].map((m) => [m[1], { id: m[1], aiType: aiType(Number(m[1]) - 1000), createDate: date }])) };
  return new Response(JSON.stringify({ error: false, body }));
});
const px = (p: Partial<PixivCheck>): PixivCheck => ({ id: '1', total: 48, checked: 48, ai: 0, nonAi: 0, early: 0, at: NOW, ...p });

describe('核对 Pixiv', () => {
  it.each([['https://www.pixiv.net/users/104205091', '104205091'], ['https://www.pixiv.net/en/users/12', '12'], ['http://www.pixiv.net/member.php?id=345', '345']])('认出账号：%s', (l, id) => expect(pixivIdOf({ bio: null, website: null, links: [l] })).toBe(id));
  it('不认作品链接和别的网站', () => expect(pixivIdOf({ bio: 'https://www.pixiv.net/artworks/123', website: 'https://example.com/users/5', links: ['https://notpixiv.example/users/9'] })).toBeNull());
  it('作品很多时从新到旧均匀抽 48 件，只请求两次，不带登录状态', async () => {
    const f = site(500, () => 2);
    expect(await checkPixiv('7', NOW, f, 0)).toEqual({ id: '7', total: 500, checked: 48, ai: 48, nonAi: 0, early: 0, at: NOW });
    expect(f).toHaveBeenCalledTimes(2);
    expect(f.mock.calls.every(([, i]) => i.credentials === 'omit')).toBe(true);
    const ids = [...f.mock.calls[1]![0].matchAll(/=(\d{4})(?:&|$)/g)].map((m) => Number(m[1]));
    expect(Math.max(...ids)).toBe(1499); expect(Math.min(...ids)).toBe(1000);
  });
  it('没有投稿、被拒绝、内容异常', async () => {
    expect(await checkPixiv('7', NOW, site(0, () => 0), 0)).toMatchObject({ total: 0, checked: 0 });
    await expect(checkPixiv('7', NOW, async () => new Response('', { status: 403 }), 0)).rejects.toThrow('暂时拒绝');
    await expect(checkPixiv('7', NOW, async () => new Response('<html>'), 0)).rejects.toThrow('读不懂');
    await expect(checkPixiv('7', NOW, async () => { throw new TypeError('x'); }, 0)).rejects.toThrow('连不上');
  });
  it('多数标为 AI：直接定论；标为非 AI：真人证据，但压不过自述用 AI', () => {
    expect(run({ pixiv: px({ ai: 48 }) }).classification).toBe('ai');
    expect(run({ pixiv: px({ nonAi: 48 }) }).classification).toBe('human');
    expect(run({ user: { bio: 'AIイラストを投稿しています' }, pixiv: px({ nonAi: 48 }) }).classification).toBe('ai');
  });
  it('少量标为 AI、没填、没投稿', () => {
    expect(codes(run({ pixiv: px({ ai: 5, nonAi: 43 }) }))).toContain('pixiv.mixed');
    expect(run({ pixiv: px({}) }).evidence).toEqual([]);
    expect(run({ pixiv: px({ total: 0, checked: 0 }) }).evidence).toEqual([]);
    expect(codes(run({ pixiv: px({ checked: 20, early: 12 }) }))).toContain('pixiv.early');
  });
});
