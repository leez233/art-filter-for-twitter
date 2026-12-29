import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { readFans, readKnown } from '@/background/fans';
import { recompute, viewsFor } from '@/background/engine';
import { queryUsers } from '@/background/query';
import { harvest } from '@/core/parse';
import { DEFAULT_SETTINGS as S, newAiProfile, reviveSettings } from '@/core/settings';
import type { CaptureBatch } from '@/core/types';
import { loadDossiers } from '@/db/dossier';
import { ingest } from '@/db/ingest';
import { cleanup, exportData, importData, removeUsers, resetUser } from '@/db/maintain';
import { AppDb } from '@/db/schema';
import { newTweet, newUser, timeline, userList } from '../fixtures/x';

const HOUR = 36e5, DAY = 24 * HOUR, T0 = Date.UTC(2026, 11, 1);
let db: AppDb, n = 0;
beforeEach(() => { db = new AppDb(`t${n++}`); });
const batch = (json: unknown, op = 'HomeTimeline', owner: string | null = null, now = T0): CaptureBatch => ({ source: 'xhr', ...harvest(json, { op, subject: { id: owner, handle: null }, now }) });
const seen = (media: number, now: number, bio = '絵') => ingest(db, 'me', [batch(timeline(newTweet({ id: '1800000000000000001', user: newUser({ id: '10', handle: 'artist', bio, media }) })))], now);

describe('入库', () => {
  it('去重：同样的数据再来一次没有变化', async () => {
    expect((await seen(100, T0)).changed.size).toBe(1);
    expect((await seen(100, T0 + 1000)).changed.size).toBe(0);
    expect(await db.tweets.count()).toBe(1); expect(await db.user_snapshots.count()).toBe(1);
  });
  it('快照约每天一次；短时间大幅变化也记', async () => {
    await seen(100, T0); await seen(101, T0 + 5 * HOUR); expect(await db.user_snapshots.count()).toBe(1);
    await seen(102, T0 + 21 * HOUR); expect(await db.user_snapshots.count()).toBe(2);
    await seen(60, T0 + 23 * HOUR); expect(await db.user_snapshots.count()).toBe(3);
  });
  it('改名后仍是同一个人', async () => {
    await seen(100, T0);
    await ingest(db, 'me', [batch(timeline(newTweet({ id: '1800000000000000002', user: newUser({ id: '10', handle: 'renamed', bio: '絵' }) })))], T0 + DAY);
    expect(await db.users.count()).toBe(1); expect(await db.users.get('10')).toMatchObject({ handle: 'renamed', previousHandles: ['artist'] });
  });
  it('只有用户名的名单，见到本人后按数字 ID 生效', async () => {
    await db.pending_list.put({ handleLower: 'artist', target: 'ai', at: 1 });
    await seen(100, T0);
    expect(await db.manual_overrides.get(['global', '10'])).toMatchObject({ classification: 'ai' }); expect(await db.pending_list.count()).toBe(0);
  });
  it('简介变化后，旧的模型结果作废', async () => {
    await seen(100, T0);
    await db.users.update('10', { model: { classification: 'human' } as never });
    await seen(100, T0 + 1000); expect((await db.users.get('10'))!.model).not.toBeNull();
    await seen(100, T0 + 2000, '新しい'); expect((await db.users.get('10'))!.model).toBeNull();
  });
});

describe('社交关系', () => {
  it('只有可信画师主动关注才算数，反方向不算', async () => {
    await ingest(db, 'me', [batch(userList(newUser({ id: '20', handle: 'b' })), 'Following', '1'), batch(userList(newUser({ id: '1', handle: 'trusted' })), 'Following', '30')], T0);
    await ingest(db, 'me', [batch(userList(newUser({ id: '30', handle: 'c' })), 'HomeTimeline')], T0);
    await db.trusted_artists.put({ userId: '1', handle: 'trusted', note: '', at: T0 });
    const d = await loadDossiers(db, ['20', '30'], 'me', T0);
    expect(d.get('20')!.social.trustedFollowers.map((x) => x.id)).toEqual(['1']); expect(d.get('30')!.social.trustedFollowers).toEqual([]);
  });
  it('新版接口只有主人用户名：见过主人就能对上，没见过就不记', async () => {
    const named = (handle: string): CaptureBatch => ({ source: 'xhr', ...harvest(userList(newUser({ id: '20', handle: 'b' })), { op: 'following', subject: { id: null, handle }, now: T0 }) });
    await ingest(db, 'me', [batch(timeline(newTweet({ id: '1800000000000000001', user: newUser({ id: '1', handle: 'Trusted' }) }))), named('trusted'), named('nobody')], T0);
    expect(await db.relationships.toArray()).toEqual([{ from: '1', to: '20', kind: 'follow', tweetId: '', at: T0 }]);
  });
  it('抽看关注者：只数本人自述的画师，用 AI 的不算', async () => {
    // 样例用户只要写了简介就带 Skeb 链接，所以 21、22 都算接稿画师
    await ingest(db, 'me', [batch(userList(newUser({ id: '20', handle: 'b', bio: 'AIイラストを投稿しています' }), newUser({ id: '21', handle: 'c', bio: 'AI学習禁止 絵描き' }), newUser({ id: '22', handle: 'd', bio: 'ゲーム好き' })), 'HomeTimeline')], T0);
    expect(await readFans(db, ['20', '21', '22', '999'], T0)).toMatchObject({ n: 3, artists: 2, points: 2 });
    // 只自称画师：陌生关注者里不算，你关注的人里算
    await db.users.update('22', { bio: 'イラストレーター', links: [], website: null });
    expect(await readFans(db, ['20', '21', '22'], T0)).toMatchObject({ artists: 1 });
    expect((await readKnown(db, 'me', ['20', '21', '22'], T0)).artists).toEqual(['21', '22']);
    // 换了登录账号就不作数
    await db.users.update('21', { known: { viewer: 'me', ids: ['22'], artists: ['22'], at: T0 } });
    expect((await loadDossiers(db, ['21'], 'me', T0)).get('21')!.known?.artists).toEqual(['22']); expect((await loadDossiers(db, ['21'], 'alt', T0)).get('21')!.known).toBeNull();
    expect(await readFans(db, ['999'], T0)).toBeNull();
  });
  it('认得“你认识的关注者”，页头资料不当名单', () => {
    const list = (op: string) => harvest(userList(newUser({ id: '20', handle: 'b' })), { op, subject: { id: null, handle: 'x' }, now: T0 }).list;
    expect(list('followersYouFollow')).toMatchObject({ known: true, outgoing: false }); expect(list('FollowersYouKnow')?.known).toBe(true); expect(list('verifiedFollowers')?.known).toBe(false); expect(list('userFollowers')).toBeNull();
  });
  it('可信不会继续往外传：被可信画师关注的人再关注别人，不产生证据', async () => {
    await ingest(db, 'me', [batch(userList(newUser({ id: '20', handle: 'b' })), 'Following', '1'), batch(userList(newUser({ id: '40', handle: 'd' })), 'Following', '20')], T0);
    await db.trusted_artists.put({ userId: '1', handle: 'trusted', note: '', at: T0 });
    expect((await loadDossiers(db, ['40'], 'me', T0)).get('40')!.social.trustedFollowers).toEqual([]);
  });
});

describe('看过很多推文的人', () => {
  it('同时取最新和最早的，早期作品不会被挤掉', async () => {
    await seen(600, T0);
    const base = (await db.tweets.toArray())[0]!;
    await db.tweets.clear();
    await db.tweets.bulkPut(Array.from({ length: 400 }, (_, i) => ({ ...base, id: String(2000 + i), createdAt: T0 - i * 5 * DAY })));
    const got = (await loadDossiers(db, ['10'], 'me', T0)).get('10')!.tweets.map((t) => t.createdAt!);
    expect(got).toHaveLength(200);
    expect(Math.max(...got)).toBe(T0); expect(Math.min(...got)).toBe(T0 - 399 * 5 * DAY);
  });
});

describe('名单与登录账号', () => {
  it('手动指定最优先，且不串到另一个登录账号', async () => {
    await seen(100, T0, 'AIイラストを投稿しています');
    await recompute(db, ['10'], 'me', S, T0);
    expect((await viewsFor(db, ['10'], 'me', S, T0))[0]).toMatchObject({ classification: 'ai', by: 'rules' });
    await db.manual_overrides.put({ scope: 'me', userId: '10', handle: 'artist', classification: 'human', note: '', at: T0 });
    expect((await viewsFor(db, ['10'], 'me', S, T0))[0]).toMatchObject({ classification: 'human', by: 'user' });
    expect((await viewsFor(db, ['10'], 'alt', S, T0))[0]).toMatchObject({ classification: 'ai', by: 'rules' });
    await db.manual_overrides.put({ scope: 'global', userId: '10', handle: 'artist', classification: 'mixed', note: '', at: T0 });
    expect((await viewsFor(db, ['10'], 'alt', S, T0))[0]!.classification).toBe('mixed'); expect((await viewsFor(db, ['10'], 'me', S, T0))[0]!.classification).toBe('human');
  });
  it('关注状态按登录账号分开', async () => {
    await seen(100, T0);
    expect((await viewsFor(db, ['10'], 'me', S, T0))[0]!.viewerFollows).toBe(true); expect((await viewsFor(db, ['10'], 'alt', S, T0))[0]!.viewerFollows).toBeNull();
  });
});

describe('查询', () => {
  it('筛选、搜索、分页', async () => {
    const users = Array.from({ length: 30 }, (_, i) => newUser({ id: String(100 + i), handle: `user_${i}`, bio: i % 3 ? '絵' : 'AIイラスト投稿' }));
    const r = await ingest(db, 'me', [batch(userList(...users))], T0);
    await recompute(db, [...r.changed], 'me', S, T0);
    const ai = await queryUsers(db, { classification: 'ai', sort: 'aiScore', limit: 4 });
    expect(ai.total).toBe(10); expect(ai.rows).toHaveLength(4);
    expect((await queryUsers(db, { classification: 'ai', sort: 'handle', offset: 8 })).rows).toHaveLength(2);
    expect((await queryUsers(db, { search: '@USER_12' })).rows.map((x) => x.handle)).toEqual(['user_12']);
  });
});

describe('发现画师', () => {
  it('按标签查，标过不合口味的不再出现，口味随数据导出', async () => {
    const art = (uid: string, handle: string) => [1, 2, 3, 4].map((i) => newTweet({ id: `18000000000000${uid}0${i}`, user: newUser({ id: uid, handle, bio: 'イラスト描きます', media: 800 }), likes: 5000, text: '#イラスト' }));
    const r = await ingest(db, 'me', [batch(timeline(...art('201', 'aa'), ...art('202', 'bb')))], Date.UTC(2027, 0, 5));
    await recompute(db, [...r.changed], 'me', S, Date.UTC(2027, 0, 5));
    expect((await queryUsers(db, { tier: 'any', sort: 'discoverScore' })).rows.map((x) => x.discovery?.tier)).toEqual(['rising', 'rising']);
    await db.taste.put({ userId: '201', liked: false, at: 1 });
    expect((await queryUsers(db, { tier: 'any', sort: 'discoverScore' })).rows.map((x) => x.id)).toEqual(['202']);
    const other = new AppDb(`t${n++}`);
    await importData(other, await exportData(db, S, { includeTweets: true }), 'merge');
    expect(await other.taste.get('201')).toMatchObject({ liked: false });
  });
});

describe('清理、导入导出、迁移', () => {
  it('删除一个人不留关联记录', async () => {
    await seen(100, T0); await db.relationships.put({ from: '1', to: '10', kind: 'follow', tweetId: '', at: T0 }); await recompute(db, ['10'], 'me', S, T0);
    await removeUsers(db, ['10']);
    for (const t of [db.users, db.tweets, db.user_snapshots, db.relationships, db.verdicts, db.viewer_relations]) expect(await t.count()).toBe(0);
  });
  it('清空重读：只清这一个人，名单和别人的关注关系留着', async () => {
    await seen(100, T0);
    await ingest(db, 'me', [batch(userList(newUser({ id: '20', handle: 'other' })), 'Following', '10'), batch(userList(newUser({ id: '10', handle: 'artist' })), 'Following', '20')], T0);
    await recompute(db, ['10', '20'], 'me', S, T0);
    await db.manual_overrides.put({ scope: 'global', userId: '10', handle: 'artist', classification: 'human', note: '', at: T0 });
    const edges = await db.relationships.count();
    await resetUser(db, '10');
    expect(await db.users.toCollection().primaryKeys()).toEqual(['20']); expect(await db.verdicts.toCollection().primaryKeys()).toEqual(['20']);
    expect(await db.tweets.count()).toBe(0); expect(await db.relationships.count()).toBe(edges); expect(await db.manual_overrides.count()).toBe(1);
  });
  it('过期清理保留名单里的人；旧快照每周留一个', async () => {
    await seen(100, T0);
    await ingest(db, 'me', [batch(userList(newUser({ id: '20', handle: 'keep' })))], T0);
    await db.manual_overrides.put({ scope: 'global', userId: '20', handle: 'keep', classification: 'ai', note: '', at: T0 });
    await db.user_snapshots.bulkPut(Array.from({ length: 28 }, (_, i) => ({ userId: '20', at: T0 - i * DAY, media: i, tweets: null, followers: null })));
    const r = await cleanup(db, { retentionDays: 30, maxUsers: 1000 }, T0 + 120 * DAY);
    expect(r.removedUsers).toBe(1); expect(await db.users.toCollection().primaryKeys()).toEqual(['20']); expect(await db.user_snapshots.count()).toBeLessThanOrEqual(5);
  });
  it('超过人数上限先删最久没见的', async () => {
    for (let i = 0; i < 5; i++) await ingest(db, 'me', [batch(userList(newUser({ id: String(50 + i), handle: `u${i}` })))], T0 + i * 1000);
    await cleanup(db, { retentionDays: 365, maxUsers: 2 }, T0 + DAY);
    expect((await db.users.toCollection().primaryKeys()).sort()).toEqual(['53', '54']);
  });
  it('导出再导入数据一致；合并时较新的手动指定胜出；坏文件不改动', async () => {
    await seen(100, T0);
    await db.manual_overrides.put({ scope: 'global', userId: '10', handle: 'artist', classification: 'ai', note: '', at: 5 });
    const json = await exportData(db, S, { includeTweets: true });
    const other = new AppDb(`t${n++}`);
    await other.manual_overrides.put({ scope: 'global', userId: '10', handle: 'artist', classification: 'human', note: '', at: 9 });
    await importData(other, json, 'merge');
    expect(await other.users.count()).toBe(1); expect(await other.tweets.count()).toBe(1); expect((await other.manual_overrides.get(['global', '10']))!.classification).toBe('human');
    await importData(other, json, 'replace'); expect((await other.manual_overrides.get(['global', '10']))!.classification).toBe('ai');
    for (const bad of ['{', '{}', '{"format":"x-art-filter","version":9}', '{"format":"x-art-filter","version":1,"users":[{"id":"x"}]}']) await expect(importData(other, bad, 'replace')).rejects.toThrow();
    expect(await other.users.count()).toBe(1);
  });
  it('以后升级数据库版本时，旧数据保留', async () => {
    await seen(100, T0); const name = db.name; db.close();
    const next = new Dexie(name);
    next.version(2).stores(Object.fromEntries(db.tables.map((t) => [t.name, [t.schema.primKey.src, ...t.schema.indexes.map((i) => i.src)].join(', ')])));
    next.version(3).stores({ users: 'id, handleLower, lastSeen, followers, firstSeen' });
    expect(await next.table('users').count()).toBe(1); next.close();
  });
  it('设置坏了一项，其余保留', () => {
    const s = reviveSettings({ ...S, theme: 'neon', language: 'ja' });
    expect(s.theme).toBe('system'); expect(s.language).toBe('ja'); expect(reviveSettings(undefined)).toEqual(S);
  });
  it('原来允许发图的，自动分析照旧发；新装默认不发', () => {
    const { imageAuto: _a, ...ai } = S.ai;
    expect(reviveSettings({ ...S, ai: { ...ai, send: { ...ai.send, images: true } } }).ai.imageAuto).toBe(true); expect(reviveSettings({ ...S, ai }).ai.imageAuto).toBe(false); expect(S.ai.send.images).toBe(false);
  });
  it('旧版写在模型配置里的保留天数搬到全局；旧备份缺新字段也能导入设置', async () => {
    const old = { ...S, ai: { ...S.ai, textProfileId: 'b', profiles: [{ ...newAiProfile('a'), cacheDays: 7 }, { ...newAiProfile('b'), cacheDays: 90 }] } } as Record<string, any>;
    delete old.ai.resultDays; delete old.hoverCard; delete old.pixivAuto;
    const now = reviveSettings(old);
    expect(now.ai.resultDays).toBe(90); expect(now.ai.profiles).toHaveLength(2); expect(now.ai.profiles[0]).not.toHaveProperty('cacheDays');
    expect(reviveSettings({ ...old, ai: { ...old.ai, resultDays: 5 } }).ai.resultDays).toBe(5);
    const file = JSON.parse(await exportData(db, { ...S, language: 'ja' }, { includeTweets: false }));
    delete file.settings.hoverCard;
    expect((await importData(db, JSON.stringify(file), 'replace')).settings).toMatchObject({ language: 'ja', hoverCard: S.hoverCard });
  });
});
