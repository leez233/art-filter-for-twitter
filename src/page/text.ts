import type { Tier } from '@/core/discover';
import type { Settings } from '@/core/settings';
import type { Classification } from '@/core/types';
import type { CollectEnd, DeepStep } from './protocol';

type Lang = Settings['language'];
/** 页面脚本只带自己用得到的文案，不打包设置页的整套翻译 */
const zh = {
  classes: { ai: 'AI', suspected_ai: '疑似 AI', mixed: '混合', human: '手绘', unknown: '未知', non_artist: '非画师', reposter: '搬运' } as Record<Classification, string>,
  disclosed: '含 AI 图', disclosedWhy: 'X 标记这条推文含 AI 图', taggedWhy: '作者给这条推文打了 AI 话题', disclosedBrief: 'X 标记', taggedBrief: '作者打了 AI 话题', statedWhy: '作者在正文里写了这张图是 AI 做的', statedBrief: '作者写明用 AI', byUser: '你指定的', folded: '已折叠', peek: '展开', block: '屏蔽', blockHint: '用 X 自己的菜单屏蔽此人。X 要求确认时，请在它的对话框里点', blockFailed: '没找到 X 的屏蔽选项，请从右上角“…”里手动屏蔽', trust: '不是 AI',
  created: '注册时间', rate: '近 30 天媒体推文', perDay: (n: string) => `每天 ${n} 条`, labels: '带 AI 标记的推文', of: (a: number, b: number) => `${a} / ${b}`,
  trusted: '可信画师关注', people: (n: number) => `${n} 位`, platforms: '商业平台', coverage: '资料完整度', checked: '上次判断', unknown: '未知', none: '无',
  tiers: { newcomer: '新来 X', established: '成熟画师', rising: '潜力画师' } as Record<Tier, string>, scoreRow: '评分', side: { ai: 'AI', human: '手绘' }, lean: { ai: '偏 AI', human: '偏手绘' }, noScore: '资料太少，还没有分数', judging: '判断中', prolific: '疑似高产', thin: '资料少', deep: '深入分析', deepHint: '多抓一些对方的作品，再让模型重新分析。会在右下角开一个小窗口', deepSteps: { queue: '排队中', collect: '抓取作品', covered: '小窗口被挡住，点这里', wait: 'X 报错，稍等重试', circle: '看被谁关注', pixiv: '核对 Pixiv', model: '模型分析', done: '完成' } as Record<DeepStep, string>, deepLost: '分析中断了，请再点一次', deepStill: '看过更多作品后仍然判断不了', waiting: '模型分析中', more: '展开全部', collect: '多抓一些', collectHint: '在右下角开一个小窗口翻对方的媒体页，当前页面不动', collecting: (n: number) => `正在小窗口里多抓作品，已读到 ${n} 条。别把小窗口完全挡住…`, collected: (n: number, end: CollectEnd) => `${{ bottom: '翻到底了', limit: '已经够多', empty: 'X 没有给出内容，过一会儿再试', covered: '小窗口一直被挡住，已停下', closed: '小窗口已关闭', error: 'X 报错、停止加载了，过十分钟再试' }[end]}，共读到 ${n} 条。`, collectBar: '正在多读一些作品，完成后自动关闭。请别完全挡住这个窗口', noClue: '没发现线索',
  noReason: '还没有足够证据', scoreNote: '分数和结论由规则累计得出，不是概率。', mark: '标为 AI', clear: '撤销指定', setTo: '改为…', pixiv: '核对 Pixiv', pixivBusy: '正在核对 Pixiv…', pixivRow: 'Pixiv 标注', pixivNone: '没有投稿', pixivOf: (a: number, h: number, n: number) => (a ? `AI ${a} / ${n} 件` : h ? `非 AI ${h} / ${n} 件` : `${n} 件都没填`), reanalyze: '重新分析', reanalyzing: '正在重新分析…', recomputed: '已按最新规则重算。', modelWorking: '模型正在分析，完成后自动更新…', modelFailed: '模型分析没有成功：', failed: '没有成功：', loading: '正在读取…', close: '关闭', drag: '拖动可移动', trustArtist: '设为可信画师', untrust: '移出可信画师',
};
const en: typeof zh = {
  classes: { ai: 'AI', suspected_ai: 'Likely AI', mixed: 'Mixed', human: 'Hand-drawn', unknown: 'Unknown', non_artist: 'Not an artist', reposter: 'Reposts' },
  disclosed: 'AI media', disclosedWhy: 'X labels this post as containing AI media', taggedWhy: 'The author tagged this post as AI', disclosedBrief: 'X label', taggedBrief: 'tagged by author', statedWhy: 'The author says this post was made with AI', statedBrief: 'stated by author', byUser: 'Set by you', folded: 'Folded', peek: 'Show', block: 'Block', blockHint: 'Blocks this person through X\u2019s own menu. Confirm in X\u2019s dialog if it asks', blockFailed: 'X\u2019s block option was not found. Use the \u201c\u2026\u201d menu instead', trust: 'Not AI',
  created: 'Joined', rate: 'Media posts, 30 days', perDay: (n) => `${n} per day`, labels: 'Posts labelled AI', of: (a, b) => `${a} / ${b}`,
  trusted: 'Followed by trusted artists', people: (n) => `${n}`, platforms: 'Platforms', coverage: 'Data completeness', checked: 'Last checked', unknown: 'Unknown', none: 'None',
  tiers: { newcomer: 'New to X', established: 'Established', rising: 'Rising' }, scoreRow: 'Scores', side: { ai: 'AI', human: 'Hand-drawn' }, lean: { ai: 'leans AI', human: 'leans hand-drawn' }, noScore: 'Too little data to score', judging: 'Checking', prolific: 'very frequent posts', thin: 'little data', deep: 'Analyze deeper', deepHint: 'Reads more of their posts, then asks the model again. Opens a small window', deepSteps: { queue: 'Queued', collect: 'Reading posts', covered: 'Window covered, click here', wait: 'X error, retrying soon', circle: 'Checking their followers', pixiv: 'Checking Pixiv', model: 'Analyzing', done: 'Done' }, deepLost: 'Analysis was interrupted, please try again', deepStill: 'Still unclear after reading more posts', waiting: 'Model analyzing', more: 'Show all', collect: 'Read more posts', collectHint: 'Opens a small window that scrolls their media page. This page stays put', collecting: (n) => `Reading more in the small window: ${n} posts. Keep it at least partly visible…`, collected: (n, end) => `${{ bottom: 'Reached the end', limit: 'Enough posts read', empty: 'X returned nothing, try again later', covered: 'Stopped: the small window stayed covered', closed: 'Small window closed', error: 'X stopped loading, try again in ten minutes' }[end]}. ${n} posts read.`, collectBar: 'Reading more posts. This closes by itself. Keep it at least partly visible', noClue: 'No clues found',
  noReason: 'Not enough evidence yet', scoreNote: 'Scores add up from rules. They are not probabilities.', mark: 'Mark as AI', clear: 'Undo my choice', setTo: 'Change to…', pixiv: 'Check Pixiv', pixivBusy: 'Checking Pixiv…', pixivRow: 'Pixiv labels', pixivNone: 'No works', pixivOf: (a, h, n) => (a ? `AI ${a} of ${n}` : h ? `Not AI ${h} of ${n}` : `${n} unlabelled`), reanalyze: 'Analyze again', reanalyzing: 'Analyzing…', recomputed: 'Rules re-applied. ', modelWorking: 'The model is analyzing; this updates when it is done…', modelFailed: 'Model analysis failed: ', failed: 'Failed: ', loading: 'Loading…', close: 'Close', drag: 'Drag to move', trustArtist: 'Trust this artist', untrust: 'Stop trusting',
};
const ja: typeof zh = {
  classes: { ai: 'AI', suspected_ai: 'AIの疑い', mixed: '混合', human: '手描き', unknown: '不明', non_artist: '絵師以外', reposter: '転載' },
  disclosed: 'AI画像あり', disclosedWhy: 'Xがこの投稿をAI画像ありと表示しています', taggedWhy: '投稿者がAIのハッシュタグを付けています', disclosedBrief: 'Xの表示', taggedBrief: '投稿者のAIタグ', statedWhy: '投稿者が本文でAI生成と書いています', statedBrief: '投稿者がAIと明記', byUser: '自分で設定', folded: '折りたたみ中', peek: '表示', block: 'ブロック', blockHint: 'X自身のメニューからブロックします。確認が出たらXの画面で押してください', blockFailed: 'Xのブロック項目が見つかりません。右上の「…」から操作してください', trust: 'AIではない',
  created: '登録日', rate: '直近30日のメディア投稿', perDay: (n) => `1日 ${n} 件`, labels: 'AIラベル付きの投稿', of: (a, b) => `${a} / ${b}`,
  trusted: '信頼する絵師のフォロー', people: (n) => `${n} 人`, platforms: 'サービス', coverage: '情報の充実度', checked: '前回の判定', unknown: '不明', none: 'なし',
  tiers: { newcomer: 'X新規', established: '実力派', rising: '注目' }, scoreRow: 'スコア', side: { ai: 'AI', human: '手描き' }, lean: { ai: 'AI寄り', human: '手描き寄り' }, noScore: '情報が少なく、まだスコアがありません', judging: '判定中', prolific: '高頻度の投稿', thin: '情報不足', deep: '詳しく分析', deepHint: '相手の作品をもっと読み込み、モデルで分析し直します。右下に小さなウィンドウが開きます', deepSteps: { queue: '待機中', collect: '作品を取得', covered: '隠れています、ここを押す', wait: 'Xのエラー、再試行待ち', circle: 'フォロワーを確認', pixiv: 'Pixivを確認', model: 'モデル分析', done: '完了' }, deepLost: '分析が中断しました。もう一度押してください', deepStill: '作品を追加で読みましたが、まだ判断できません', waiting: 'モデル分析中', more: 'すべて表示', collect: 'もっと読み込む', collectHint: '右下の小さなウィンドウで相手のメディア欄を読み込みます。このページは動きません', collecting: (n) => `小さなウィンドウで読み込み中：${n} 件。完全に隠さないでください…`, collected: (n, end) => `${{ bottom: '最後まで読みました', limit: '十分に読みました', empty: 'Xから内容が返りませんでした。後でもう一度お試しください', covered: 'ウィンドウが隠れたままなので止めました', closed: 'ウィンドウが閉じられました', error: 'Xの読み込みが止まりました。10分後にもう一度お試しください' }[end]}。計 ${n} 件。`, collectBar: '投稿を読み込んでいます。終わると自動で閉じます。完全に隠さないでください', noClue: '手がかりなし',
  noReason: 'まだ判断材料が足りません', scoreNote: 'スコアはルールの合計で、確率ではありません。', mark: 'AIにする', clear: '設定を取り消す', setTo: '変更…', pixiv: 'Pixivを確認', pixivBusy: 'Pixivを確認中…', pixivRow: 'Pixivの表示', pixivNone: '投稿なし', pixivOf: (a, h, n) => (a ? `AI ${a} / ${n} 件` : h ? `AIでない ${h} / ${n} 件` : `${n} 件とも未設定`), reanalyze: '再分析', reanalyzing: '再分析しています…', recomputed: '最新のルールで再計算しました。', modelWorking: 'モデルが分析中です。終わると自動で更新します…', modelFailed: 'モデルの分析に失敗しました：', failed: '失敗しました：', loading: '読み込み中…', close: '閉じる', drag: 'ドラッグで移動', trustArtist: '信頼する絵師に追加', untrust: '信頼を外す',
};
/** 后台给的固定说明是中文的，英文和日文界面在这里换成对应的话；没收录的（多为接口报错）原样显示 */
const FROM_BACKEND: Record<string, [en: string, ja: string]> = {
  '没有开启 AI，只按规则重算': ['AI is off, so only the rules were applied', 'AI がオフのため、ルールだけで再判定しました'],
  '最近已经分析过，或没有新的资料': ['Analyzed recently, or nothing new to look at', '最近分析したばかりか、新しい情報がありません'],
  '正在自动核对…': ['Checking automatically…', '自動で確認中…'],
  '有链接，核对功能没开启': ['Has a link; the Pixiv check is off', 'リンクあり。Pixiv の確認はオフです'],
  '有链接，自动核对没开启': ['Has a link; automatic checking is off', 'リンクあり。自動確認はオフです'],
  '有链接，还没核对': ['Has a link; not checked yet', 'リンクあり。まだ確認していません'],
  'X 报错、停止加载了，只用已读到的作品分析。约 10 分钟后可以再试': ['X stopped loading, so only the posts already read were used. Try again in about 10 minutes', 'X が読み込みを止めたため、読めた分だけで分析しました。10 分ほどしてからもう一度お試しください'],
  '没有成功': ['It did not work', 'うまくいきませんでした'],
};
export type PageText = typeof zh & { say(s: string): string };
export const pageText = (l: Lang): PageText => ({ ...({ 'zh-CN': zh, en, ja })[l], say: (s) => (l === 'zh-CN' ? s : (FROM_BACKEND[s]?.[l === 'en' ? 0 : 1] ?? s)) });

/** 另一边的分数也到这么高，说明证据互相矛盾，要一起显示 */
const CONFLICT = 45;
/** 接在 @id 后面的结论：只带支持结论的那个分数；两边都高时 other 给出另一个 */
export function conclusionLabel(v: { classification: Classification; aiScore: number; humanScore: number; prolific?: boolean; coverage?: number }, t: PageText): { main: string; other: string | null } {
  const name = t.classes[v.classification];
  const n = { ai: v.aiScore, human: v.humanScore };
  const both = `${t.side.ai} ${n.ai} / ${t.side.human} ${n.human}`;
  // 高产只是提示：有手绘倾向时仍以手绘倾向为准
  if (v.classification === 'unknown' && v.prolific && n.ai >= n.human) return { main: `${name} · ${t.prolific}`, other: n.ai ? `${t.side.ai} ${n.ai}` : null };
  // 没有线索和没看够是两回事
  if (v.classification === 'unknown' && !n.ai && !n.human && v.coverage !== undefined && v.coverage < 0.4) return { main: `${name} · ${t.thin}`, other: null };
  if (v.classification === 'non_artist' || v.classification === 'reposter' || (!n.ai && !n.human)) return { main: name, other: null };
  if (v.classification === 'mixed') return { main: name, other: both };
  const unknown = v.classification === 'unknown';
  // 两边都只有几分，写出来只会添乱
  if (unknown && n.ai === n.human) return { main: name, other: n.ai >= 20 ? both : null };
  const side = v.classification === 'human' || (unknown && n.human > n.ai) ? 'human' : 'ai';
  const rest = side === 'ai' ? 'human' : 'ai';
  const main = unknown ? `${name} · ${t.lean[side]} ${n[side]}` : n[side] ? `${name} ${n[side]}` : name;
  return { main, other: n[rest] >= CONFLICT ? `${t.side[rest]} ${n[rest]}` : null };
}
