import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { viewsFor } from '@/background/engine';
import { DEFAULT_SETTINGS as S } from '@/core/settings';
import type { CaptureBatch, XTweet } from '@/core/types';
import { loadDossiers } from '@/db/dossier';
import { ingest } from '@/db/ingest';
import { AppDb } from '@/db/schema';
import { tweet, user } from '../detect/helpers';

const T0 = Date.UTC(2026, 11, 28);
let db: AppDb, n = 0;
beforeEach(() => { db = new AppDb(`fixes${n++}`); });
const put = (t: XTweet[], u = user()) => ingest(db, 'me', [{ source: 'xhr', users: [u], tweets: t, edges: [] } as unknown as CaptureBatch], T0);

describe('同一条推文从不同渠道读到', () => {
  const full = tweet({ w: 832, h: 1216, aiDisclosed: true, aiSource: 'UserDeclared', likes: 2, text: '新しい絵 #AIイラスト', hashtags: ['AIイラスト'] });
  const bare = { ...full, aiDisclosed: null, aiSource: null, likes: 88, text: '新しい絵', hashtags: [], media: [{ ...full.media[0]!, width: null, height: null }] };
  const same = { likes: 88, aiDisclosed: true, aiSource: 'UserDeclared', text: full.text, hashtags: full.hashtags };
  it('后来的资料不全，不会抹掉已有的尺寸和 AI 标记', async () => {
    await put([full]); await put([bare]);
    const t = (await db.tweets.get(full.id))!;
    expect(t).toMatchObject(same); expect(t.media[0]).toMatchObject({ width: 832, height: 1216 });
  });
  it('同一批里也一样', async () => { await put([full, bare]); expect(await db.tweets.get(full.id)).toMatchObject(same); });
  it('先读到不全的，后来只补上尺寸：要写进去并重新判断', async () => {
    await put([{ ...bare, likes: 2 }]);
    const r = await put([{ ...bare, likes: 2, media: full.media }]);
    expect((await db.tweets.get(full.id))!.media[0]!.width).toBe(832); expect([...r.changed]).toContain('u1');
  });
  it('没有新东西就不写', async () => { await put([full]); expect((await put([{ ...bare, likes: 3 }])).changed.size).toBe(0); });
});

it('换了登录账号，靠“你认识的关注者”得来的结论不串用', async () => {
  await put([tweet()], user({ bio: '絵' }));
  await db.users.update('u1', { known: { viewer: 'a', ids: ['1', '2', '3', '4', '5'], artists: ['1', '2', '3', '4', '5'], at: T0 } });
  const score = async (v: string) => (await viewsFor(db, ['u1'], v, S, T0))[0]!.humanScore;
  const a = await score('a'), b = await score('b');
  expect(a).toBeGreaterThanOrEqual(40); expect(b).toBe(a - 40); expect(await score('a')).toBe(a);
});

it('换了 Pixiv 链接，旧账号的核对结果作废；只是撤掉链接则保留', async () => {
  const pixiv = { id: '111', total: 9, checked: 9, ai: 9, nonAi: 0, early: 0, at: T0 };
  const at = async (links: string[]) => { await put([tweet()], user({ links })); await db.users.update('u1', { pixiv, links }); return (await loadDossiers(db, ['u1'], 'me', T0)).get('u1')!.pixiv; };
  expect(await at(['https://www.pixiv.net/users/222'])).toBeNull();
  expect(await at(['https://www.pixiv.net/users/111'])).toMatchObject({ id: '111' });
  expect(await at([])).toMatchObject({ id: '111' });
});
