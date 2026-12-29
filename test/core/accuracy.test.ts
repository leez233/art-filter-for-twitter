import { expect, it } from 'vitest';
import { accuracyExport, summarizeAccuracy, type AccuracySample } from '@/core/accuracy';
import { CLASSES, type Classification, type Evidence } from '@/core/types';
import { verdict } from '../ai/helpers';
import { times } from '../detect/helpers';

const counts = { at: 123, engineVersion: 28, viewer: 'viewer_mock', includeImported: false, imported: 0, noProfile: 0, pending: 0 };

function sample(manual: Classification, auto: Classification, evidence: Evidence[] = [], id = '9001'): AccuracySample {
  return {
    userId: id, handle: 'mock_' + id, name: '合成昵称', manual, imported: false,
    verdict: verdict({ userId: id, classification: auto, evidence }),
  };
}

function hit(code: string, weight: number, side: Evidence['side'] = 'ai'): Evidence {
  return { code, weight, side, source: 'bio', strength: 'medium', detail: '合成证据详情', at: 1, tweetIds: ['987654321'] };
}

it('不一致名单只展示计分代码，同一代码取最高权重并从高到低排列', () => {
  const s = sample('human', 'ai', [
    hit('custom.middle', 35), hit('custom.high', 10), hit('activity.media_share', 0, 'context'),
    hit('custom.low', 15, 'human'), hit('custom.high', 80),
  ]);
  const r = summarizeAccuracy([s], counts);
  expect(r.mismatches).toMatchObject([{ codes: ['custom.high', 'custom.middle', 'custom.low'] }]);
});

it('7×7 对照表按手动分类分行、自动分类分列，未出现的组合填零', () => {
  const samples = CLASSES.flatMap((manual, i) => CLASSES.flatMap((auto, j) =>
    times((i + 2 * j) % 4, () => sample(manual, auto))));
  const { matrix } = summarizeAccuracy(samples, counts);
  expect(Object.keys(matrix)).toHaveLength(7);
  CLASSES.forEach((manual, i) => {
    expect(Object.keys(matrix[manual])).toHaveLength(7);
    CLASSES.forEach((auto, j) => expect(matrix[manual][auto]).toBe((i + 2 * j) % 4));
  });
});

it.each([19, 20])('手动分类各有 %i 人时五项重点判错的顺序、分母和比例', total => {
  const samples = [
    ...times(total, i => sample('human', i < 1 ? 'ai' : i < 3 ? 'suspected_ai' : i < 6 ? 'unknown' : 'human')),
    ...times(total, i => sample('ai', i < 4 ? 'human' : i < 9 ? 'unknown' : 'ai')),
  ];
  const rate = (n: number) => total === 19 ? null : n / 20;
  expect(summarizeAccuracy(samples, counts).misses).toEqual([
    { manual: 'human', auto: 'ai', count: 1, total, rate: rate(1) },
    { manual: 'human', auto: 'suspected_ai', count: 2, total, rate: rate(2) },
    { manual: 'human', auto: 'unknown', count: 3, total, rate: rate(3) },
    { manual: 'ai', auto: 'human', count: 4, total, rate: rate(4) },
    { manual: 'ai', auto: 'unknown', count: 5, total, rate: rate(5) },
  ]);
});

it('重点误判排在前面，展示上限不影响实际不一致人数', () => {
  const r = summarizeAccuracy([
    ...times(501, i => sample('mixed', 'human', [], String(i))),
    sample('ai', 'unknown', [], '8001'), sample('human', 'ai', [], '8002'), sample('ai', 'ai'),
  ], counts);
  expect(r.total).toBe(504);
  expect(r.mismatchTotal).toBe(503);
  expect(r.mismatches).toHaveLength(500);
  expect(r.mismatches.slice(0, 2).map(m => m.userId).sort()).toEqual(['8001', '8002']);
  expect(r.mismatches.map(m => m.focus)).toEqual([true, true, ...Array(498).fill(false)]);
});

it('两组规则各自统计判错和判对的人数，手绘判未知不进入规则汇总', () => {
  const a = hit('custom.red', 55), b = hit('custom.blue', 45, 'human');
  const r = summarizeAccuracy([
    sample('human', 'ai', [a, a]), sample('human', 'suspected_ai', [a]),
    sample('human', 'unknown', [a, b]), sample('human', 'human', [a]),
    sample('ai', 'human', [b]), sample('ai', 'unknown', [b]), sample('ai', 'ai', [b]),
  ], counts);
  expect(r.rules).toEqual({
    humanAsAi: [{ code: a.code, side: 'ai', matched: 1, mismatched: 2 }],
    aiAsHuman: [{ code: b.code, side: 'human', matched: 1, mismatched: 2 }],
  });
});

it('匿名导出逐层只保留白名单字段，隐藏自定义规则 ID', () => {
  const s = sample('human', 'suspected_ai', [hit('custom.custom-123456789', 50)]);
  expect(accuracyExport([s], counts)).toStrictEqual({
    format: 'art-filter-accuracy/1', engineVersion: 28, includeImported: false,
    samples: [{
      manual: 'human', auto: 'suspected_ai', by: 'rules', aiScore: 50, humanScore: 0, coverage: 0.5,
      evidence: [{ code: 'custom', side: 'ai', weight: 50 }],
    }],
  });
});

it('打乱样本后导出文本完全一致，包括分类和分数相同、证据不同的样本', () => {
  const a = sample('human', 'suspected_ai', [hit('tweet.ai_text', 50)], '1');
  const b = sample('human', 'suspected_ai', [hit('dimensions.generator', 50)], '2');
  const c = sample('ai', 'unknown', [], '3');
  const d = sample('human', 'suspected_ai', [hit('custom.test', 60)], '4');
  d.verdict.aiScore = 60;
  const json = (rows: AccuracySample[]) => JSON.stringify(accuracyExport(rows, counts));
  expect(json([a, b, c, d])).toBe(json([d, c, b, a]));
});
