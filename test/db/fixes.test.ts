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

describe('谁算画师、转发了什么', () => {
  const rec = (id: string, p: object = {}) => { const { viewerFollows: _a, followsViewer: _b, blocking: _c, muting: _d, ...u } = user({ id, handle: 'h' + id, ...p }); return { ...u, handleLower: 'h' + id, firstSeen: T0, lastSeen: T0, previousHandles: [], lastSnapshot: null, model: null }; };
  it('Skeb 委托人不算画师；只反对 AI、看不出画不画的算半个', async () => {
    const { readFans } = await import('@/background/fans');
    await db.users.bulkPut([rec('1', { bio: 'AI学習禁止' }), rec('2', { bio: 'No AI' }), rec('3', { bio: 'Skebで描いてもらいました', links: ['https://skeb.jp/@someone'] }), rec('4', { bio: '絵描き。AI学習禁止' }), rec('5', { bio: 'ご依頼はSkebへ', links: ['https://skeb.jp/@me'] }), rec('6', { bio: 'No AI', links: ['https://www.pixiv.net/users/9'] })]);
    const f = (await readFans(db, ['1', '2', '3', '4', '5', '6'], T0))!;
    expect(Object.keys(f.who!).sort()).toEqual(['1', '2', '4', '5', '6']); expect([f.who!['1'], f.who!['4'], f.who!['5']]).toEqual([0.5, 1, 1]);
  });
  it('名单满了以后，新读到的关注者排在前面', async () => {
    const { readFans } = await import('@/background/fans');
    const old = Array.from({ length: 300 }, (_, i) => String(1000 + i));
    await db.users.bulkPut([...old.slice(0, 3), '7'].map((id) => rec(id)));
    expect((await readFans(db, [...new Set(['7', ...old])], T0))!.ids).toContain('7');
  });
  it('可信画师转发的公告不算认可，转发的图才算', async () => {
    await db.users.bulkPut([rec('1'), rec('2')]); await db.trusted_artists.put({ userId: '2', handle: 'h2', note: '', at: T0 });
    const post = (id: string, p: Partial<XTweet>) => ({ ...tweet(), id, authorId: '1', mediaKeys: [], seenAt: T0, ...p });
    await db.tweets.bulkPut([post('a', { media: [] }), post('b', {}), post('ra', { authorId: '2', isRetweet: true, refTweetId: 'a', refAuthorId: '1', media: [] }), post('rb', { authorId: '2', isRetweet: true, refTweetId: 'b', refAuthorId: '1', media: [] }), post('rc', { authorId: '2', isRetweet: true, refTweetId: 'gone', refAuthorId: '1', media: [] })]);
    await db.relationships.bulkPut(['ra', 'rb', 'rc'].map((tweetId) => ({ from: '2', to: '1', kind: 'retweet' as const, tweetId, at: T0 })));
    expect((await loadDossiers(db, ['1'], 'me', T0)).get('1')!.social.trustedRetweeters).toMatchObject([{ id: '2', count: 2 }]);
  });
  it('抽样超过一年不作数', async () => {
    await db.users.put({ ...rec('1'), fans: { ids: ['2'], n: 20, artists: 5, points: 5, at: T0 - 400 * 864e5 } });
    expect((await loadDossiers(db, ['1'], 'me', T0)).get('1')!.fans).toBeNull();
  });
});
