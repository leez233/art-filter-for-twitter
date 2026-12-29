import { describe, expect, it } from 'vitest';
import { buildInput, buildMessages } from '@/ai';
import { readEvent } from '@/core/detect/events';
import { codes, dossier, run, times, tweet } from './helpers';

const send = { bio: true, tweets: true, stats: true, images: false, identity: false };

describe('同人展', () => {
  it.each(['山田@C109 2日目 東3 ヤ-46b', '山田1日目西さ19b', '山田 C109(水)東1-ケ30b', '山田@C109(木)東7-V19a', '山田C109【2日目_東ア87ab】', '山田@ｺﾐﾃｨｱ158【東1 ち28b】', '山田 C109(火)東7【E31a】', '山田🌙C109火曜ス13a', '山田@C109南2f17a'])('摊位：%s', (s) => expect(readEvent(s)?.kind).toBe('booth'));
  it.each(['C109楽しみ', '冬コミ行きます', 'CP31', 'COMITIA'])('只是提到：%s', (s) => expect(readEvent(s)?.kind).toBe('mention'));
  it.each(['東京都在住', '西口A出口', 'C10H15N', 'ABC109', 'PC100台', 'C109 コスプレ参加', 'C109 一般参加', '身長B80a', 'FF14 絵描き', '東大 B2'])('不算：%s', (s) => expect(readEvent(s)).toBeNull());

  it('有摊位倾向手绘；只提到展会不够', () => {
    expect(run({ user: { name: '山田@C109 2日目 東3 ヤ-46b' } }).classification).toBe('human');
    expect(run({ user: { name: '山田 C109行く' } })).toMatchObject({ classification: 'unknown', humanScore: 15 });
  });
  it('自述用 AI 的人出展，仍判 AI', () => {
    const v = run({ user: { name: '山田@C109 南2f17a', bio: 'AIイラストを投稿しています' } });
    expect(v.classification).toBe('ai'); expect(codes(v)).toContain('event.booth');
  });
  it('只有摊位、简介又提到 AI：不下结论', () => expect(run({ user: { name: '山田@C109 東7T35b', bio: '置き場 AI製' } }).classification).toBe('unknown'));
  it('推文：出展方的内容分高，转推和带 AI 标记的不算', () => {
    const menu = () => tweet({ text: '新刊のお品書きです', hashtags: ['C109'] });
    expect(run({ tweets: times(3, menu) }).evidence.find((e) => e.code === 'event.tweets')?.weight).toBe(35);
    expect(run({ tweets: [tweet({ hashtags: ['C109'] })] }).evidence.find((e) => e.code === 'event.tweets')?.weight).toBe(8);
    expect(codes(run({ tweets: [tweet({ text: '新刊', hashtags: ['C109'], isRetweet: true }), tweet({ text: '新刊', hashtags: ['C109', 'AIイラスト'] })] }))).not.toContain('event.tweets');
  });
  it('自己出的同人志算出展内容，只是提到不算', () => {
    expect(codes(run({ tweets: [tweet({ text: '同人誌『例の本』の表紙が完成しました' })] }))).toContain('event.tweets');
    expect(codes(run({ tweets: [tweet({ text: '同人誌を買ってきた' })] }))).not.toContain('event.tweets');
  });
  it('给模型：知道有摊位，但拿不到昵称和摊位号', () => {
    const input = buildInput(dossier({ user: { name: '山田太郎@C109 東3 ヤ-46b', bio: '東3 ヤ-46b で頒布します' } }), send);
    const text = JSON.stringify(buildMessages({ input, kind: 'text' }));
    expect(input.profile?.doujin_event_in_name_or_bio).toBe('booth');
    expect(input.profile?.bio).toBe('[摊位] で頒布します');
    expect(text).toContain('出展的人里也有用 AI 的'); expect(text).not.toContain('46b'); expect(text).not.toContain('山田');
  });
});
