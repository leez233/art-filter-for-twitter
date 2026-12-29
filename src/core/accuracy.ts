import { ACCURACY_MIN_SAMPLE, type AccuracyMismatch, type AccuracyReport, type AccuracyRuleCount } from '@/app/api';
import { CLASSES, type Classification, type Verdict } from './types';

export interface AccuracySample {
  userId: string;
  handle: string;
  name: string | null;
  manual: Classification;
  imported: boolean;
  verdict: Verdict;
}

type Counts = Pick<AccuracyReport, 'at' | 'engineVersion' | 'viewer' | 'includeImported' | 'imported' | 'noProfile' | 'pending'>;
const FOCUS = [
  ['human', 'ai'], ['human', 'suspected_ai'], ['human', 'unknown'],
  ['ai', 'human'], ['ai', 'unknown'],
] as const;
const LIMIT = 500;

function automaticSource({ by }: Verdict) {
  if (by === 'user') throw new Error('误判统计需要去掉手动指定后的结论');
  return by;
}

type RuleCounts = Map<string, AccuracyRuleCount>;

function countRules(group: RuleCounts, verdict: Verdict, field: 'matched' | 'mismatched') {
  const seen = new Set<string>();
  for (const { code, side } of verdict.evidence) {
    if (side === 'context' || seen.has(code)) continue;
    seen.add(code);
    const row = group.get(code) ?? { code, side, matched: 0, mismatched: 0 };
    row[field]++;
    group.set(code, row);
  }
}

function sortedRules(group: RuleCounts) {
  return [...group.values()].sort((a, b) => b.mismatched - a.mismatched);
}

export function summarizeAccuracy(samples: readonly AccuracySample[], counts: Counts): AccuracyReport {
  const matrix = Object.fromEntries(CLASSES.map((manual) =>
    [manual, Object.fromEntries(CLASSES.map((auto) => [auto, 0]))],
  )) as AccuracyReport['matrix'];
  const humanAsAi: RuleCounts = new Map(), aiAsHuman: RuleCounts = new Map();
  const focused: AccuracyMismatch[] = [], others: AccuracyMismatch[] = [];
  let total = 0, mismatchTotal = 0;

  for (const { userId, handle, name, manual, imported, verdict } of samples) {
    if (imported && !counts.includeImported) continue;
    const { classification: auto, aiScore, humanScore, coverage } = verdict;
    total++;
    matrix[manual][auto]++;
    if (manual === 'human') {
      if (auto === 'human') countRules(humanAsAi, verdict, 'matched');
      else if (auto === 'ai' || auto === 'suspected_ai') countRules(humanAsAi, verdict, 'mismatched');
    } else if (manual === 'ai') {
      if (auto === 'ai') countRules(aiAsHuman, verdict, 'matched');
      else if (auto === 'human' || auto === 'unknown') countRules(aiAsHuman, verdict, 'mismatched');
    }
    if (manual === auto) continue;
    mismatchTotal++;
    const focus = FOCUS.some(([m, a]) => m === manual && a === auto);
    const list = focus ? focused : others;
    if (list.length >= LIMIT) continue;
    const codes = verdict.evidence.filter((e) => e.side !== 'context').sort((a, b) => b.weight - a.weight).map((e) => e.code);
    list.push({ userId, handle, name, manual, auto, by: automaticSource(verdict), aiScore, humanScore, coverage, codes: [...new Set(codes)], imported, focus });
  }

  const misses = FOCUS.map(([manual, auto]) => {
    const count = matrix[manual][auto];
    const total = Object.values(matrix[manual]).reduce((sum, n) => sum + n, 0);
    return { manual, auto, count, total, rate: total < ACCURACY_MIN_SAMPLE ? null : count / total };
  });
  return {
    ...counts, total, matrix, misses, mismatchTotal, mismatches: focused.concat(others).slice(0, LIMIT),
    rules: { humanAsAi: sortedRules(humanAsAi), aiAsHuman: sortedRules(aiAsHuman) },
  };
}

/** 只取允许导出的字段，连同分时的排序也只用匿名数据。 */
export function accuracyExport(samples: readonly AccuracySample[], { engineVersion, includeImported }: Pick<Counts, 'engineVersion' | 'includeImported'>) {
  const rows = samples.filter((s) => includeImported || !s.imported).map(({ manual, verdict }) => {
    const { classification: auto, aiScore, humanScore, coverage } = verdict;
    const evidence = verdict.evidence.map(({ code, side, weight }) => ({
      code: code.startsWith('custom.') ? 'custom' : code, side, weight,
    }));
    return { manual, auto, by: automaticSource(verdict), aiScore, humanScore, coverage, evidence };
  });
  rows.sort((a, b) => a.manual.localeCompare(b.manual) || a.auto.localeCompare(b.auto)
    || a.aiScore - b.aiScore || a.humanScore - b.humanScore || a.coverage - b.coverage
    || a.by.localeCompare(b.by) || JSON.stringify(a.evidence).localeCompare(JSON.stringify(b.evidence)));
  return { format: 'art-filter-accuracy/1', engineVersion, includeImported, samples: rows };
}
