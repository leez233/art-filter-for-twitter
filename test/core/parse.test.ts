import { describe, expect, it } from 'vitest';
import { harvest, mergeUser, operationOf, parseTweet, parseUser, redact, subjectOf } from '@/core/parse';
import { sanitizeBatch } from '@/core/parse/sanitize';
import { newTweet, newUser, oldTweet, oldUser, timeline, userList } from '../fixtures/x';

const ctx = { op: 'HomeTimeline', subject: { id: null, handle: null }, now: 1 };
const BIG = '1999999999999999999'; // 超过 Number.MAX_SAFE_INTEGER

describe('用户字段', () => {
  it('新旧结构读出同样的内容', () => {
    const a = parseUser(newUser({ id: BIG, handle: 'sample_a', bio: '絵を描く', url: 'https://example.com/' }))!;
    const b = parseUser(oldUser({ id: BIG, handle: 'sample_a', bio: '絵を描く', url: 'https://example.com/' }))!;
    for (const u of [a, b]) expect(u).toMatchObject({ id: BIG, handle: 'sample_a', bio: '絵を描く', media: 120, tweets: 900, followers: 5000, following: 120, createdAt: 1609459200000, website: 'https://example.com/' });
    expect(a.links).toContain('https://skeb.jp/@example');
    expect(a.viewerFollows).toBe(true);
    expect(b.pinnedTweetId).toBe('1700000000000000001');
  });
  it('没有的字段是 null，不是 0 或 false', () => {
    const u = parseUser({ __typename: 'User', rest_id: '5', core: { screen_name: 'bare' } })!;
    expect(u).toMatchObject({ bio: null, media: null, followers: null, viewerFollows: null, blocking: null, verified: null, createdAt: null });
  });
  it('所在地：新旧结构都读', () => {
    const base = { __typename: 'User', rest_id: '5', core: { screen_name: 'x' } };
    for (const n of [{ ...base, location: { location: 'AI学習×' } }, { ...base, legacy: { location: 'AI学習×' } }]) expect(parseUser(n)!.location).toBe('AI学習×');
    expect(parseUser(base)!.location).toBeNull();
  });
  it('主页展示的群组', () => {
    const profilemodules = { v1: [{ profile_module: { __typename: 'CommunitiesModule', config: { community_results: { result: { __typename: 'Community', name: 'AIイラスト部', description: '相互フォロー' } } } } }] };
    expect(parseUser({ ...newUser({ id: '5', handle: 'x' }), profilemodules })!.communities).toEqual(['AIイラスト部 相互フォロー']);
    expect(parseUser(newUser({ id: '5', handle: 'x' }))!.communities).toBeNull();
  });
  it('空简介与缺简介不同', () => expect(parseUser(newUser({ id: '5', handle: 'x', bio: '' }))!.bio).toBe(''));
  it('数字类型的 ID 可能已丢精度，不采用', () => expect(parseUser({ rest_id: 1999999999999999999, core: { screen_name: 'x' } })).toBeNull());
  it('合并时 null 不覆盖已知值', () => {
    const full = parseUser(newUser({ id: '5', handle: 'x', bio: 'hi', media: 10 }))!;
    const part = parseUser({ rest_id: '5', core: { screen_name: 'renamed' }, tweet_counts: { media_tweets: 11 } })!;
    expect(mergeUser(full, part)).toMatchObject({ handle: 'renamed', bio: 'hi', media: 11, links: full.links });
  });
});

describe('推文字段', () => {
  const author = newUser({ id: '10', handle: 'artist', bio: 'x' });
  const other = newUser({ id: '20', handle: 'other', bio: 'y' });
  it('多图、尺寸、话题', () => {
    const t = parseTweet(newTweet({ id: '1800000000000000001', user: author, photos: 4, size: [832, 1216] }))!;
    expect(t.media).toHaveLength(4);
    expect(t.media[0]).toMatchObject({ width: 832, height: 1216, type: 'photo' });
    expect(t.hashtags).toEqual(['オリジナル']);
  });
  it('点赞和浏览数：新旧接口都有，转推不记', () => {
    const p = { id: '1800000000000000001', user: author, likes: 321 };
    expect(parseTweet(newTweet(p))).toMatchObject({ likes: 321, views: 12345 });
    expect(parseTweet(oldTweet(p))).toMatchObject({ likes: 321, views: null });
    expect(parseTweet(newTweet({ ...p, id: '1800000000000000002', rt: newTweet(p) }))!.likes).toBeNull();
  });
  it('新旧接口的同一张图标识一致', () => {
    const p = { id: '1800000000000000001', user: author };
    expect(parseTweet(newTweet(p))!.media[0]!.key).toBe(parseTweet(oldTweet(p))!.media[0]!.key);
  });
  it('AI 披露：有标记 / 没标记 / 不知道', () => {
    const id = '1800000000000000001';
    expect(parseTweet(newTweet({ id, user: author, ai: 'C2paClient' }))).toMatchObject({ aiDisclosed: true, aiSource: 'C2paClient' });
    expect(parseTweet(newTweet({ id, user: author }))!.aiDisclosed).toBe(false);
    expect(parseTweet(oldTweet({ id, user: author }))!.aiDisclosed).toBeNull();
  });
  it.each([['新', newTweet], ['旧', oldTweet]])('%s版转推：图和 AI 标记归原作者', (_n, make) => {
    const inner = make({ id: '1800000000000000001', user: other, photos: 2, ai: 'UserDeclared' });
    const h = harvest(timeline(make({ id: '1800000000000000002', user: author, text: 'RT', photos: 2, rt: inner })), ctx);
    const rt = h.tweets.find((t) => t.id.endsWith('2'))!, orig = h.tweets.find((t) => t.id.endsWith('1'))!;
    expect(rt).toMatchObject({ authorId: '10', isRetweet: true, refAuthorId: '20', media: [], aiDisclosed: null });
    expect(orig).toMatchObject({ authorId: '20', isRetweet: false, aiDisclosed: true });
    expect(orig.media).toHaveLength(2);
    expect(h.edges).toEqual([expect.objectContaining({ from: '10', to: '20', kind: 'retweet' })]);
  });
  it.each([['新', newTweet], ['旧', oldTweet]])('%s版引用单独记为引用关系', (_n, make) => {
    const h = harvest(timeline(make({ id: '1800000000000000002', user: author, quote: make({ id: '1800000000000000001', user: other }) })), ctx);
    expect(h.tweets.find((t) => t.id.endsWith('2'))).toMatchObject({ isQuote: true, isRetweet: false, refAuthorId: '20' });
    expect(h.edges[0]).toMatchObject({ from: '10', to: '20', kind: 'quote' });
  });
  it('TweetWithVisibilityResults 外壳', () => {
    const h = harvest(timeline({ __typename: 'TweetWithVisibilityResults', tweet: newTweet({ id: '1800000000000000001', user: author }) }), ctx);
    expect(h.tweets).toHaveLength(1);
  });
});

describe('关注 / 粉丝名单', () => {
  const people = userList(newUser({ id: '20', handle: 'b' }), newUser({ id: '30', handle: 'c' }));
  const read = (op: string, subject = { id: '10' as string | null, handle: null as string | null }) => { const l = harvest(people, { op, subject, now: 1 }).list; return l && `${l.outgoing ? '主人关注' : '关注主人'}:${l.ids.sort().join()}`; };
  it.each(['Following', 'following'])('%s：主人关注了名单里的人', (op) => expect(read(op)).toBe('主人关注:20,30'));
  it.each(['Followers', 'followers', 'verifiedFollowers', 'FollowersYouKnow', 'BlueVerifiedFollowers'])('%s：名单里的人关注了主人', (op) => expect(read(op)).toBe('关注主人:20,30'));
  it('不知道主人是谁，或不是名单页，就不记', () => { expect(read('Following', { id: null, handle: null })).toBeNull(); expect(read('HomeTimeline')).toBeNull(); });
  it('主人：旧版请求带 userId，新版只带 screenName', () => {
    const url = (v: object) => `https://api.x.com/graphql/abc/followingQuery?variables=${encodeURIComponent(JSON.stringify(v))}`;
    expect(operationOf(url({}))).toBe('following');
    expect(subjectOf(url({ userId: BIG, count: 20 }))).toEqual({ id: BIG, handle: null });
    expect(subjectOf(url({ screenName: 'Some_One', count: 20 }))).toEqual({ id: null, handle: 'some_one' });
    expect(subjectOf('https://api.x.com/graphql/abc/followingQuery', JSON.stringify({ variables: { userId: BIG } })).id).toBe(BIG);
  });
  it('注册时间读不到时从账号 ID 推算，老账号的短 ID 不推', () => {
    expect(new Date(parseUser({ rest_id: '1500000000000000000', core: { screen_name: 'x' } })!.createdAt!).getUTCFullYear()).toBe(2022);
    expect(parseUser({ rest_id: '4300000000', core: { screen_name: 'x' } })!.createdAt).toBeNull();
  });
});

describe('健壮性', () => {
  it('坏数据和循环引用不抛错', () => {
    const loop: Record<string, unknown> = { a: [null, 1, 'x'] };
    loop.self = loop;
    for (const v of [null, 1, 'x', [], {}, loop, { legacy: 5, rest_id: {} }, { __typename: 'Tweet', rest_id: '1', legacy: { full_text: 5 } }]) expect(() => harvest(v, ctx)).not.toThrow();
  });
  it('入库前丢掉伪造的条目', () => {
    const good = parseUser(newUser({ id: '5', handle: 'ok' }))!;
    const b = sanitizeBatch({ source: 'xhr', op: 'A<b>', users: [good, { ...good, id: 'x' }, { ...good, handle: '<img>' }, null], tweets: 'no', edges: [{ from: '1', to: 'z' }] })!;
    expect(b.op).toBe('Ab'); expect(b.users).toHaveLength(1); expect(b.tweets).toEqual([]); expect(b.edges).toEqual([]);
    expect(sanitizeBatch({ source: 'evil' })).toBeNull();
  });
  it('脱敏样本不含原文、ID、链接', () => {
    const s = JSON.stringify(redact(timeline(newTweet({ id: BIG, user: newUser({ id: BIG, handle: 'secret_handle', bio: '秘密の自己紹介', url: 'https://secret.example/' }), ai: 'UserDeclared' }))));
    for (const x of ['secret', '秘密', BIG, 'pbs.twimg', '1798000000000', '5000']) expect(s).not.toContain(x);
    expect(s).toContain('UserDeclared'); expect(s).toContain('has_ai_generated_media');
  });
});
