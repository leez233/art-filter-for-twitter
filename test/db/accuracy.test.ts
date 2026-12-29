import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ACCURACY_MIN_SAMPLE, type AccuracyReport } from '@/app/api';
import { recompute } from '@/background/engine';
import { createService } from '@/background/service';
import { saveSettings } from '@/background/settings';
import { ENGINE_VERSION, evaluate } from '@/core/detect';
import { CLASSES, type Classification, type Override } from '@/core/types';
import { loadDossiers } from '@/db/dossier';
import * as dossierStore from '@/db/dossier';
import { AppDb, type UserRecord } from '@/db/schema';
import { memoryArea } from '../ai/helpers';
import { model, rule, settings, times, tweet, user } from '../detect/helpers';

let db: AppDb, service: ReturnType<typeof createService>;
beforeEach(async () => {
  vi.stubGlobal('chrome', { storage: { local: memoryArea(), session: memoryArea() } });
  vi.stubGlobal('fetch', vi.fn());
  db = new AppDb('accuracy-test');
  await saveSettings(settings());
  service = createService(db);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await db.delete();
});

function profile(id: string, bio = ''): UserRecord {
  const { viewerFollows, followsViewer, blocking, muting, ...u } = user({ id, handle: 'synth_' + id, bio });
  return { ...u, handleLower: u.handle, firstSeen: 1, lastSeen: 1, previousHandles: [], lastSnapshot: null, model: null };
}
const manual = (userId: string, classification: Classification, note = '', scope = 'global'): Override =>
  ({ userId, handle: 'synth_' + userId, classification, note, scope, at: 1 });
const report = (includeImported = false) =>
  service.onRpc('getAccuracyStats', [{ includeImported }], 'global') as Promise<AccuracyReport>;
const exported = (includeImported = false) =>
  service.onRpc('exportAccuracyStats', [{ includeImported }], 'global') as Promise<string>;

const directions = [
  ['human', 'ai'], ['human', 'suspected_ai'], ['human', 'unknown'], ['ai', 'human'], ['ai', 'unknown'],
] as const;

function checkMatrix(matrix: AccuracyReport['matrix'], cells: Record<string, number>) {
  expect(Object.keys(matrix).sort()).toEqual([...CLASSES].sort());
  for (const row of CLASSES) {
    expect(matrix[row]).toEqual(Object.fromEntries(CLASSES.map(col => [col, cells[row + '/' + col] ?? 0])));
  }
}

it('没有指定也给出完整的空报告', async () => {
  const r = await report();
  expect(r).toMatchObject({
    at: expect.any(Number), engineVersion: ENGINE_VERSION, viewer: null, includeImported: false,
    total: 0, imported: 0, pending: 0, noProfile: 0, mismatches: [], mismatchTotal: 0,
    rules: { humanAsAi: [], aiAsHuman: [] },
  });
  checkMatrix(r.matrix, {});
  expect(r.misses).toEqual(directions.map(([manual, auto]) => ({ manual, auto, count: 0, total: 0, rate: null })));
});

it.each(['human', 'ai'] as const)('去掉手动指定 %s 和备注，忽略已保存的手动结论', async classification => {
  await db.users.put(profile('1'));
  const d = (await loadDossiers(db, ['1'], null, Date.now())).get('1')!;
  const auto = evaluate(d, settings()).classification;
  expect(auto).toBe('unknown');
  for (const note of ['', 'AI generated art', '手绘']) {
    await db.manual_overrides.put(manual('1', classification, note));
    await recompute(db, ['1'], null, settings(), Date.now());
    const saved = await db.verdicts.get('1');
    expect(saved).toMatchObject({ classification, by: 'user' });
    const r = await report();
    expect(r.mismatches).toMatchObject([{ userId: '1', manual: classification, auto, by: 'rules' }]);
    expect(r.mismatches[0]!.auto).not.toBe(saved!.classification);
  }
});

it('未登录只看全局，登录后账号指定优先，忽略其他账号', async () => {
  await db.users.bulkPut(['1', '2', '3', '4'].map(id => profile(id)));
  await db.manual_overrides.bulkPut([
    manual('1', 'human'), manual('1', 'ai', '', 'me'), manual('2', 'mixed'),
    manual('3', 'ai', '', 'other'), manual('4', 'reposter', '', 'me'),
  ]);
  const global = await report();
  expect(global).toMatchObject({ viewer: null, total: 2 });
  checkMatrix(global.matrix, { 'human/unknown': 1, 'mixed/unknown': 1 });
  await service.rememberViewer('me');
  const mine = await report();
  expect(mine).toMatchObject({ viewer: 'me', total: 3 });
  checkMatrix(mine.matrix, { 'ai/unknown': 1, 'mixed/unknown': 1, 'reposter/unknown': 1 });
  expect(mine.mismatches.map(m => m.userId).sort()).toEqual(['1', '2', '4']);
});

it('只认生效指定的完整备注“导入”，报告和导出都按开关筛选', async () => {
  await service.rememberViewer('me');
  await db.users.bulkPut(['1', '2', '3', '4'].map(id => profile(id)));
  await db.manual_overrides.bulkPut([
    manual('1', 'ai', '导入'), manual('2', 'ai', '导入'), manual('2', 'human', '', 'me'),
    manual('3', 'human', '导入 '), manual('4', 'human', '非导入'),
  ]);
  for (const includeImported of [false, true]) {
    const total = includeImported ? 4 : 3;
    const r = await report(includeImported);
    expect(r).toMatchObject({ total, imported: 1, includeImported });
    checkMatrix(r.matrix, { 'human/unknown': 3, 'ai/unknown': Number(includeImported) });
    expect(r.mismatches.filter(m => m.imported).map(m => m.userId)).toEqual(includeImported ? ['1'] : []);
    expect(JSON.parse(await exported(includeImported)).samples).toHaveLength(total);
  }
});

it('缺资料和未遇到的用户名分别计数，排除可信名单', async () => {
  await db.manual_overrides.bulkPut([manual('1', 'ai'), manual('2', 'human', '导入')]);
  await db.pending_list.bulkPut((['ai', 'human', 'trusted'] as const).map(target => ({ target, handleLower: 'pending_' + target, at: 1 })));
  expect(await report()).toMatchObject({ noProfile: 2, imported: 0, pending: 2, total: 0 });
});

it.each([19, 20])('手动 human 有 %i 人，比例按各手动分类独立计算', async total => {
  expect(ACCURACY_MIN_SAMPLE).toBe(20);
  const ids = times(total, i => String(i));
  await db.users.bulkPut([...ids.map(id => profile(id, id === '0' ? 'AIイラストを投稿しています' : '')), profile('99')]);
  await db.manual_overrides.bulkPut([...ids.map(id => manual(id, 'human')), manual('99', 'ai')]);
  const r = await report();
  expect(r.total).toBe(total + 1);
  expect(r.misses).toEqual(directions.map(([manual, auto], i) => {
    const count = [1, 0, total - 1, 0, 1][i]!;
    const n = manual === 'human' ? total : 1;
    return { manual, auto, count, total: n, rate: n === 20 ? count / n : null };
  }));
});

it('按方向汇总计分规则，排除说明和非目标误判，同一人重复命中只算一次', async () => {
  // 两条同 ID 的规则制造重复证据。弱规则分别在误判组和对照组中命中。
  const s = await saveSettings(settings({ customRules: [
    rule({ id: 'a', pattern: 'red', weight: 5 }), rule({ id: 'a', pattern: 'ruby', weight: 5 }),
    rule({ id: 'b', pattern: 'blue', side: 'human', weight: 5 }),
    rule({ id: 'suspect', pattern: 'amber' }), rule({ id: 'draw', pattern: 'green', side: 'human' }),
    rule({ id: 'excluded', pattern: 'gray', weight: 5 }),
  ] }));
  const cases = [
    ['human', 'ai', 'AIイラストを投稿しています red ruby Patreon'], ['human', 'suspected_ai', 'amber red'],
    ['human', 'unknown', 'gray'], ['human', 'human', 'green red ruby'],
    ['ai', 'human', 'green blue'], ['ai', 'unknown', 'blue'], ['ai', 'ai', 'AIイラストを投稿しています blue'],
    ['mixed', 'unknown', 'gray'],
  ] as const;
  await db.users.bulkPut(cases.map(([, , bio], i) => profile(String(i), bio)));
  await db.manual_overrides.bulkPut(cases.map(([label], i) => manual(String(i), label)));
  const dossiers = await loadDossiers(db, cases.map((_, i) => String(i)), null, Date.now());
  const verdicts = cases.map((_, i) => evaluate({ ...dossiers.get(String(i))!, override: null }, s));
  expect(verdicts.map(v => v.classification)).toEqual(cases.map(c => c[1]));
  expect(verdicts[0]!.evidence.filter(e => e.code === 'custom.a')).toHaveLength(2);
  expect(verdicts[0]!.evidence.some(e => e.side === 'context')).toBe(true);

  const r = await report();
  checkMatrix(r.matrix, Object.fromEntries(cases.map(([a, b]) => [a + '/' + b, 1])));
  expect(r.mismatchTotal).toBe(6);
  expect(r.mismatches.filter(m => m.focus).map(m => m.userId).sort()).toEqual(['0', '1', '2', '4', '5']);
  expect(r.mismatches.filter(m => !m.focus).map(m => m.userId)).toEqual(['7']);
  for (const group of [r.rules.humanAsAi, r.rules.aiAsHuman]) {
    const counts = group.map(x => x.mismatched);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(group.some(x => x.side === 'context')).toBe(false);
  }
  const misses = (group: typeof r.rules.humanAsAi) => group.filter(x => x.mismatched).sort((a, b) => a.code.localeCompare(b.code));
  expect(misses(r.rules.humanAsAi)).toEqual([
    { code: 'bio.ai.explicit', side: 'ai', mismatched: 1, matched: 0 },
    { code: 'custom.a', side: 'ai', mismatched: 2, matched: 1 },
    { code: 'custom.suspect', side: 'ai', mismatched: 1, matched: 0 },
  ]);
  expect(misses(r.rules.aiAsHuman)).toEqual([
    { code: 'custom.b', side: 'human', mismatched: 2, matched: 1 },
    { code: 'custom.draw', side: 'human', mismatched: 1, matched: 0 },
  ]);
});

it('匿名导出只保留白名单字段，自定义代码不带 ID，证据详情不泄露身份', async () => {
  const id = '839217466501392', handle = 'mock_qz831', name = '合成昵称鸢尾', bio = '合成简介云杉';
  const text = '合成推文灯塔', url = 'https://fixture.invalid/ruby831', note = '私人备注蓝莓';
  const tweetId = '778241365109845', ruleId = 'custom-1789012345678';
  const secrets = [id, handle, name, bio, text, url, note, tweetId, ruleId];
  const s = await saveSettings(settings({ customRules: [
    rule({ id: ruleId, target: 'tweet', pattern: text, name: [id, handle, name, bio, url, note].join(' ') }),
  ] }));
  await db.users.put({ ...profile(id, bio), handle, handleLower: handle, name, website: url });
  const t = tweet({ id: tweetId, authorId: id, text, links: [url] });
  await db.tweets.put({ ...t, mediaKeys: t.media.map(m => m.key), seenAt: Date.now() });
  await db.manual_overrides.put({ ...manual(id, 'human', note), handle });
  const { verdict } = (await recompute(db, [id], null, s, Date.now()))[0]!;
  const hit = verdict.evidence.find(e => e.code === 'custom.' + ruleId)!;
  expect(hit.tweetIds).toContain(tweetId);
  for (const value of [id, handle, name, bio, text, url, note]) expect(hit.detail).toContain(value);

  const raw = await exported();
  for (const value of [...secrets, 'user.override', 'custom.']) expect(raw).not.toContain(value);
  const data = JSON.parse(raw);
  expect(data).toEqual({
    format: 'art-filter-accuracy/1', engineVersion: ENGINE_VERSION, includeImported: false,
    samples: [{
      manual: 'human', auto: 'suspected_ai', by: 'rules', aiScore: verdict.aiScore,
      humanScore: verdict.humanScore, coverage: verdict.coverage, evidence: expect.any(Array),
    }],
  });
  const evidence = data.samples[0].evidence;
  expect(evidence).toContainEqual({ code: 'custom', side: 'ai', weight: 50 });
  for (const e of evidence) expect(e).toEqual({ code: expect.any(String), side: expect.any(String), weight: expect.any(Number) });
});

it('统计和导出保留缓存模型结果，不写任何表、不排队、不联网', async () => {
  await db.users.bulkPut([{ ...profile('1'), model: model({ at: Date.now() }) }, profile('2')]);
  await db.manual_overrides.bulkPut([manual('1', 'human'), manual('2', 'ai')]);
  await recompute(db, ['1', '2'], null, settings(), Date.now());
  const snapshot = () => Promise.all(db.tables.map(async table => [table.name, await table.toArray()]));
  const before = await snapshot();
  const unchanged = async () => {
    expect(await snapshot()).toStrictEqual(before);
    expect(await db.ai_tasks.count()).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  };
  const r = await report();
  await unchanged();
  expect(r.mismatches).toContainEqual(expect.objectContaining({ userId: '1', auto: 'suspected_ai', by: 'model' }));
  const data = JSON.parse(await exported());
  await unchanged();
  expect(data.samples).toContainEqual(expect.objectContaining({ auto: 'suspected_ai', by: 'model' }));
});

it('跨多批保留全部计数，500 人上限优先保留最后一批的重点误判', async () => {
  const ids = times(523, i => String(1000 + i));
  await db.users.bulkPut(ids.map(id => profile(id)));
  await db.manual_overrides.bulkPut(ids.map((id, i) => manual(id, i < 510 ? 'mixed' : 'ai')));
  const r = await report();
  expect(r).toMatchObject({ total: 523, mismatchTotal: 523 });
  checkMatrix(r.matrix, { 'mixed/unknown': 510, 'ai/unknown': 13 });
  expect(r.mismatches).toHaveLength(500);
  expect(new Set(r.mismatches.map(m => m.userId)).size).toBe(500);
  expect(r.mismatches.filter(m => m.focus).map(m => m.userId).sort()).toEqual(ids.slice(510));
  expect(JSON.parse(await exported()).samples).toHaveLength(523);
});

it('匿名样本的顺序不随用户 ID 变化，包括分类相同但分数不同的样本', async () => {
  const bios = ['', 'AIイラストを投稿しています', 'Illustrator / no AI, no NFT'];
  async function samples(order: string[]) {
    await db.users.bulkPut(order.map((bio, i) => profile(String(i), bio)));
    await db.manual_overrides.bulkPut(order.map((_, i) => manual(String(i), 'human')));
    return JSON.parse(await exported()).samples;
  }
  const first = await samples(bios);
  expect(first).toHaveLength(3);
  expect(await samples([...bios].reverse())).toEqual(first);
  expect(await samples([bios[1]!, bios[2]!, bios[0]!])).toEqual(first);
});

it.each([
  { label: '省略参数', args: [] },
  { label: '传入 null', args: [null] },
  { label: '传入字符串开关', args: [{ includeImported: 'yes' }] },
])('统计和导出在$label时默认排除导入名单', async ({ args }) => {
  await db.users.bulkPut([profile('1'), profile('2')]);
  await db.manual_overrides.bulkPut([manual('1', 'human'), manual('2', 'ai', '导入')]);
  const r = await service.onRpc('getAccuracyStats', args, 'global');
  expect(r).toMatchObject({ includeImported: false, total: 1, imported: 1, mismatches: [{ userId: '1' }] });
  const data = JSON.parse(await service.onRpc('exportAccuracyStats', args, 'global') as string);
  expect(data).toMatchObject({ includeImported: false, samples: [{ manual: 'human' }] });
});

it('每读满 100 人后，下一批必须等计时器触发才开始', async () => {
  await db.manual_overrides.bulkPut(times(201, i => manual(String(i), 'human')));
  // 先让 IndexedDB 完成名单查询。第一批开始后只模拟 setTimeout，排除数据库自身的异步等待。
  let signal!: () => void;
  const started = new Promise<void>(resolve => { signal = resolve; });
  const batches: number[] = [];
  const load = vi.spyOn(dossierStore, 'loadDossiers').mockImplementation(async (_, ids) => {
    if (!batches.length) {
      vi.useFakeTimers({ toFake: ['setTimeout'] });
      signal();
    }
    batches.push(ids.length);
    return new Map();
  });
  try {
    const pending = report();
    await Promise.race([started, pending]);
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(batches).toEqual([100]);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(0);
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(batches).toEqual([100, 100]);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(0);
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(batches).toEqual([100, 100, 1]);
    expect(await pending).toMatchObject({ noProfile: 201 });
  } finally {
    vi.useRealTimers();
    load.mockRestore();
  }
});
