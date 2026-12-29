import type { Dossier } from '../types';
import { readPlatforms } from './platforms';
import { CAREER, PROCESS } from './text';

export { readEvent } from './events';

const DRAWS = /イラスト|絵描|お絵|絵を|絵師|描[いきく]|作画|漫画|画师|畫師|画手|画画|绘|繪|插画|插畫|约稿|約稿|同人|二創|二次創作|illust|artist|\bart\b|draw|paint|sketch|doodle|commission|comms|그림|일러스트|pixiv|skeb|vgen|fanbox/i;
const TAGS = /イラスト|落書き|らくがき|お絵|ファンアート|絵描き|オリジナル|創作|原创|插画|绘画|fan_?art|illust|artwork|drawing|sketch|artistontwitter|originalcharacter|^oc$|^art$|그림|일러스트/i;

/** 有没有创作的迹象：简介自称画画，或作品带创作话题。没有不等于不是画师 */
export function creativeSigns(d: Dossier): { bio: boolean; tweets: number; any: boolean } {
  const { user: u } = d;
  const about = `${u.name ?? ''}\n${u.bio ?? ''}\n${u.links.join(' ')}`;
  const bio = DRAWS.test(about) || CAREER.test(about) || readPlatforms(u).length > 0;
  const tweets = d.tweets.filter((t) => !t.isRetweet && t.authorId === u.id && t.media.length > 0 && (t.hashtags.some((h) => TAGS.test(h)) || PROCESS.test(t.text))).length;
  return { bio, tweets, any: bio || tweets >= 2 };
}
