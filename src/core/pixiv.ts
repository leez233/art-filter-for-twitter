import type { XUser } from '@/core/types';

export function pixivIdOf(u: Pick<XUser, 'bio' | 'website' | 'links'>): string | null {
  for (const s of [...u.links, u.website ?? '', u.bio ?? '']) {
    const m = /pixiv\.net\/(?:[a-z]{2}\/)?(?:users\/|member\.php\?(?:[^\s#]*&)?id=|u\/)(\d{1,12})/i.exec(s);
    if (m) return m[1]!;
  }
  return null;
}
