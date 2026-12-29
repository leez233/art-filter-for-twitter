import type { XUser } from '@/core/types';

/** bans_ai：约稿平台，禁止 AI 作品；fan_no_ai：赞助平台，也禁止 AI 作品；neutral：不能说明任何事；ai：AI 绘图站。政策来源见 docs/检测规则.md */
type Kind = 'bans_ai' | 'fan_no_ai' | 'neutral' | 'ai';
interface Platform { name: string; kind: Kind; link: RegExp; text?: RegExp }

const host = (h: string) => new RegExp(`(?<![a-z0-9-])(?:${h.replace(/\./g, '\\.')})(?![a-z0-9.-]*[a-z0-9-]\\.[a-z])`, 'i');
const PLATFORMS: Platform[] = [
  { name: 'Skeb', kind: 'bans_ai', link: host('skeb.jp'), text: /(?<![a-z])skeb(?![a-z])/i },
  { name: 'VGen', kind: 'bans_ai', link: host('vgen.co'), text: /(?<![a-z])vgen(?![a-z])/i },
  { name: 'Pixiv 约稿', kind: 'bans_ai', link: /pixiv\.net\/(?:[a-z]{2}\/)?(?:users\/\d+\/)?requests?(?![a-z])/i, text: /pixiv ?(?:リクエスト|requests?(?![a-z]))/i },
  { name: 'PixAI', kind: 'ai', link: host('pixai.art|pix.ai') },
  { name: 'SeaArt', kind: 'ai', link: host('seaart.ai') },
  { name: 'Prompton', kind: 'ai', link: host('prompton.io') },
  { name: 'Civitai', kind: 'ai', link: host('civitai.com|civitai.red') },
  { name: 'ちちぷい', kind: 'ai', link: host('chichi-pui.com') },
  { name: 'AIPictors', kind: 'ai', link: host('aipictors.com') },
  { name: 'Tensor.Art', kind: 'ai', link: host('tensor.art') },
  { name: 'LiblibAI', kind: 'ai', link: host('liblib.art|liblib.ai') },
  { name: 'NovelAI', kind: 'ai', link: host('novelai.net') },
  // 2023 年 7 月起规约禁止 AI 生成作品，2026-12-29 核对时没有放开的消息
  { name: 'FANBOX', kind: 'fan_no_ai', link: host('fanbox.cc'), text: /fanbox/i },
  { name: 'Patreon', kind: 'neutral', link: host('patreon.com'), text: /patreon/i },
  { name: 'Fantia', kind: 'neutral', link: host('fantia.jp'), text: /fantia/i },
  { name: 'BOOTH', kind: 'neutral', link: host('booth.pm') },
  { name: 'Ko-fi', kind: 'neutral', link: host('ko-fi.com') },
  { name: 'Pixiv', kind: 'neutral', link: host('pixiv.net|pixiv.me') },
];

/** 委托人的说法：「Skebで描いてもらいました」 */
const CLIENT = /描いて(?:もら|いただ|頂|下さ|くださ)|書いて(?:もら|いただ|頂)|(?<!ご)依頼(?:しま|した|して|品)|お願いし(?:ま|た|て)|リクエストし(?:ま|た|て)|納品(?:され|していただ|して頂|して(?:もら|くださ))|commissioned (?:from|by)|I commissioned|art by|(?:约|約)的稿/iu;
const VENUE = /(?<![a-z])(?:skeb|vgen)(?![a-z])|pixiv ?(?:リクエスト|requests?)/iu;
const DELIVER = /納品し|納品(?:完了|物|イラスト|です)|描きました|描かせて|(?:ご依頼|リクエスト)(?:を|で)?(?:いただ|頂|ありがと)|ご依頼(?:品|絵|イラスト)|commission(?:ed)? for|(?:finished|completed|delivered)[^\n]{0,20}commission|(?:交稿|完稿)/iu;

/** 简介说的是找人画，不是自己接稿 */
export const isClientBio = (bio: string) => CLIENT.test(bio);

export const deliveredOn = (text: string): string | null =>
  VENUE.test(text) && DELIVER.test(text) && !CLIENT.test(text) ? VENUE.exec(text)![0] : null;

export interface PlatformHit { name: string; kind: Kind; viaLink: boolean }
export function readPlatforms(u: XUser): PlatformHit[] {
  const bio = u.bio ?? '';
  const urls = [...u.links, u.website ?? '', bio].join('\n');
  if (!urls.trim()) return [];
  const out: PlatformHit[] = [];
  for (const p of PLATFORMS) {
    if (p.link.test(urls)) out.push({ name: p.name, kind: p.kind, viaLink: true });
    else if (p.text?.test(bio) && !(p.kind === 'bans_ai' && CLIENT.test(bio))) out.push({ name: p.name, kind: p.kind, viaLink: false });
  }
  return out;
}
export const platformsOf = (user: XUser): string[] => readPlatforms(user).map((p) => p.name);
