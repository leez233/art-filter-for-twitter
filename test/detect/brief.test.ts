import { describe, expect, it } from 'vitest';
import { BUILTIN_RULES, briefOf } from '@/core/detect';
import { run, times, tweet } from './helpers';

describe('精简依据', () => {
  it('只取支持结论的两条，带条数', () => {
    expect(briefOf(run({ user: { bio: 'AIイラストを投稿しています' }, tweets: times(13, () => tweet({ hashtags: ['AIart'] })) }))).toBe('简介自述 · AI 话题 ×13');
    expect(briefOf(run({ user: { name: '山田@C109 東3 ヤ-46b', bio: 'skeb.jp/@x AI学習禁止' } }))).toBe('同人展摊位 · 反对 AI');
  });
  it('未知不列依据', () => expect(briefOf(run({ user: { bio: 'AI学習禁止 絵描き' } }))).toBe(''));
  it('每条计分的规则都有简称', () => {
    for (const r of BUILTIN_RULES.filter((x) => x.side !== 'context' && x.source !== 'user')) {
      const cls = r.side === 'human' ? 'human' as const : r.side === 'mixed' ? 'mixed' as const : 'ai' as const;
      const s = briefOf({ classification: cls, evidence: [{ code: r.code, side: r.side, strength: 'medium', weight: 10, source: r.source, detail: '', at: null }] });
      expect(s, r.code).not.toBe(''); expect([...s].length, r.code).toBeLessThanOrEqual(12);
    }
  });
});
