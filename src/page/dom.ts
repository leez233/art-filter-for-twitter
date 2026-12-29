import { HANDLE } from '@/core/parse';

/**
 * X 页面结构的唯一适配处，X 改版时只改这里。2026-12 同时存在两套前端：
 * 旧版 article[data-testid=tweet]；新版 [role=article][data-href="/用户/status/ID"]。
 * 新版详情页的主推文又不一样：一个没有 role 也没有 data-href 的 article，只能靠地址栏认出是哪条。
 */
const OLD = 'article[data-testid="tweet"]';
const NEW = '[role="article"][data-href*="/status/"]';
const FOCAL = 'article:not([role]):not([data-testid])';
export const POST = `${OLD},${NEW},${FOCAL}`;
const QUOTE = '[data-slot="emb"],[data-slot="embedded-tweet-frame"],div[role="link"]';
const STATUS = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/;

export interface PostRef { handle: string; id: string }
const pathOf = (href: string) => { try { return new URL(href, location.origin).pathname; } catch { return ''; } };
const parse = (href: string | null): PostRef | null => {
  const m = STATUS.exec(pathOf(href ?? ''));
  return m ? { handle: m[1]!, id: m[2]! } : null;
};

/** 嵌套的（引用框里的）不算独立推文 */
export const isPost = (el: Element) => el.matches(POST) && !el.parentElement?.closest(POST);
export function postsIn(root: Element): HTMLElement[] {
  const inside = [...root.querySelectorAll<HTMLElement>(POST)].filter(isPost);
  const outer = root.closest<HTMLElement>(POST);
  return outer ? [outer, ...inside] : inside;
}
export function refOf(post: Element): PostRef | null {
  const own = parse(post.getAttribute('data-href'));
  if (own) return own;
  for (const time of post.querySelectorAll('a[href*="/status/"] time')) {
    const a = time.closest('a')!;
    if (!insideQuote(a, post)) { const r = parse(a.getAttribute('href')); if (r) return r; }
  }
  return post.matches(FOCAL) ? focalRef(post) : null;
}
function focalRef(post: Element): PostRef | null {
  const id = focalId();
  if (!id || !post.querySelector(`a[href*="/status/${id}"]`)) return null;
  const handle = STATUS.exec(location.pathname)?.[1] ?? profileLinks(post)[0]?.getAttribute('href')?.slice(1);
  return handle ? { handle, id } : null;
}
const profileLinks = (post: Element) => [...post.querySelectorAll('a[href]')].filter((a) => HANDLE.test(a.getAttribute('href')!.slice(1)) && a.getAttribute('href')!.startsWith('/'));
const insideQuote = (el: Element, post: Element) => {
  const q = el.closest(QUOTE);
  return !!q && q !== post && post.contains(q);
};
export function quotesIn(post: Element): { el: HTMLElement; handle: string; id: string | null }[] {
  return [...post.querySelectorAll<HTMLElement>(QUOTE)].flatMap((el) => {
    const ref = parse(el.getAttribute('data-href')) ?? parse(el.querySelector('[data-href*="/status/"]')?.getAttribute('data-href') ?? null);
    const at = ref?.handle ?? [...el.querySelectorAll('[data-testid="User-Name"] span')].map((x) => x.textContent?.trim() ?? '').find((t) => t.startsWith('@'))?.slice(1);
    return at && HANDLE.test(at) ? [{ el, handle: at, id: ref?.id ?? null }] : [];
  });
}
/** 昵称那一行，标记放在末尾 */
export const nameRow = (post: Element) => post.querySelector<HTMLElement>('[data-testid="User-Name"]') ?? post.querySelector<HTMLElement>('[id$="-author"]')
  ?? profileLinks(post).find((a) => a.textContent?.trim() && !a.textContent.trim().startsWith('@'))?.parentElement ?? null;
/** 紧跟在 @id 后面、日期前面放标签；找不到 @id 就放昵称行末尾 */
export function placeAfterId(post: Element, el: Element) {
  // 只认作者自己的 @id。正文里也会 @别人，贴到那儿就成了说别人用 AI
  const who = `/${refOf(post)?.handle ?? ''}`.toLowerCase();
  const link = profileLinks(post).find((a) => a.textContent?.trim().startsWith('@') && a.getAttribute('href')!.toLowerCase() === who && !insideQuote(a, post));
  if (!link) { nameRow(post)?.append(el); return; }
  // 旧版界面给 @id 单独套了竖排的容器，直接放在链接后面会掉到下一行。往外找到横排的那一层再放
  let n: Element = link;
  for (let i = 0; i < 5; i++) {
    const p = n.parentElement;
    if (!p || p === post) break;
    const c = getComputedStyle(p);
    if (c.display.includes('flex') ? c.flexDirection.startsWith('row') : c.display.startsWith('inline')) break;
    if ([...p.children].some((x) => x !== n && !x.hasAttribute('data-xaf-ui'))) break;
    n = p;
  }
  n.after(el);
}
/** 头部整块：从里往上，找到第一个和正文同宽、后面还有内容的元素。说明放在它后面，也就是正文和图片之前 */
export function headerOf(inner: Element, root: Element): Element | null {
  const min = root.getBoundingClientRect().width * 0.8;
  for (let n: Element | null = inner; n && n !== root; n = n.parentElement) {
    let next = n.nextElementSibling;
    while (next?.hasAttribute('data-xaf-ui')) next = next.nextElementSibling;
    if (next && n.getBoundingClientRect().width >= min) return n;
  }
  return null;
}

const PROFILE_TABS = /^\/[A-Za-z0-9_]{1,15}\/?(?:with_replies|media|reposts|articles|highlights|likes)?\/?$/;
/** 正在看谁的主页（不含关注列表、推文详情） */
export const profilePage = () => (PROFILE_TABS.test(location.pathname) ? profileHandle() : null);
/** 主页头部 @id 所在的那一行 */
export function profileIdRow(handle: string): Element | null {
  const want = `@${handle}`;
  const old = document.querySelector('[data-testid="UserName"]');
  for (const el of (old ?? document).querySelectorAll(old ? 'span' : 'main [dir="ltr"]')) {
    if (el.childElementCount || el.textContent?.trim().toLowerCase() !== want || el.closest(POST)) continue;
    return el.parentElement;
  }
  return null;
}
/** 隐藏时作用的元素：虚拟列表的单元格，没有就用推文自身的 li */
export function holderOf(post: HTMLElement): HTMLElement {
  const cell = post.closest<HTMLElement>('[data-testid="cellInnerDiv"]');
  if (cell) return cell;
  const p = post.parentElement;
  // 折叠条也插在 li 里，数子元素时不算它
  return p?.tagName === 'LI' && [...p.children].every((c) => c === post || c.hasAttribute('data-xaf-ui')) ? p : post;
}
export const hasPhotoDom = (post: Element) => !!post.querySelector('[data-testid="tweetPhoto"],img[src*="pbs.twimg.com/media/"]');
/** 顶部的"某某已转帖"。置顶、广告也用同一个位置，要结合数据判断 */
export const hasSocialContext = (post: Element) => !!post.querySelector('[data-testid="socialContext"],[id$="-social"]');

export const focalId = () => STATUS.exec(location.pathname)?.[2] ?? null;
const NOT_USERS = new Set(['home', 'explore', 'search', 'notifications', 'messages', 'i', 'settings', 'compose', 'jobs', 'communities', 'bookmarks', 'login']);
export function profileHandle(): string | null {
  const h = /^\/([A-Za-z0-9_]{1,15})(?:\/|$)/.exec(location.pathname)?.[1]?.toLowerCase();
  return h && !NOT_USERS.has(h) ? h : null;
}
/** 当前登录账号，只看导航栏里公开的主页链接，不碰 Cookie */
export function viewerHandle(): string | null {
  const a = document.querySelector('[data-testid="AppTabBar_Profile_Link"],nav a[href^="/"][aria-label="Profile"],nav a[href^="/"][aria-label="プロフィール"],nav a[href^="/"][aria-label="个人资料"]');
  // 其他界面语言：账号菜单按钮里的头像替代文字是 "@用户名"
  const h = a?.getAttribute('href')?.slice(1) ?? document.querySelector('button img[alt^="@"]')?.getAttribute('alt')?.slice(1);
  return h && HANDLE.test(h) ? h.toLowerCase() : null;
}
export function isDark(): boolean {
  const m = /\d+(?:\.\d+)?/g;
  for (const el of [document.body, document.documentElement]) {
    const c = getComputedStyle(el).backgroundColor.match(m)?.map(Number);
    if (c && c.length >= 3 && (c[3] ?? 1) > 0) return c[0]! + c[1]! + c[2]! < 384;
  }
  return matchMedia('(prefers-color-scheme: dark)').matches;
}

const BLOCK = /block|屏蔽|封锁|封鎖|ブロック|차단/i, UNBLOCK = /unblock|取消|解除|해제/i;
/**
 * 点开这条推文自己的"…"菜单，再点其中的"屏蔽 @用户名"。用的是 X 自己的功能，不碰登录凭据；X 若要确认，由用户在它的对话框里点。
 * 2026-12-29 实测：新版菜单按钮是 [aria-haspopup=menu]，用 click() 就能打开，选项是 [role=menuitem]。
 */
export async function blockByMenu(post: Element, handle: string): Promise<boolean> {
  const more = post.querySelector<HTMLElement>('[data-testid="caret"]') ?? [...post.querySelectorAll<HTMLElement>('[aria-haspopup="menu"]')].find((x) => !insideQuote(x, post));
  if (!more) return false;
  more.click();
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 100));
    // 必须写着这个人的用户名，免得点到别人或别的选项
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const hit = items.find((x) => { const t = x.textContent ?? ''; return BLOCK.test(t) && !UNBLOCK.test(t) && new RegExp(`@${handle}(?![A-Za-z0-9_])`, 'i').test(t); });
    if (hit) { hit.click(); return true; }
    if (items.length && i > 4) break;
  }
  return false;
}

/** X 加载失败时，列表里会出现"出错了"和一个重试按钮。2026-12-29 实测：新版是普通 button，只能靠文字认 */
export const retryButton = (): HTMLElement | null =>
  [...document.querySelectorAll<HTMLElement>('main button, main [role="button"]')].find((b) => /^(?:Retry|Try again|重试|重試|再試行|やりなおす|다시 시도)$/i.test(b.textContent?.trim() ?? '')) ?? null;

const PHOTOS = /^(?:照片|图片|圖片|相片|Photos?|写真|画像|사진)$/i, NOT_PHOTOS = /^(?:视频|影片|Videos?|動画|동영상|直播|Livestreams?|ライブ配信?)/i;
/** 媒体页还停在视频或直播时，从标签的下拉菜单里换到照片。地址里的参数不管用时才需要 */
export async function pickPhotos(): Promise<boolean> {
  const tab = [...document.querySelectorAll<HTMLElement>('main [role="tab"][aria-selected="true"]')].find((x) => NOT_PHOTOS.test(x.textContent?.trim() ?? ''));
  if (!tab) return false;
  tab.click();
  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const hit = [...document.querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemradio"],[role="option"]')].find((x) => PHOTOS.test(x.textContent?.trim() ?? ''));
    if (hit) { hit.click(); return true; }
  }
  return false;
}
