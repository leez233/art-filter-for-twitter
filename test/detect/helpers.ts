import { evaluate } from '@/core/detect';
import { DEFAULT_SETTINGS, type CustomRule, type Settings } from '@/core/settings';
import type { Dossier, ModelResult, Snapshot, TrustedLink, XTweet, XUser } from '@/core/types';

export const DAY = 864e5;
export const NOW = Date.UTC(2026, 11, 28);
let seq = 0;

export const user = (p: Partial<XUser> = {}): XUser => ({
  id: 'u1', handle: 'sample', name: null, bio: null, createdAt: null, website: null, links: [], followers: null, following: null, tweets: null, media: null,
  viewerFollows: null, followsViewer: null, blocking: null, muting: null, verified: null, professional: null, pinnedTweetId: null, avatar: null, ...p,
});
export const tweet = (p: Partial<XTweet> & { w?: number; h?: number; images?: number } = {}): XTweet => {
  const { w = 1500, h = 2000, images = 1, ...rest } = p;
  const id = String(++seq);
  return {
    id, authorId: 'u1', createdAt: NOW - DAY, text: '', lang: null, hashtags: [], links: [], isRetweet: false, isQuote: false, isReply: false, refTweetId: null, refAuthorId: null,
    media: Array.from({ length: images }, (_, i) => ({ key: `${id}_${i}`, type: 'photo' as const, url: '', width: w, height: h, alt: null })), aiDisclosed: null, aiSource: null, likes: null, views: null, ...rest,
  };
};
export const times = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
export const snap = (daysAgo: number, media: number | null): Snapshot => ({ userId: 'u1', at: NOW - daysAgo * DAY, media, tweets: null, followers: null });
export const link = (id: string, p: Partial<TrustedLink> = {}): TrustedLink => ({ id, handle: 'artist_' + id, followingCount: 200, at: NOW - DAY, count: 1, ...p });
export const model = (p: Partial<ModelResult> = {}): ModelResult => ({
  classification: 'ai', aiScore: 95, humanScore: 5, evidence: ['手部结构异常'], counterEvidence: [], missingInformation: [], requiresVisualReview: false, usedVision: true, model: 'test-model', at: NOW, ...p,
});
export const rule = (p: Partial<CustomRule> = {}): CustomRule => ({ id: 'r1', name: '测试规则', pattern: 'x', isRegex: false, target: 'bio', side: 'ai', weight: 50, enabled: true, ...p });
export const settings = (p: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...p });

export const dossier = (p: Omit<Partial<Dossier>, 'user'> & { user?: Partial<XUser> } = {}): Dossier => ({
  tweets: [], snapshots: [], social: { trustedFollowers: [], trustedRetweeters: [], retweetedAi: [] }, model: null, override: null, now: NOW, ...p, user: user(p.user),
});
export const run = (p: Parameters<typeof dossier>[0] = {}, s: Partial<Settings> = {}) => evaluate(dossier(p), settings(s));
export const codes = (v: ReturnType<typeof run>) => v.evidence.map((e) => e.code);

/** 人工编写的真人 / 反 AI 简介。真实数据里没有真人样本，误判率只能靠这组粗看 */
export const HUMAN_BIOS = [
  'イラストレーター｜AI学習・無断転載禁止', '無断転載・AI学習・自作発言禁止です', 'Illustrator / no AI, no NFT', 'I hate AI art. Digital artist', 'AI artists DNI', 'Not AI! hand drawn art',
  'AI絵師はブロックします', 'AI使用者、NFT関係者はフォローしないでください', '生成AIは使用していません。イラスト描きます', 'AIイラスト、NFT、無断転載はNG', '手绘画师，禁止喂AI', '非AI 手绘 插画师', 'AI绘图勿扰',
  'AI 학습 금지 그림쟁이', 'AI 그림 싫어요', 'AI그림 사용하지 않아요 일러스트', 'AIではなく手描きです', 'Please do not use my art to train AI', 'AIイラスト好きな人はフォローしないで', 'My art is not AI generated',
  '100% human made, AI-free', 'I draw. Block if you use AI art', 'no reposts / AI generated / edits. artist', 'Digital artist. Do not use my works for AI, NFT', '絵描き。AI生成・加工に使用しないでください', '生成AIに反対。イラスト',
  'AI art is not art', 'AI art = block. illustrator', 'AI絵嫌い 絵描き', 'My works are 100% human, never AI', 'NO AI TRAINING. artist', '拒绝AI 插画', '请勿将我的作品用于AI训练', 'Artist | AI/NFT ❌', '絵の無断使用、AIへの利用禁止',
  'AI artists get blocked on sight. illustrator', 'support human artists, no generative AI', 'AIイラストには反対です', 'AI生成画像の投稿はしません 絵描き', 'AI is theft. artist', 'AI使ってません 絵', 'I do not use AI. artist', 'Not an AI artist',
];

/** 真人的难写法：没认成反对也行，但绝不能认成 AI 或混合 */
export const HARD_HUMAN_BIOS = [
  'AI-generated art has no soul. Painter', 'Not interested in AI art. Painter', 'AI絵師様はご遠慮ください', '抄袭AI画图的都死 画师', '看到AI图就拉黑 画师', '本人作品均为手绘，与AI无关', 'My art was stolen by AI art thieves',
  'AI 그림 아닙니다 손그림', 'AI illustrators, please leave. I paint', 'Artist | Human | AI art is cringe', 'AI art? Nope. 2D artist', '生成AIとは無縁の絵描き', 'AI生成的图不要发给我', 'AIイラストより手描き派 絵師', 'AI絵が溢れてつらい絵描き',
  'Using AI is cheating. artist', 'AI로 그린 그림 보면 차단', 'Midjourney users can go to hell. artist', 'Glazed and Nightshaded against Stable Diffusion', 'NovelAIに絵柄を学習された絵師', 'NovelAI禁止 絵師', 'no midjourney, no stable diffusion. illustrator',
  'Real art > AI art. artist', 'AI artist? No, human. painter', 'AI絵と間違われますが手描きです', 'AIイラスト見分けられます 絵師', 'I report AI art accounts. illustrator', 'AIに負けない絵師', 'Artist who loathes AI images', '画风像AI但是是手绘',
  'Down with AI art! Human illustrator', 'Ai Hoshino art', 'Ai chan fan art', 'Kizuna AI イラスト', '星野アイ/AIちゃん イラスト', 'My OCs were fed into NovelAI without permission', '水彩手绘，看不起AI绘画', 'AI생성 이미지 업로드 금지 / 그림', '妻がAI絵師です',
  'AI art, NFTs, crypto → instant block. artist', 'Digital artist fighting for a world after AI art', 'AI絵アカウントはブロ解します', 'Artist. My work may not be used to train AI models', 'no permission for AI use | Illustrator', 'AI無断学習禁止｜漫画家',
  '無断転載/AI学習/トレス禁止', 'DO NOT repost, trace, or use for AI', '❌AI ❌NFT ❌Repost artist', '作品のAI利用、AI生成素材としての利用を禁じます', 'AI生成ツール使用者のリクエスト不可 Skeb募集中', 'AI生成イラストの依頼や加筆依頼は受けておりません',
];
