import { normalize } from './text';

/**
 * 同人展。写了摊位号说明是出展的人，比只提到展会可信得多（去逛展的、出 Cos 的也会带话题）。
 * AI 作者也有出展的，所以只当真人证据累加，压不过自述用 AI。
 */
const EVENT = '(?<![A-Za-z0-9])C(?:9\\d|1[01]\\d)(?!\\d)|コミケ|冬コミ|夏コミ|コミックマーケット|コミティア|COMITIA|例大祭|即売会|コミトレ|ガタケット|(?<![A-Za-z0-9])(?:CP|CWT)\\d{2}(?!\\d)|Comicup|코믹월드|일러스타|artist alley';
const EVENTS = new RegExp(EVENT, 'iu');
const DAY = '日目|[月火水木金土日]曜|\\((?:[月火水木金土日])\\)';
/** 東3 ヤ-46b、西さ19b、東7【E31a】、南2 j-01a */
const HALL = /[東西南北]\s?\d?\s?(?:ホール|地区)?[\s\-_"”“'「【]*[ぁ-んァ-ヶA-Za-z][\s\-_"”“']*\d{2}(?:ab|a|b)(?![A-Za-z0-9])/u;
/** 没写东西馆时，要同时出现展会名或日期才算：C109 火曜ス13a */
const SPACE = /(?<![A-Za-z0-9])[ぁ-んァ-ヶA-Z][\s\-]?\d{2}(?:ab|a|b)(?![A-Za-z0-9])/u;
const CONTEXT = new RegExp(`${EVENT}|${DAY}`, 'iu');
const NOT_MAKER = /コスプレ|cosplay|レイヤー|코스프레|一般参加|サークル参加(?:しません|なし)/iu;

export type EventSign = { kind: 'booth' | 'mention'; hit: string };

export function readEvent(raw: string): EventSign | null {
  const text = normalize(raw);
  const booth = HALL.exec(text) ?? (CONTEXT.test(text) ? SPACE.exec(text) : null);
  if (booth) return { kind: 'booth', hit: booth[0].trim() };
  const event = EVENTS.exec(text);
  return event && !NOT_MAKER.test(text) ? { kind: 'mention', hit: event[0] } : null;
}
/** 推文：出展方才会发的内容，或带展会话题的作品图 */
const STALL = /お品書き|おしながき|新刊|既刊|サークルカット|頒布|スペース番号|新刊サンプル|场贩|場販|摊位/u;
/** 自己出的同人志：不带展会话题也算 */
const OWN_BOOK = /(?:同人[誌志本]|個人誌|画集|イラスト集)[^\n。]{0,24}(?:表紙|入稿|完成|頒布|脱稿|サンプル|再販|通販開始|封面|场贩|場販|通贩)/u;
export function readEventTweet(raw: string, hashtags: string[]): EventSign | null {
  const text = normalize(raw);
  if (NOT_MAKER.test(text + hashtags.join(' '))) return null;
  const book = OWN_BOOK.exec(text);
  if (book) return { kind: 'booth', hit: book[0] };
  const sign = readEvent(text) ?? readEvent(hashtags.join(' '));
  if (sign?.kind === 'booth') return sign;
  const stall = STALL.exec(text);
  return stall && sign ? { kind: 'booth', hit: `${sign.hit} ${stall[0]}` } : sign;
}
/** 发给模型前遮掉摊位号：凭它能在展会目录里查到人 */
export const maskBooth = (s: string) => s.replace(new RegExp(HALL.source, 'gu'), '[摊位]');
