/** 读简介、昵称和推文文字：是在说自己用 AI，还是反对 AI，还是只是提到。 */

const AI = '(?<![A-Za-z])AI(?![A-Za-z])';
const re = (parts: string[], flags = 'iu') => new RegExp(parts.join('|'), flags);

const TOOL = [
  'stable ?diffusion', 'novel ?ai', '(?<![a-z])NAI(?![a-z])', 'mid ?journey', 'niji ?(?:journey|ジャーニー)', 'にじジャーニー',
  'comfy ?(?:ui|art)', '(?<![a-z])SDXL', 'pix ?ai(?![a-z])',
].join('|');
const ART = '(?:イラスト|いらすと|絵|画像|生成|美少女|グラビア|作品|アート|お絵|作画|作畫|創作(?!者)|创作(?!者)|術師|繪|绘|作图|作圖|画图|畫圖|出图|图片|圖片|插画|插畫|跑图|跑圖|그림|일러|이미지|생성)';

/** 说得明确的自述，技术类账号这样写也算 */
const SELF = re([
  `(?:generated|made|created?|drawn) (?:by|with|using|in) (?:${TOOL}|${AI})`,
  `(?:イラスト|画像|作品|絵|アート)[はも][^\\n]{0,8}${AI}(?:生成|加筆|製|で|です|アート|イラスト|を使)`,
  `${AI}生成(?:です|イラスト|画像を)`,
  `${AI}(?:イラスト|いらすと|絵|画像|作品|アート|图|圖|绘画|繪圖|绘图)(?:(?!より|が溢)[^\\n]){0,10}(?:投稿|垂れ流|作っ|作成|制作|(?<!手)描[いき]|置き?場|垢|アカウント|クリエイター|初心者|生成して|あげ|上げ|届け|中心に|メインに|創作活動)`,
  `${AI}(?:の)?(?:女の子|娘|キャラ|彼女|美女)(?:たち)?を[^\\n]{0,6}(?:作|生成|描|投稿)`,
  `(?:illustrations?|images?|works?|art|pictures?) (?:are|is|were) (?:all )?${AI}`, `${AI} (?:illustrations?|images?|art) (?:was|were|is|are) (?:generated|made|created)`,
  `(?:make|made|making|post|posting|draw|drawing) (?:\\w+ )?${AI} (?:art(?!ic)|slop|illust|images?|pictures?|girls?)`,
  `(?:用|使用|靠|创作|創作)\\s?${AI}\\s?(?:作画|作畫|画|畫|跑|生成|绘|繪|作图|作圖|出图|出圖)`, `(?:图|圖)(?:均|都是|全是|均为|皆為)\\s?${AI}`,
  `${AI}[でを][^\\n]{0,6}(?:イラスト|絵|画像)[^\\n]{0,6}(?:作|生成|描|制作|投稿)`,
  `${AI}\\s?(?:로|으로)\\s?(?:그린|그림|생성|만든)`,
]);

/** 写明工具或做法，也基本就是自述 */
const METHOD = re([
  `(?:${TOOL})(?! ?(?:users?(?![a-z])|is(?![a-z])|are(?![a-z])|people|bros|に|が|は|を(?!使|利用)))`, '(?<![a-z])AIGC ?[+×&]',
  `(?:イラスト|絵|画像|作品|图|圖|画|畫|illustrations?|images?|art|pictures?)[^\\n]{0,10}(?:は|都是|均为|皆為|by|with|using)[^\\n]{0,8}${AI}`,
  `(?:using|use|with|gen(?:erated)? by|made by|created by)\\s+${AI}(?! (?:is|are)(?![a-z]))`,
  `${AI}を(?:使った|使用した|活用した|用いた|使って|活用して)[^\\n]{0,10}(?:創作|画像|イラスト|絵を|作品|制作)`,
  `${AI}[で](?:制作|製作|作っ|描[いき]|生成|出力)`, `全ての?[^\\n]{0,6}${AI}(?:を|で|生成)`,
  `${AI}\\s?[+×&]\\s?(?:加筆|手描|手绘|手繪|PS(?![a-z])|photoshop|retouch|addition|マウス)`, `${AI}の力[をで]`,
]);

/** 只有「AI + 作品」这样的词组，要像标签一样独立出现才算自述，否则只算提到 */
const LABEL = re([
  `(?:AI|(?<![A-Za-z])Al)[- ]generated(?: (?:art(?!ic)\\w*|illust\\w*|images?|pictures?|content|works?|drawings?|girls?))?`,
  `${AI}\\)? ?(?:illustrator|artist|art creator|画师|畫師|絵師|イラストレーター)`,
  `${AI}\\)?[ -]?(?:art(?:works?)?(?![a-z])|illust[a-z]*|images?|pictures?|girls?|waifu|anime)`, `(?<![a-z])AI[-_ ]?assisted`,
  `${AI} (?!content|tech|tools?|news|software|startup|automation|video|music)[a-z]+ creator(?![a-z])`,
  `${AI}[- ]gen(?:erate)?(?![a-z])`, `${AI} (?:\\w+ ){1,2}art(?![a-z])`,
  `${AI}(?!以外|学習|学习|関連|の擬人化)(?:による|[^\\n、,/・|+×&ぁ-ん-]{0,6})${ART}`,
]);
/** 各分支不能重叠（works 只能拆成 work+s 一种），否则别人写一段特定文字就能让后台卡死 */
const LABEL_TAIL = /^(?:s|图|圖|画|畫|스트|師|家|作家|創作|创作|集|中心|メイン|用|垢|好き|作品|作り|制作|製作|投稿|始め|練習|[をも]|[とや]手(?:描き?|绘|繪|書き)(?!は)(?:の?(?:両方|併用|混合))?|で(?:遊|す)|だけ|と動画|や動画| ?(?:gallery|creator|artist|illustrator|work|account|archive|beginner|enthusiast|lover|only|post|and|by|with|who|inspired|おじさん|올|그)){0,12}(?:$|[\s\p{P}\p{S}]*$|\s*[\p{P}\p{S}]|\s+(?=[^\sA-Za-z])|を[^\s]{0,8}(?:て|ま))/iu;
const NEG_HEAD = /(?<![a-z])(?:not?|never|nope|without|stolen|stop|than|versus|vs|about|against|sued?|fed|scraped|fighting|after|before)(?![a-z])|n't|>|没|沒|看不起|反感|厌恶|厭惡|吐槽|元$|元(?=AI)|妻が|夫が|友達が|勿|抄袭|抄襲|看到/iu;
const claimIn = (c: string): string => {
  const how = METHOD.exec(c);
  if (how && !NEG_HEAD.test(c.slice(0, how.index))) return how[0];
  const m = LABEL.exec(c);
  return m && !NEG_HEAD.test(c.slice(0, m.index)) && LABEL_TAIL.test(c.slice(m.index + m[0].length)) ? m[0] : '';
};

/** 说自己创作过程里会用 AI：不是纯 AI 出图，也不是纯手绘 */
const MAKE_ZH = '(?:创作|創作|绘制|繪製|绘画|繪畫|作画|作畫|画图|畫圖|绘图|繪圖|制作|製作|作品|画画|畫畫)';
const ASSIST = re([
  `${MAKE_ZH}[^\\n，。,]{0,10}(?:使用|用到|用上|借助|結合|结合|利用|运用|運用|用)\\s?(?:了|到|一些|部分|少量)?\\s?(?:生成式)?${AI}`,
  `(?:使用|借助|利用|结合|結合|用)\\s?(?:生成式)?${AI}\\s?(?:来|來|进行|進行)?\\s?(?:辅助|輔助|协助|協助)`, `${AI}\\s?(?:辅助|輔助)\\s?${MAKE_ZH}`,
  `(?:制作|創作|作画|作業|イラスト|絵)[^\\n。、]{0,8}(?:過程|工程|補助|一部|途中)[^\\n。]{0,8}${AI}[^\\n。]{0,4}(?:使|利用|用い|活用)`, `${AI}(?:補助|アシスト)`,
  // AI-assisted digital illustration
  `${AI}[-_ ]?(?:assisted|aided|enhanced|supported)\\s+(?:\\w+\\s+){0,2}(?:art(?:works?|ist)?|illustrat\\w*|drawings?|paintings?|creations?|creator|images?|pictures?|works?|anime|manga)(?![a-z])`,
  `(?:use|using|used|utili[sz]e|utili[sz]ing)\\s+(?:some |a bit of )?(?:gen(?:erative)? )?${AI}\\s+(?:in|during|as part of|to assist|to help|for parts?)[^\\n.]{0,24}(?:process|workflow|creat|art|draw|illustrat|paint)`,
  `(?:작업|창작|그림)[^\\n]{0,8}${AI}[^\\n]{0,6}(?:사용|활용|보조)`,
]);
const ASSIST_NOT = /不|没|沒|从未|從未|未曾|绝|絕|拒|never|not(?![a-z])|n't|without|no(?![a-z])|ません|ない|なし|않|안 /iu;

const TOOLS = new RegExp(TOOL, 'giu');
const DENY = new RegExp(`${AI}[^\\n?]{0,14}\\?\\s*(?:no|nope|never|いいえ|違います)(?![a-z])`, 'giu');

const WEAK = new RegExp('(?<![A-Za-z])(?:AI|ai)(?![A-Za-z])|AIGC|[Gg]en ?AI|[Gg]enerative|SD ?forge', 'u');

/** 「AI が苦手な方はブロックを」是 AI 作者的客套话，不能当成反对 AI */
const COURTESY = new RegExp([
  `${AI}[- ]?(?:art )?haters(?![a-z])[^\\n。.]{0,20}`, `(?:アンチ|反)${AI}[^\\n。]{0,3}(?:の方|な方|の人)(?!です|だ)[^\\n。]{0,24}`,
  `(?:${AI}[^\\n。、,]{0,14})?(?:苦手|嫌い|否定|ダメ|无法接受|不喜欢|不喜歡|싫)[^\\n。]{0,3}(?:な|の|は|である)?(?:方|人|かた|ひと|派|请|請|분)(?!です|だ)[^\\n。]{0,24}`,
  `(?:if you|those who|people who)[^\\n。]{0,14}(?:do(?:n.?t| not) (?:like|enjoy)|dislike|hate|are not into)[^\\n。]{0,8}${AI}(?: ?-?(?:art|generated|images?|illustrations?))*[^\\n。]{0,30}`,
  `(?:block|mute)[^\\n。]{0,12} if you[^\\n。]{0,14}(?:like|hate|dislike)[^\\n。]{0,8}${AI}(?: ?-?(?:art|generated|images?|illustrations?))*`,
  `(?:不喜欢|不喜歡|讨厌|討厭|介意)\\s?${AI}[^\\n。]{0,6}(?:请|請|勿|可)[^\\n。]{0,10}`,
].join('|'), 'giu');

/** 头像、头图用了 AI 不等于作品用 AI */
const AVATAR = /(?:アイコン|ヘッダー|プロフ画像?|icon|header|pfp|avatar|头像|頭像|프사)[^\n。、,]{0,10}(?:は|by|is|:|made|:|是|も|&|・|와|は)[^\n。]{0,14}(?:AI|NovelAI|midjourney|stable ?diffusion)[^\n。]{0,6}/giu;

/** 只是喜欢或关注别人的 AI 图 */
const ADMIRE = new RegExp(`(?<![a-z])(?:love|like|enjoy|follow|support|collect)(?:ing|s)?(?![a-z])[^\\n.]{0,12}${AI}[- ]?(?:generated )?(?:art|illust|image|pic)[a-z]*`, 'giu');

const OWNER = '(?:無断|无断|無斷|転載|转载|轉載|自作発言|商用|repost)';
const LEARN = '(?:学習|学习|學習|训练|訓練|training|learning|학습)';
const TRAIN = re([
  `${AI}\\s?(?:等?(?:への|の|による|に)?\\s?)?(?:学習|学习|學習|训练|訓練|training|learning|학습|train)`, `(?:train|feed|use)[^\\n]{0,30}${AI}[^\\n]{0,10}(?:prohibited|not allowed|forbidden)`,
  `${AI}に[^\\n]{0,10}学習`, `(?:do\\s?n.?t|(?:do|may|must|can)(?: ?not)|never|no permission)[^\\n]{0,40}${AI}`, `${AI}[^\\n]{0,4}無断(?:学習|使用|利用)`,
  `(?:禁止|無断|无断|無斷|勿|不得)[^\\n]{0,14}${AI}`,
]);
const OPPOSE = re([
  `${AI}[^\\n]{0,10}(?:苦手|無理(?!の)|地雷|ミュート|否定派|避雷|拉黑|绕道|繞道|(?<![a-z])(?:muted|gross|hater)(?![a-z]))`, `アンチ${AI}`,
  '禁 ?AI(?! ?(?:学|訓|训))', 'no[t]? gen(?:erative)? ?ai', '(?<![a-z])no[t]?\\s?[- ]?(?:an? )?AI(?![a-z]| ?(?:training|learning))', 'non[- ]?AI(?![a-z])', `(?:without|zero|against|hate|fuck|stop|ban|anti|0%)[- ]?(?:any |the use of |using |generative |gen )?${AI}`,
  `${AI}[- ]?(?:free|なし|無し|ナシ|不使用|未使用|勿扰|勿擾|勿入|滚|아님|아닙니다|금지|사절|불가|使用なし|使用無し|사용 ?안|無断使用)`, `${AI}[^\\n]{0,10}(?:无关|無關|無関係|無縁|아닙|아니)`,
  `(?:不要|请勿|請勿|禁止|拒绝|拒絕|拒收|反对|反對|抵制|讨厌|討厭|像|不使用|不用|不接|不收|不画|不畫|不是|没有用|沒有用|无|無|非|零|反)\\s?(?:任何|生成式?|使用|用)?\\s?${AI}(?!\\s?${LEARN})`,
  `[×✖✕❌🚫⛔🙅][^\\p{L}\\p{N}\\n]{0,3}(?:生成|gen(?:erative)? ?)?${AI}`,
  `${AI}[^\\n]{0,8}(?:[✖✕❌🚫⛔🙅]|×(?!\\s?[A-Za-zぁ-ん]))(?!\\s?${OWNER})`,
  `${AI}(?:(?!${OWNER}|${LEARN})[^\\n]){0,16}(?:禁止|(?<![a-z])ng(?![a-z])|🆖|嫌|反対|お断り|拒否|不可|ブロック(?:し|対象)|ブロ解|フォローしない|来ないで|撲滅|prohibit|not allowed|forbidden|(?<![a-z])dni(?![a-z])|theft|steal|(?:will be|get|are|=|instant|auto)\\s?block)`, `${AI}[^\\n]{0,40}(?:instant|auto|[→=]) ?-?block`,
  // 列举式：「AI絵、NFT、無断転載はNG」
  `${AI}[^\\n\\s]{0,8}\\s?[・、,/&や][^\\n]{0,24}(?:禁止|(?<![a-z])ng(?![a-z])|🆖|お断り|不可|❌|🚫|(?<![a-z])dni(?![a-z]))`,
  `${AI}[^\\n]{0,14}(?:ではな|ではあり|じゃな|じゃあり|でな[いく]|使って(?:い?ま?せん|い?な|おりません)|使いません|使わな|使用して(?:い?ません|い?な|おりません)|使用しな|用いて(?:い?ません|いな|おりません)|쓰지 ?않|사용하지 ?않|안 ?씀|안 ?써|싫)`,
  `(?:is|are|was|were|am|.m)(?: not|n.?t)[^\\n]{0,14}${AI}`, `${AI}[^\\n]{0,12}(?:is|are)(?: not|n.?t)(?![a-z])`,
  `${AI}[^\\n\\s]{0,30}受け(?:て|付け)[^\\n\\s]{0,6}(?:ません|ない)`,
  `${AI}[^\\n]{0,8}(?:勿扰|勿擾|勿入|滚|退散|别来|別來)`, `${AI}(?:(?!しか)[^\\n\\s]){0,16}[ぁ-ん](?:ません|ない(?!と))`,
  `${AI}[^\\n]{0,16}(?:通報|負け|見分け|見抜|間違|疑われ|疑惑|言われ|扱い|차단|금지|구분|사절|去れ|消え|やめて|止めて|禁じ|っぽい|반대|오해|의심)`, `(?:loathe|despise|down with|fight(?:ing)?|report|detest|tired of|sick of|keep|call(?:ing)? out)[^\\n]{0,12}${AI}`, `${AI}[^\\n]{0,20}(?:unfollow|reported|(?:will be|is|are) (?:removed|banned|deleted)|stay away|never replace|not welcome|go away|please leave|sucks?|trash|garbage)`,
  `${AI}[^\\n]{0,20}(?:do not|don.?t|please dont) (?:follow|interact|touch)`,
  `(?:block|dni|unfollow|boycott|refuse|reject)[^\\n]{0,20}${AI}`, `if you (?:use|support|make|post)[^\\n]{0,8}${AI}`,
  `(?<![a-z])no (?:use of |to |re-?posts?|edits?|nfts?|trac\\w+|steal\\w*|theft)(?:[^\\n]{0,20}[/,&]\\s?(?:or )?)?${AI}`,
]);

const HAND = /加筆|手描き?|手绘|手繪|手直し|hand[- ]?draw|manual edit|お絵描きもし|손그림|덧그림/iu;
const NO_HAND = /(?:加筆|手描き)(?:なし|無し|は?(?:でき|出来|し)(?:ない|ません)|では)|not hand[- ]?draw/iu;
const SOMETIMES = new RegExp(`(?:時折|時々|たまに|ときどき|偶尔|偶爾|有时|有時|sometimes|occasional(?:ly)?|가끔)[^\\n。/]{0,16}${AI}`, 'iu');
const TECH = /エンジニア|プログラマ|プログラミング|開発|研究|博士|機械学習|データサイエン|コンサル|ニュース|情報発信|解説|株式|投資|経営|代表取締役|engineer|developer|(?<![a-z])dev(?![a-z])|game ?dev|research|startup|founder|(?<![a-z])CEO|(?<![a-z])LLMs?(?![a-z])|machine learning|(?<![a-z])ML(?![a-z])|news|marketer|consult|v ?tuber|vライバー|ブイチューバー|产品经理|程序员|工程师|开发|开发者|研究员|创业|科技|资讯|教程|개발자|엔지니어|버튜버/iu;
const FAN = new RegExp(`${AI}[^\\n]{0,8}(?:が?好き(?!な方|と繋)|見る|を?見て|リポスト|紹介|まとめ|情報|鑑賞|收藏|推荐)|(?:love|like|enjoy|collect(?:ing)?|follow(?:ing)?) (?:seeing |looking at )?${AI}`, 'iu');
/** 简介里有画画、接稿、同人创作的字眼 */
export const looksArtish = (s: string) => ARTISH.test(normalize(s)) || /(?<![a-z])(?:my art(?:works?)?|i draw|draw(?:ing|s)?|art(?![a-z])|oc(?![a-z])|fa(?![a-z]))|お絵|おえかき|かく|漫画|絵|画画|绘画|繪|创作|創作|🎨/i.test(s);
/** 只是爱看、关注别人的 AI 图 */
export const isFanBio = (s: string) => FAN.test(normalize(s));
/** 昵称里有没有说到 AI。反对 AI 的、名字本来就叫 Ai / Niji / Lora 的不算 */
export const nameMentionsAi = (name: string, words: RegExp) =>
  readAiTalk('', name)?.kind !== 'anti' && words.test(normalize(name).replace(/(?<![A-Za-z])(?:Ai|Nai|nai|Niji|Lora)(?![A-Za-z])(?! ?(?:art|illust|journey|diffusion))/g, ' '));
/** 科技、资讯类账号常谈 AI，挂着约稿链接也不当画师 */
export const isTechBio = (s: string) => TECH.test(normalize(s));
const ARTISH = /约稿|約稿|接稿|稿件|商稿|コミッション|ご依頼|お仕事募集|commission|comms(?![a-z])|커미션|ko-?fi|skeb|vgen|イラスト|絵|描|pixiv|patreon|fanbox|fantia|二次創作|二创|アニメ|美少女|キャラ|女の子|kawaii|waifu|anime|fan ?art|illust|artist|画师|畫師|插画|同人|原神|アークナイツ|ブルアカ|ウマ娘|그림|일러/iu;

export type AiTalk =
  | { kind: 'explicit' | 'mixed' | 'weak' | 'topic' | 'anti'; hit: string }
  | null;

/** 爱心、星星这类装饰符号常当句号用；🚫❌ 等表示禁止的不能断开 */
const CLAUSE = /[\n。!?|┊♡♥❤💕💖💗💓💞🩷🩵💛💚💙💜🧡🤍✨🌟⭐☆★🌸🎀♪🎶]|\.\s|\s{2,}/u;
const clip = (s: string) => s.trim().slice(0, 40);
export const normalize = (s: string) => s.normalize('NFKC').replace(/https?:\/\/[\x21-\x7e]+/gi, ' ')
  // 花体字「𝑨𝑰  𝑨𝑹𝑻」转回普通字母后，词间常有两三个空格
  .replace(/(?<=[A-Za-z])[ \u00a0]{2,}(?=[A-Za-z])/g, ' ');

/** 人名、角色名里的 Ai：Ai Hoshino、Ai-chan、Kizuna AI */
const PERSON = /(?<![A-Za-z])Ai(?= (?!Art|Illust|Gen|Imag|Pic|Girl|Anim|Waifu|Creat|Model)[A-Z][a-z])|(?<![A-Za-z])(?:Ai|AI)(?![A-Za-z])(?=[- ]?(?:chan|san|sama|ちゃん|さん|様))|(?:[Kk]izuna|キズナ) ?A[Ii](?![A-Za-z])/gu;

/** 姓在前的人名：Hoshino Ai art。只认能按罗马音拼出来、又不是常用词的 */
const NAMED = /(?<![A-Za-z])([A-Z][a-z]{3,}) Ai(?![A-Za-z])/g;
const ROMAJI = /^(?:(?:sh|ch|ts|[kgnhbpmr]y|[kgsztdnhbpmyrwjf])?[aiueo]|n)+$/i;
const COMMON_WORD = /^(?:anime|made|some|hentai|more|nude|here|image|game|home|fake|make|waifu|kawaii|share|same|mine|hate|date|note|neko|open|person|human|japanese)$/i;
/** 小写的 nai、名字 Nai 不是 NovelAI；后面跟着版本号的才是 */
const NAI_WORD = /(?<![A-Za-z])[Nn]ai(?![A-Za-z])(?! ?(?:diffusion|v?\d))/g;

/** 粗筛，绝大多数文字到这里就结束 */
const MAYBE = /ai|al[- ]generated|diffusion|journey|ジャーニー|comfy|sdxl|sd ?forge/i;

export function readAiTalk(raw: string, nameRaw = ''): AiTalk {
  const name = normalize(nameRaw);
  const bio = normalize(raw).replace(/@\w+/g, ' ');
  // 日文名 Ai（藍、愛）很常见，昵称里首字母大写的 Ai 不当作 AI
  const full = (name.replace(/(?<![A-Za-z])Ai(?![A-Za-z])/g, ' ') + '\n' + bio)
    .replace(NAI_WORD, ' ').replace(NAMED, (m, w: string) => (ROMAJI.test(w) && !COMMON_WORD.test(w) ? w : m));
  if (!MAYBE.test(full)) return null;

  let courtesy = '';
  const text = full.replace(PERSON, ' ').replace(DENY, 'no AI').replace(AVATAR, ' ').replace(COURTESY, (m) => { if (/AI/i.test(m)) courtesy ||= m; return '\n'; }).replace(ADMIRE, ' AI ');
  // 「AIを利用していますので苦手な方は…」本身就是自述
  let self = /AI[^\n。]{0,8}(?:利用|使用|使って)/iu.exec(courtesy)?.[0] ?? '', explicit = '', assist = '', oppose = '', train = '';
  for (const c of text.split(CLAUSE)) {
    if (!c || !MAYBE.test(c)) continue;
    // 「AI女の子を作っています／※AI生成／無断転載NG」：后面几项的 NG 与 AI 无关，先看有没有哪一项单独就是完整的自述
    if (c.includes('/')) {
      const own = c.split('/').find((x) => MAYBE.test(x) && /て(?:い?ます|る|おり)|です|作成|※/.test(x) && (SELF.test(x) || /※\s?(?:全て)?AI生成\s*$/.test(x)) && !OPPOSE.test(x.replace(TOOLS, 'AI')) && !TRAIN.test(x));
      if (own) { self ||= own; continue; }
    }
    const plain = c.replace(TOOLS, 'AI'); // 「NovelAI 禁止」与「AI 禁止」同样处理
    const no = OPPOSE.exec(plain);
    if (no) { oppose ||= no[0]; continue; }
    const tr = TRAIN.exec(plain);
    if (tr) { train ||= tr[0]; continue; }
    const a = ASSIST.exec(plain);
    if (a && !ASSIST_NOT.test(c)) { assist ||= a[0]; continue; }
    const s = SELF.exec(c);
    if (s) self ||= s[0];
    else explicit ||= claimIn(c);
  }
  // 只有含糊的命中，又另有反对 AI 的话时，按反对处理
  if (!self && oppose) return { kind: 'anti', hit: clip(oppose) };
  const tech = TECH.test(text);
  if (assist && !self && (!tech || ARTISH.test(text))) return { kind: 'mixed', hit: clip(assist) };
  if (self || (explicit && !tech && !FAN.test(text))) {
    const hit = clip(self || explicit);
    const some = SOMETIMES.exec(text);
    if (some) return { kind: 'mixed', hit: clip(some[0]) };
    const hand = NO_HAND.test(text) ? null : HAND.exec(text);
    return hand ? { kind: 'mixed', hit: `${hit} … ${hand[0]}` } : { kind: 'explicit', hit };
  }
  if (train && !explicit) return { kind: 'anti', hit: clip(train) };
  // 昵称里的 AI 可能只是名字，含糊提及只看简介
  const weak = explicit || courtesy || WEAK.exec(text.slice(text.indexOf('\n')))?.[0];
  if (!weak) return null;
  return { kind: tech || !ARTISH.test(text) ? 'topic' : 'weak', hit: clip(weak) };
}

const TAG = /^(?:ai_?art.*|ai_?イラスト.*|ai絵.*|ai生成.*|ai画像.*|ai_?girl.*|ai_?illust.*|ai美少女.*|aiグラビア.*|ai_?generated.*|ai_?waifu.*|ai_?anime.*|ai绘.*|ai繪.*|ai작화|ai그림.*|ai일러.*|stable_?diffusion.*|novel_?ai.*|niji_?journey.*|mid_?journey.*|comfy_?ui.*|pixai.*)$/i;
const ANTI_TAG = /反対|反对|反對|禁止|不使用|学習|学习|嫌|撲滅|被害|不要|いらない|規制|問題|금지|반대|is_?n[o']?t|not_?(?:art|real)|(?:theft|steal|ban|free|[_-]not?)$/i;
/** 结尾的 NG 要自成一词：#AIイラストNG、#aiart_ng 算，#AIArtDrawing 不算 */
const NG_TAIL = /(?:[^A-Za-z](?:ng|NG)|[a-z]NG)$/;
export const isAiTag = (tag: string) => {
  const t = tag.normalize('NFKC').replace(/^#/, '');
  return TAG.test(t) && !ANTI_TAG.test(t) && !NG_TAIL.test(t) && !/^ai_?art_?ng$/i.test(t);
};

/** 正文里指着这张图说的话：单独成词的标注（AIイラスト／AIart），或“用 AI 生成的”这类动作。谈论 AI、工具公告不算 */
const POST_CLAIM = new RegExp([
  String.raw`(?<![\p{L}\p{N}])AI ?(?:イラスト|絵|art|illust(?:ration)?s?)(?![\p{L}\p{N}])`,
  String.raw`(?:AI|${TOOL})(?:で|にて|を使って|を使用して|による)?(?:生成|作成|出力)(?:しました|した|してます|しています|です|イラスト|画像|(?![\p{L}\p{N}]))`,
  String.raw`(?:用|由|使用) ?(?:AI|${TOOL}) ?(?:生成|绘制|繪製|画|畫|制作|製作|做)`,
  String.raw`AI ?(?:生成|绘制|繪製|出图|出圖)(?:的|图|圖|(?![\p{L}\p{N}]))`,
  String.raw`(?:made|generated|created|drawn|rendered) (?:with|by|using|in|on) (?:AI|${TOOL})(?![\p{L}\p{N}])`,
  String.raw`(?<![\p{L}\p{N}])AI[- ]generated(?![\p{L}\p{N}])`,
].join('|'), 'iu');
const SPLIT_TAG = /[#＃]\s+([^\s#＃]+)/gu;

/**
 * 这一条带图推文自己说没说是 AI 做的。页面的单帖处理和作者评分共用。
 * x：X 的标记；tag：作者打了 AI 话题；text：正文写明。同一条里既有 AI 话题又在否认或反对时不算。
 */
export function postAiSource(t: { isRetweet: boolean; aiDisclosed: boolean | null; hashtags: string[]; text: string; media: unknown[] }): 'x' | 'tag' | 'text' | null {
  if (t.isRetweet) return null;
  if (t.aiDisclosed) return 'x';
  if (!t.media.length) return null;
  const raw = t.text.slice(0, 2000);
  // 「# AIイラスト」中间多了空格，X 不认作话题，作者的意思是一样的
  const tags = [...t.hashtags, ...[...raw.matchAll(SPLIT_TAG)].map((m) => m[1]!)];
  const body = normalize(raw).replace(/[#＃]\s*[^\s#＃]+/gu, ' ');
  const say = readAiTalk(body);
  const denies = say?.kind === 'anti' || tags.some(isAntiAiTag) || tags.some((x) => !isAiTag(x) && TAG.test(x.normalize('NFKC')));
  if (denies) return null;
  if (tags.some(isAiTag)) return 'tag';
  return say?.kind === 'explicit' && POST_CLAIM.test(body) ? 'text' : null;
}
export const isAntiAiTag = (tag: string) => {
  const t = tag.normalize('NFKC').replace(/^#/, '');
  return /^(?:no_?(?:to_?)?(?:gen)?ai(?:art)?|not_?ai|anti_?ai|human_?art(?:ist)?|created_?without_?ai|ai学習禁止|ai(?:イラスト|絵|art)?(?:反対|禁止|不使用)|生成ai反対)$/i.test(t);
};

const RAFU = '(?:(?<![ァ-ヴー])|(?<=イラスト|カラー|キャラ|線画))ラフ(?:スケッチ|イラスト|(?![ァ-ヴー]|な))';
export const PROCESS = new RegExp([
  RAFU, '線画', '下書き', '下描き', '進捗(?!どう)', 'メイキング', 'タイムラプス', '没絵', '制作過程', '作業過程', '清書',
  '(?<![a-z])WIP(?![a-z])', 'work in progress', 'time ?lapse', 'speed ?paint', 'line ?art(?![a-z])', '(?<![a-z])sketch(?:es|ing)?(?![a-z])',
  '草稿', '线稿', '線稿', '草图', '草圖', '过程图', '過程圖', '绘画过程', '繪畫過程', '스케치', '러프(?!한)', '선화', '밑그림', '타임랩스', '작업 ?중', '작업 ?과정',
].join('|'), 'iu');

export const CAREER = /同人誌|単行本|挿絵|挿画|装画|キャラクターデザイン|キャラデザ|連載|漫画家|连载|单行本|character design(?:er)?|published|연재|단행본/iu;
export const AI_HANDLE = /(?:^|_|\d)ai_?(?:art|illust|girl|waifu)|(?:ai_?art|ai_?illust)(?:_|\d|$)/i;
/** 自称画画的人。AI 作者也会这么自称，要和别的证据一起看 */
export const ILLUSTRATOR = /イラストレーター|絵師|絵描き|漫画家|illustrator|插画师|插畫師|画师|畫師|画手|일러스트레이터|그림쟁이/i;
