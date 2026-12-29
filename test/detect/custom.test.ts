import { describe, expect, it } from 'vitest';
import { matchCustomRule } from '@/core/detect';
import { rule } from './helpers';

const re = (pattern: string, sample: string) => matchCustomRule(rule({ pattern, isRegex: true }), sample);

describe('自定义规则', () => {
  it('关键词不分大小写和全半角', () => expect(matchCustomRule(rule({ pattern: 'Nano Banana' }), 'made by ＮＡＮＯ banana')).toEqual({ matched: 'Nano Banana', error: null }));
  it('短英文词要独立成词', () => {
    expect(matchCustomRule(rule({ pattern: 'AI' }), 'rain said').matched).toBeNull();
    expect(matchCustomRule(rule({ pattern: 'AI' }), 'これはAIです').matched).toBe('AI');
  });
  it('正则返回命中的原文', () => expect(re('AI.{0,10}(絵|イラスト)', 'これはAIで作った絵')).toEqual({ matched: 'AIで作った絵', error: null }));
  it.each(['(?:AI|人工)+', '[a-z]+@', 'a.*b', '\\bfoo\\b', '(?<!x)AI', '\\p{Script=Han}{2,4}图', '(?:ab){2,3}c'])('允许：%s', (p) => expect(re(p, 'zz').error).toBeNull());
  it.each(['(a+)+$', '(a*)*b', '(a|aa)+$', '(.*a){20}', '(?:a?){30}a{30}', '(\\w+\\s?)*$', '(a|[ab])+c', '.*.*.*.*x', '(a)\\1'])('拒绝：%s', (p) => {
    const t = performance.now();
    const r = re(p, 'a'.repeat(5000) + '!');
    expect(r.matched).toBeNull(); expect(r.error).toBeTruthy();
    expect(performance.now() - t).toBeLessThan(50);
  });
  it('两个无上限量词也能很快结束', () => {
    const t = performance.now();
    expect(re('a*a*b', 'a'.repeat(1e5)).error).toBeNull();
    expect(performance.now() - t).toBeLessThan(300);
  });
  it.each(['(', '[a', '*', 'x{3,1}'])('写错时返回错误而不是抛出：%s', (p) => expect(re(p, 'x').error).toContain('正则写法有误'));
  it('会匹配空内容的规则被拒绝', () => expect(re('a*', 'b').error).toContain('空内容'));
  it('空白规则', () => expect(matchCustomRule(rule({ pattern: '  ' }), 'x').error).toBeTruthy());
  it('超长文字截断', () => expect(re('needle', 'x'.repeat(1e6) + 'needle').matched).toBeNull());
});
