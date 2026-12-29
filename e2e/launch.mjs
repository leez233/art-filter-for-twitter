import { chromium } from '@playwright/test';
import path from 'node:path';

/** 用本机正式版 Chrome / Edge 和临时用户目录加载扩展。正式版已不支持 --load-extension，改走调试接口 */
export async function launch({ channel = 'chrome', dir = 'dist/chrome-mv3', ...rest } = {}) {
  const context = await chromium.launchPersistentContext('', {
    channel, headless: true, ignoreDefaultArgs: ['--disable-extensions'], // 弹出窗口会绕过模拟页面，所以测试里一律连不上真的 X
    args: ['--enable-unsafe-extension-debugging', '--host-resolver-rules=MAP *.x.com ~NOTFOUND, MAP x.com ~NOTFOUND, MAP *.twimg.com ~NOTFOUND'], ...rest,
  });
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: path.resolve(dir) });
  return { context, id };
}
