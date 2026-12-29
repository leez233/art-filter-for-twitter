import type { CollectEnd, PageEvent } from '@/page/protocol';

/**
 * 多抓一些：开一个小窗口翻对方的媒体页，用户正在看的页面不动。只在用户点按钮时运行，一次一个人。
 * 2026-12-28 实测：后台标签页和被完全挡住的窗口里，页面不渲染，X 不会继续加载，所以小窗口要露在外面。
 */
const SIZE = { width: 460, height: 640 };
const DEADLINE = 3 * 60_000;
/** 小窗口多久没消息就当它坏了。以前一个卡住，后面排队的全跟着等 */
const FIRST = 25_000, SILENT = 15_000;
/** X 报错后先停一阵，继续加载只会让它停得更久 */
const REST = 10 * 60_000;
/** 记下小窗口是哪个。后台中途被浏览器关掉再启动时，凭它把没人管的小窗口关掉 */
const OPEN_KEY = 'xaf-collect-window';
interface Job { userId: string; handle: string; from: number | null; tabId: number | null; windowId: number | null; n: number; timer: ReturnType<typeof setTimeout>; done: Promise<CollectEnd>; settle(end: CollectEnd): void; onStep: OnStep | null; limit: number; /** 翻完媒体页还要看的列表：谁关注了此人 */ next: string[]; following: boolean; beat: ReturnType<typeof setTimeout> }
type OnStep = (n: number, hidden: boolean, following: boolean, retrying: boolean) => void;

/** 媒体页要写明只看图片：旧版界面默认停在“视频”，什么图都读不到。2026-12-29 新旧两版都认这个参数 */
export function createCollector(onDone: (userId: string) => Promise<void>) {
  let job: Job | null = null;
  let restUntil = 0;
  /** 小窗口可能比 windows.create 的结果先来报到 */
  let opening: Promise<unknown> = Promise.resolve();

  const tell = (j: Job, end: CollectEnd | null) => {
    if (j.from !== null) chrome.tabs.sendMessage<PageEvent>(j.from, { type: 'collect', handle: j.handle, n: j.n, end }).catch(() => { /* 原来的页面已经关了 */ });
  };
  async function finish(end: CollectEnd) {
    const j = job;
    if (!j) return;
    if (end === 'error') restUntil = Date.now() + REST;
    job = null;
    clearTimeout(j.timer); clearTimeout(j.beat);
    if (j.windowId !== null) await chrome.windows.remove(j.windowId).catch(() => { /* 用户已经关了 */ });
    await chrome.storage.session.remove(OPEN_KEY).catch(() => {});
    await onDone(j.userId).catch(() => {});
    tell(j, end);
    j.settle(end);
  }

  return {
    /** 抓取期间先不叫模型，等资料齐了再分析一次 */
    busyWith: (handle: string) => job?.handle.toLowerCase() === handle.toLowerCase(),
    async start(userId: string, handle: string, from: chrome.tabs.Tab | undefined, onStep: OnStep | null = null, limit = 400, circle = false): Promise<{ done: Promise<CollectEnd> }> {
      if (!/^\w{1,15}$/.test(handle)) throw new Error('不知道此人的用户名');
      if (Date.now() < restUntil) throw new Error(`X 刚才报错、停止加载了，约 ${Math.ceil((restUntil - Date.now()) / 60_000)} 分钟后再抓`);
      if (job) throw new Error(`正在抓取 @${job.handle}，等它结束再试`);
      let settle!: (end: CollectEnd) => void;
      const done = new Promise<CollectEnd>((r) => { settle = r; });
      const j: Job = { next: circle ? ['followers_you_follow', 'verified_followers'] : [], following: false, limit, beat: setTimeout(() => void finish('empty'), FIRST), done, settle, onStep, userId, handle, from: from?.id ?? null, tabId: null, windowId: null, n: 0, timer: setTimeout(() => void finish('limit'), DEADLINE) };
      job = j;
      const open = async () => {
        const at = from ? await chrome.windows.get(from.windowId).catch(() => null) : null;
        const corner = at?.left !== undefined && at.top !== undefined && at.width && at.height
          ? { left: Math.max(0, at.left + at.width - SIZE.width - 24), top: Math.max(0, at.top + at.height - SIZE.height - 24) } : {};
        const make = (pos: { left?: number; top?: number }) => chrome.windows.create({ url: `https://x.com/${handle}/media?filter=photo#xaf-collect`, type: 'popup', focused: true, ...SIZE, ...pos });
        // 算出的位置超出屏幕时浏览器会拒绝，改用默认位置
        const w = await make(corner).catch(() => make({}));
        j.windowId = w?.id ?? null;
        if (j.windowId !== null) await chrome.storage.session.set({ [OPEN_KEY]: j.windowId }).catch(() => {});
        j.tabId = w?.tabs?.[0]?.id ?? null;
      };
      opening = open();
      try { await opening; } catch { job = null; clearTimeout(j.timer); clearTimeout(j.beat); settle('closed'); throw new Error('小窗口没能打开'); }
      return { done };
    },
    current: () => job?.userId ?? null,
    async closeOrphan() {
      const id = (await chrome.storage.session.get(OPEN_KEY).catch(() => ({} as Record<string, unknown>)))[OPEN_KEY];
      if (typeof id !== 'number' || job?.windowId === id) return;
      await chrome.windows.remove(id).catch(() => {});
      await chrome.storage.session.remove(OPEN_KEY).catch(() => {});
    },
    /** 已经够下结论，后面的列表不用看了 */
    skipRest() { if (job) job.next = []; },
    /** 手头这个抓完再说 */
    idle: async () => { while (job) await job.done; },
    /** 小窗口的报到和进度。不是我们开的窗口一律不理 */
    async report(tabId: number | undefined, n: number, end: CollectEnd | null, hidden: boolean, retrying = false): Promise<{ limit: number; following: boolean } | null> {
      await opening.catch(() => {});
      if (!job || tabId === undefined || job.tabId !== tabId) return null;
      const { limit, following } = job;
      if (!following) job.n = n;
      clearTimeout(job.beat);
      job.beat = setTimeout(() => void finish('closed'), SILENT);
      // 媒体页正常翻完，同一个小窗口接着看关注列表。被挡住或没内容时就不再耽误
      if (end && job.next.length && end !== 'error' && (end === 'bottom' || end === 'limit' || following)) {
        const page = job.next.shift()!;
        job.following = true;
        clearTimeout(job.beat);
        job.beat = setTimeout(() => void finish(end), FIRST);
        await chrome.tabs.update(tabId, { url: `https://x.com/${job.handle}/${page}#xaf-collect` }).catch(() => finish(end));
      } else if (end) await finish(end);
      else { job.onStep?.(job.n, hidden, following, retrying); tell(job, null); }
      return { limit, following };
    },
    /** 小窗口被挡住时，用户点一下就拿到前面来 */
    async show() { if (job?.windowId != null) await chrome.windows.update(job.windowId, { focused: true }).catch(() => {}); },
    closed(tabId: number) { if (job?.tabId === tabId) void finish('closed'); },
  };
}
