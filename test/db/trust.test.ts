import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { recompute } from '@/background/engine';
import { clearAutoTrust, earnsTrust, sweepTrust, syncTrust } from '@/background/trust';
import { evaluate } from '@/core/detect';
import { DEFAULT_SETTINGS as S, reviveSettings } from '@/core/settings';
import { loadDossiers } from '@/db/dossier';
import { exportData, importData } from '@/db/maintain';
import { AppDb } from '@/db/schema';
import { dossier, link, tweet, user } from '../detect/helpers';

const T0 = Date.UTC(2026, 11, 28);
let db: AppDb, n = 0;
beforeEach(() => { db = new AppDb(`trust${n++}`); });
const pics = (k: number, text = '') => Array.from({ length: k }, () => tweet({ text }));
const earns = (p: Parameters<typeof dossier>[0]) => { const d = dossier(p); return earnsTrust(evaluate(d, S), d); };
const HAND = { bio: '絵を描く人です。AI学習禁止', links: ['https://skeb.jp/@a'] };

describe('谁能自动成为可信画师', () => {
  it('证据够多、来自多处：可以', () => expect(earns({ user: HAND, tweets: pics(6, '線画です') })).toBe(true));
  it('够判手绘但还不够多：只有你关注的人可以', () => {
    expect(earns({ user: HAND, tweets: pics(6) })).toBe(false);
    expect(earns({ user: { ...HAND, viewerFollows: true }, tweets: pics(6) })).toBe(true);
  });
  it('图太少、有 AI 迹象：不行', () => {
    expect(earns({ user: HAND, tweets: pics(2, '線画です') })).toBe(false);
    expect(earns({ user: { bio: 'AIイラストを投稿しています', links: HAND.links, viewerFollows: true }, tweets: pics(6, '線画です') })).toBe(false);
  });
  it('只靠别的可信画师关注：不行，不会一层层传下去', () => {
    const d = dossier({ user: { bio: '絵' }, tweets: pics(6), social: { trustedFollowers: Array.from({ length: 9 }, (_, i) => link('f' + i)), trustedRetweeters: Array.from({ length: 9 }, (_, i) => link('f' + i)), retweetedAi: [] } });
    const v = evaluate(d, S); expect(v.classification).toBe('human'); expect(earnsTrust(v, d)).toBe(false);
  });
  it('你指定为手绘的可以，指定为别的不行', () => {
    const by = (classification: 'human' | 'ai' | 'non_artist') => earns({ tweets: pics(3), override: { scope: 'global', userId: 'u1', handle: 'sample', classification, note: '', at: T0 } });
    expect([by('human'), by('ai'), by('non_artist')]).toEqual([true, false, false]);
  });
});

describe('自动名单', () => {
  const rec = (id: string, bio: string) => { const { viewerFollows: _a, followsViewer: _b, blocking: _c, muting: _d, ...u } = user({ id, handle: 'h' + id, bio, links: HAND.links, following: 100 }); return { ...u, handleLower: 'h' + id, firstSeen: T0, lastSeen: T0, previousHandles: [], lastSnapshot: null, model: null }; };
  const seed = async () => {
    await db.users.bulkPut([rec('1', HAND.bio), { ...rec('2', '絵'), links: [] }]);
    await db.tweets.bulkPut(pics(6, '線画です').map((t, i) => ({ ...t, id: String(100 + i), authorId: '1', mediaKeys: [], seenAt: T0 })));
    await db.relationships.put({ from: '1', to: '2', kind: 'follow', tweetId: '', at: T0 });
  };
  const sync = async (viewer = 'me') => syncTrust(db, await recompute(db, ['1', '2'], viewer, S, T0), viewer, T0);
  const listed = () => db.trusted_artists.toCollection().primaryKeys();

  it('加入后，被此人关注的人要重算，并得到打折的加分', async () => {
    await seed();
    expect(await sync()).toEqual(['2']); expect(await db.trusted_artists.get('1')).toMatchObject({ auto: true, handle: 'h1' });
    const weight = async () => evaluate((await loadDossiers(db, ['2'], 'me', T0)).get('2')!, S).evidence.find((e) => e.code === 'social.trusted_followers')!.weight;
    const auto = await weight();
    await db.trusted_artists.put({ userId: '1', handle: 'h1', note: '', at: T0 });
    expect(auto).toBeGreaterThan(0); expect(await weight()).toBeGreaterThan(auto);
    expect(await sync()).toEqual([]);
  });
  it('你移除过的不再加；登录者自己不加', async () => {
    await seed(); await db.trust_skip.put({ userId: '1', at: T0 });
    await sync(); expect(await listed()).toEqual([]);
    await db.trust_skip.clear(); await sync('h1'); expect(await listed()).toEqual([]);
  });
  it('后来发现用 AI：自动加的移除，你加的留着', async () => {
    await seed(); await sync(); await db.users.update('1', { bio: 'AIイラストを投稿しています' });
    expect(await sync()).toEqual(['2']); expect(await listed()).toEqual([]);
    await db.trusted_artists.put({ userId: '1', handle: 'h1', note: '', at: T0 }); await sync(); expect(await listed()).toEqual(['1']);
  });
  it('从已有结论补齐；关掉后只撤自动加的', async () => {
    await seed(); await recompute(db, ['1', '2'], 'me', S, T0);
    expect(await sweepTrust(db, 'me', T0)).toEqual(['2']); await db.trusted_artists.put({ userId: '9', handle: 'mine', note: '', at: T0 });
    expect(await clearAutoTrust(db)).toEqual(['2']); expect(await listed()).toEqual(['9']);
  });
  it('备份带上自动标记和移除记录；旧设置默认打开', async () => {
    await seed(); await sync(); await db.trust_skip.put({ userId: '7', at: T0 });
    const json = await exportData(db, S, { includeTweets: false });
    const other = new AppDb(`trust${n++}`); await other.trusted_artists.put({ userId: '1', handle: 'h1', note: '手动', at: T0 });
    await importData(other, json, 'merge');
    expect((await other.trusted_artists.get('1'))!.auto).toBeUndefined(); expect(await other.trust_skip.get('7')).toBeTruthy();
    await importData(other, json, 'replace'); expect((await other.trusted_artists.get('1'))!.auto).toBe(true);
    const { autoTrust: _x, ...old } = S; expect(reviveSettings(old).autoTrust).toBe(true);
  });
});
