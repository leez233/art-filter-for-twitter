import { startCapture } from '@/page/capture';

// 必须在 X 的脚本之前运行，且在页面自己的 JS 世界里，否则看不到响应和 React 数据
export default defineContentScript({
  matches: ['https://x.com/*', 'https://twitter.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main: startCapture,
});
