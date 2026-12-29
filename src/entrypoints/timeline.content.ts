import { startTimeline } from '@/page/timeline';

export default defineContentScript({
  matches: ['https://x.com/*', 'https://twitter.com/*'],
  runAt: 'document_start',
  main(ctx) {
    const stop = startTimeline(() => ctx.isValid);
    // 扩展更新或停用后，旧脚本撤掉自己画的东西
    ctx.onInvalidated(stop);
  },
});
