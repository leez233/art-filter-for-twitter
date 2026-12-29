import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import { launch } from './launch.mjs';
import { mockX, type Ui } from './mock-x';

const test = base.extend<{ ext: { context: BrowserContext; id: string } }>({
  ext: async ({}, use) => { const e = (await launch({ channel: process.env.BROWSER === 'edge' ? 'msedge' : 'chrome', dir: process.env.BROWSER === 'edge' ? 'dist/edge-mv3' : undefined })) as { context: BrowserContext; id: string }; await use(e); await e.context.close(); },
});
const post = (page: Page, tid: string) => page.locator(`[role=article][data-href$="/${tid}"], article:has(> div a[href$="/status/${tid}"])`);
const badge = (page: Page, tid: string) => post(page, tid).locator('[data-xaf-ui=badge] button');
const options = async (ext: { context: BrowserContext; id: string }) => { const p = await ext.context.newPage(); await p.goto(`chrome-extension://${ext.id}/options.html`); return p; };
const rpc = (p: Page, method: string, ...args: unknown[]) => p.evaluate(async ([m, a]) => { const r = await chrome.runtime.sendMessage({ type: 'rpc', method: m, args: a }); if (!r.ok) throw new Error(r.error); return r.value; }, [method, args] as const);

for (const [ui, ssr] of [['new', false], ['new', true], ['old', false]] as [Ui, boolean][]) {
  test(`${ui === 'new' ? '新' : '旧'}版前端${ssr ? '（服务器渲染首屏）' : ''}：标记、折叠、恢复`, async ({ ext }) => {
    const { requests, id } = await mockX(ext.context, ui, { ssr });
    const page = await ext.context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('https://x.com/home');

    await expect(badge(page, id(1))).toHaveText('AI 100');
    await expect(badge(page, id(3))).toHaveText('含 AI 图');
    await expect(badge(page, id(8))).toHaveText('含 AI 图');
    await expect(badge(page, id(2))).toHaveText(/^手绘 \d+$/);
    await expect(badge(page, id(4))).toHaveText('AI 100');
    if (ui === 'old') {
      // 标签和 @id 在同一行，紧跟其后、在日期之前
      const [b, h, time] = await Promise.all([badge(page, id(1)), post(page, id(1)).getByText('@synth_ai'), post(page, id(1)).locator('time')].map(async (l) => (await l.boundingBox())!));
      expect(Math.abs(b!.y + b!.height / 2 - h!.y - h!.height / 2)).toBeLessThan(5);
      expect(b!.x).toBeGreaterThanOrEqual(h!.x + h!.width); expect(b!.x + b!.width).toBeLessThanOrEqual(time!.x);
      if (process.env.SHOTS) await page.screenshot({ path: 'private/shots/old.png' });
    }
    // 默认不隐藏任何东西
    await expect(page.locator('[data-xaf]')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { ok: boolean }).ok)).toBe(true);

    const opt = await options(ext);
    const s = (await rpc(opt, 'getSettings')) as { actions: object };
    await rpc(opt, 'patchSettings', { actions: { ...s.actions, ai: 'fold' } });
    await expect(page.locator('[data-xaf=fold]')).toHaveCount(2); // 1 和转推的 4；无图的 7 不处理
    await expect(badge(page, id(7))).toHaveCount(0);
    await expect(page.locator('[data-xaf=hide]')).toHaveCount(1); // 引用框
    await page.locator('[data-xaf-ui=bar]').first().getByRole('button', { name: '展开', exact: true }).click();
    await expect(badge(page, id(1))).toHaveText('AI 100');
    await expect(page.locator('[data-xaf=fold]')).toHaveCount(1);

    // 点标记 → 卡片 → 改成"不是 AI"，立即恢复
    await badge(page, id(1)).click();
    const card = page.locator('[data-xaf-ui=card]');
    await expect(card.getByRole('dialog')).toContainText('昵称或简介自述用 AI 出图');
    await card.getByRole('button', { name: '不是 AI' }).click();
    await expect(page.locator('[data-xaf]')).toHaveCount(0);
    const list = (await rpc(opt, 'listOverrides')) as object[];
    expect(list).toEqual([expect.objectContaining({ scope: 'tester', userId: '101', classification: 'human' })]);

    // 扩展没有给 X 增加任何请求
    expect(requests.filter((u) => u.includes('/graphql/'))).toHaveLength(ssr ? 0 : 1);
    expect(requests.filter((u) => u.includes('pbs.twimg.com'))).toHaveLength(0);
    expect(errors).toEqual([]);
  });
}

test('虚拟列表复用节点、多标签页同步、完全隐藏、暂停', async ({ ext }) => {
  const { id } = await mockX(ext.context, 'new');
  const [a, b] = [await ext.context.newPage(), await ext.context.newPage()];
  await a.goto('https://x.com/home'); await b.goto('https://x.com/home');
  await expect(badge(a, id(1))).toHaveText('AI 100');
  // 同一个节点换成真人的推文，旧标记必须换掉
  await post(a, id(1)).evaluate((el, h) => el.setAttribute('data-href', h), `/synth_human/status/${id(2)}`);
  await expect(a.locator('li').first().locator('[data-xaf-ui]')).toHaveCount(1);
  await expect(a.locator('li').first().locator('[data-xaf-ui=badge] button')).toHaveText(/^手绘 \d+$/);

  const opt = await options(ext);
  const s = (await rpc(opt, 'getSettings')) as { actions: object };
  await rpc(opt, 'patchSettings', { actions: { ...s.actions, ai: 'hide' } });
  await expect(post(b, id(1))).toBeHidden();
  await rpc(opt, 'patchSettings', { pausedUntil: Date.now() + 3_600_000 });
  await expect(post(b, id(1))).toBeVisible();
  await expect(b.locator('[data-xaf-ui=badge]')).toHaveCount(0);
  expect(((await rpc(opt, 'getOverview')) as { users: number }).users).toBe(3);
});

test('关注名单 → 可信画师证据；页面脚本权限受限；后台重启后数据还在', async ({ ext }) => {
  const { id } = await mockX(ext.context, 'new');
  const page = await ext.context.newPage();
  await page.goto('https://x.com/home');
  await expect(badge(page, id(1))).toHaveText('AI 100');
  await page.evaluate(() => fetch(`https://api.x.com/graphql/h/followingQuery?variables=${encodeURIComponent('{"screenName":"synth_human","count":20}')}`));
  const opt = await options(ext);
  await rpc(opt, 'setTrusted', '102', true);
  await expect.poll(async () => ((await rpc(opt, 'getUser', 'synth_plain')) as { trustedFollowers: object[] }).trustedFollowers).toEqual([{ id: '102', handle: 'synth_human' }]);

  // 设置页：自动加入的开关、一个输入框、名单
  await opt.goto(opt.url().replace(/#.*$/, '') + '#trusted');
  const auto = opt.getByRole('switch', { name: '自动加入' });
  await expect(auto).toHaveAttribute('aria-checked', 'true');
  await expect(opt.getByRole('link', { name: '@synth_human' })).toBeVisible();
  await opt.getByPlaceholder('@用户名或主页链接').fill('@synth_later https://x.com/synth_more');
  await opt.getByRole('button', { name: '添加', exact: true }).click();
  await expect(opt.getByRole('link', { name: '@synth_later' })).toBeVisible();
  await auto.click();
  await expect(auto).toHaveAttribute('aria-checked', 'false');
  await expect(opt.getByRole('link', { name: '@synth_human' })).toBeVisible();

  // 从页面脚本所在的隔离世界直接调用后台：拿不到设置，也读不到存储
  const cdp = await ext.context.newCDPSession(page);
  const worlds: number[] = [];
  cdp.on('Runtime.executionContextCreated', (e) => { if (e.context.origin.startsWith('chrome-extension://')) worlds.push(e.context.id); });
  await cdp.send('Runtime.enable');
  const run = async (expression: string) => (await cdp.send('Runtime.evaluate', { contextId: worlds[0]!, expression, awaitPromise: true, returnByValue: true })).result.value as string;
  expect(await run(`chrome.runtime.sendMessage({type:'rpc',method:'getSettings',args:[]}).then(r=>JSON.stringify(r))`)).toContain('不能执行');
  expect(await run(`chrome.storage.local.get(null).then(()=>'可读',()=>'不可读')`)).toBe('不可读');

  const browser = await ext.context.browser()!.newBrowserCDPSession();
  const { targetInfos } = await browser.send('Target.getTargets');
  const sw = targetInfos.find((t) => t.type === 'service_worker' && t.url.includes(ext.id))!;
  await browser.send('Target.closeTarget', { targetId: sw.targetId });
  expect(((await rpc(opt, 'getUser', '101')) as { verdict: { classification: string } }).verdict.classification).toBe('ai');
});

test('设置页每一栏都能打开，没有报错', async ({ ext }) => {
  await mockX(ext.context, 'new');
  const x = await ext.context.newPage();
  await x.goto('https://x.com/home');
  await expect(x.locator('[data-xaf-ui=badge]').first()).toBeVisible();
  const p = await options(ext);
  const errors: string[] = [];
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const links = p.locator('nav a, nav button');
  const n = await links.count();
  expect(n).toBeGreaterThanOrEqual(12);
  for (let i = 0; i < n; i++) {
    await links.nth(i).click(); await p.waitForTimeout(250);
    if (process.env.SHOTS) for (const colorScheme of ['light', 'dark'] as const) { await p.emulateMedia({ colorScheme }); await p.waitForTimeout(250); await p.screenshot({ path: `private/shots/opt-${String(i + 1).padStart(2, '0')}-${colorScheme}.png` }); }
  }
  await p.goto(`chrome-extension://${ext.id}/options.html`);
  await p.locator('nav').getByText('AI API').click();
  await p.getByLabel('选择服务商添加…').selectOption('claude');
  await expect.poll(async () => ((await rpc(p, 'getSettings')) as { ai: { mode: string; profiles: { model: string; temperature: null }[] } }).ai).toMatchObject({ mode: 'off', profiles: [{ model: 'claude-haiku-5-5', temperature: null }] });
  if (process.env.SHOTS) await p.screenshot({ path: 'private/shots/haiku.png', fullPage: true });
  const pop = await ext.context.newPage();
  await pop.setViewportSize({ width: 360, height: 520 });
  await pop.goto(`chrome-extension://${ext.id}/popup.html`);
  await expect(pop.locator('body')).toContainText('队列');
  if (process.env.SHOTS) {
    await pop.screenshot({ path: 'private/shots/popup.png' });
    await x.bringToFront(); await x.locator('[data-xaf-ui=badge] button').first().click(); await x.waitForTimeout(400); await x.screenshot({ path: 'private/shots/card.png' });
  }
  expect(errors).toEqual([]);
});

test('自定义 AI 接口：手动分析、结果入库、密钥不外泄；导入名单', async ({ ext }) => {
  const seen: { auth: string | undefined; body: string }[] = [];
  const server = createServer((req, res) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors).end(); return; }
    let body = '';
    req.on('data', (c: Buffer) => { body += c.toString(); }).on('end', () => {
      seen.push({ auth: req.headers.authorization, body });
      const content = JSON.stringify({ classification: 'suspected_ai', ai_score: 90, human_score: 5, evidence: ['合成理由'], counter_evidence: [], missing_information: [], requires_visual_review: false });
      res.writeHead(200, { ...cors, 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;
  try {
    const { id } = await mockX(ext.context, 'new');
    const page = await ext.context.newPage();
    await page.goto('https://x.com/home');
    await expect(badge(page, id(1))).toHaveText('AI 100');
    const opt = await options(ext);
    const s = (await rpc(opt, 'getSettings')) as { ai: object };
    const profile = { id: 'p1', name: '测试', baseUrl: `http://127.0.0.1:${port}/v1`, model: 'm', vision: false, structuredOutput: false, temperature: 0.1, maxTokens: 500, timeoutSec: 10, concurrency: 2, retries: 0, dailyRequests: 5, dailyTokens: 0, systemPrompt: '', keyStorage: 'session' };
    await rpc(opt, 'patchSettings', { ai: { ...s.ai, mode: 'manual', textProfileId: 'p1', profiles: [profile] } });
    await rpc(opt, 'setApiKey', 'p1', 'sk-synthetic-123');
    await page.waitForTimeout(300);
    expect(seen).toHaveLength(0); // 手动模式下不会自己发
    await rpc(opt, 'analyze', '103', 'text');
    await expect.poll(async () => ((await rpc(opt, 'listTasks')) as { status: string }[])[0]?.status).toBe('done');
    expect(seen).toHaveLength(1);
    expect(seen[0]!.auth).toBe('Bearer sk-synthetic-123');
    for (const secret of ['synth_plain', '"103"', 'tester', '1800000000000000']) expect(seen[0]!.body).not.toContain(secret);
    const d = (await rpc(opt, 'getUser', '103')) as { verdict: { evidence: { source: string }[] } };
    expect(d.verdict.evidence.some((e) => e.source === 'model')).toBe(true);
    expect((await rpc(opt, 'exportData', { includeTweets: true })) as string).not.toContain('sk-synthetic');
    expect(JSON.stringify(await rpc(opt, 'getSettings'))).not.toContain('sk-synthetic');

    // 批量：手动指定过的跳过；开始前显示人数；做完后结论带上模型依据
    await rpc(opt, 'setOverride', ['102'], 'human');
    await opt.locator('nav').getByText('画师数据库').click();
    await opt.getByRole('button', { name: '用模型分析筛选结果' }).click();
    const dialog = opt.getByRole('dialog');
    await expect(dialog).toContainText('2（另有 1 位你手动指定过，跳过）');
    if (process.env.SHOTS) await opt.screenshot({ path: 'private/shots/batch.png' });
    await dialog.getByLabel('忽略旧结果').check();
    await dialog.getByRole('button', { name: '开始分析' }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => seen.length).toBe(3); // 之前 1 次 + 批量 2 位
    await expect.poll(async () => ((await rpc(opt, 'getOverview')) as { queue: { queued: number; running: number } }).queue).toMatchObject({ queued: 0, running: 0 });
    await rpc(opt, 'setOverride', ['102'], null);

    // 用量到上限：设置页出现提示和调高按钮，图标加小点
    const cur = (await rpc(opt, 'getSettings')) as { ai: { profiles: object[] } };
    await rpc(opt, 'patchSettings', { ai: { ...cur.ai, profiles: [{ ...profile, dailyRequests: 1 }] } });
    await opt.reload();
    await opt.locator('nav').getByText('AI API').click();
    const bar = opt.locator('[data-limit]');
    await expect(bar).toHaveAttribute('data-limit', 'reached');
    await expect(bar).toContainText('3 / 1');
    await expect.poll(() => opt.evaluate(() => chrome.action.getBadgeText({}))).toBe('•');
    if (process.env.SHOTS) await opt.screenshot({ path: 'private/shots/limit.png' });
    await bar.getByRole('button', { name: '把上限提高到 200' }).click();
    await expect(bar).toHaveAttribute('data-limit', 'ok');
    await expect.poll(() => opt.evaluate(() => chrome.action.getBadgeText({}))).toBe('');

    // 浮窗里只针对这个人重新分析：资料没变也真的重新请求，完成后自动刷新
    await page.bringToFront();
    const card = page.locator('[data-xaf-ui=card]');
    const count = seen.length;
    await badge(page, id(3)).click();
    await card.getByRole('button', { name: '重新分析' }).click();
    await expect.poll(() => seen.length).toBe(count + 1);
    await expect(card).toContainText('合成理由');
    await expect(card.getByRole('button', { name: '重新分析' })).toBeEnabled();
    const now = (await rpc(opt, 'getSettings')) as { ai: object };
    await rpc(opt, 'patchSettings', { ai: { ...now.ai, mode: 'off' } });
    await card.getByRole('button', { name: '重新分析' }).click();
    await expect(card).toContainText('已按最新规则重算。没有开启 AI');
    expect(seen).toHaveLength(count + 1);
    await page.keyboard.press('Escape');

    expect(await rpc(opt, 'importList', { target: 'ai', text: 'https://x.com/synth_human\n@never_seen\n不是用户名' })).toEqual({ added: 2, updated: 0, skipped: 1 });
    expect(((await rpc(opt, 'listOverrides')) as { handle: string; scope: string }[]).map((o) => `${o.scope}:${o.handle}`).sort()).toEqual(['?:never_seen', 'global:synth_human']);
    await expect(badge(page, id(2))).toHaveText('AI');
  } finally { server.close(); }
});

/** 结论更新时标签会整个重画，读位置要避开那一瞬间 */
const y = async (l: ReturnType<Page['locator']>) => {
  let b: { y: number; height: number } | null = null;
  await expect.poll(async () => (b = await l.boundingBox())).not.toBeNull();
  return { top: b!.y, mid: b!.y + b!.height / 2 };
};

test('详情页：结论接在 @id 后面，不在图片下面', async ({ ext }) => {
  const { id } = await mockX(ext.context, 'new');
  const page = await ext.context.newPage();
  await page.goto(`https://x.com/synth_ai/status/${id(1)}`);
  const main = page.locator('article:has(form)');
  const chip = main.locator('[data-xaf-ui=chip]');
  await expect(chip.getByRole('button')).toHaveText(/^AI 100简介自述$/);
  expect(Math.abs((await y(chip)).mid - (await y(main.locator('.id a'))).mid)).toBeLessThan(8);
  await expect(page.locator('[data-xaf-ui=panel]')).toHaveCount(0);

  // X 加载后会重建推文内部，把标签一起清掉，要能补上且不重复
  const before = await page.locator('[data-xaf-ui=badge]').count();
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => (window as unknown as { rebuild(): void }).rebuild());
    await expect(chip).toHaveCount(1);
    await expect(page.locator('[data-xaf-ui=badge]')).toHaveCount(before);
  }
  const card = page.locator('[data-xaf-ui=card]');
  // 悬停弹出，移开收起
  // 悬停默认是“适中”：有评分和常用按钮，没有整张资料表；可以展开
  await chip.getByRole('button').hover();
  await expect(card.getByRole('button', { name: '展开全部' })).toBeVisible();
  await expect(card.locator('.bars')).toBeVisible();
  await expect(card).not.toContainText('注册时间');
  if (process.env.SHOTS) await page.screenshot({ path: 'private/shots/medium.png' });
  await page.mouse.move(5, 5);
  await expect(card).toHaveCount(0);
  // 点击固定：滚动不收，点别处收起
  await chip.getByRole('button').click();
  await expect(card).toContainText(/AI\s*100\s*手绘\s*\d+/);
  await page.mouse.move(5, 5);
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(400);
  await expect(card).toHaveCount(1);
  if (process.env.SHOTS) await page.screenshot({ path: 'private/shots/focal.png' });
  await page.mouse.click(1000, 600);
  await expect(card).toHaveCount(0);

  // 详细：自动浮在右侧，不插进推文；可以拖动、关闭，关掉后不再弹
  const opt = await options(ext);
  await page.bringToFront(); // 后台标签页会被浏览器限速
  await rpc(opt, 'patchSettings', { detailDisplay: 'detailed' });
  await expect(card).toContainText('注册时间');
  await expect(main.locator('[data-xaf-ui=panel]')).toHaveCount(0);
  const box = card.getByRole('dialog');
  const from = (await box.boundingBox())!;
  expect(from.x).toBeGreaterThan(600);
  await page.mouse.move(from.x + 60, from.y + 12); await page.mouse.down(); await page.mouse.move(from.x - 140, from.y + 92, { steps: 5 }); await page.mouse.up();
  const to = (await box.boundingBox())!;
  expect(Math.round(to.x - from.x)).toBe(-200); expect(Math.round(to.y - from.y)).toBe(80);
  await card.getByRole('button', { name: '不是 AI' }).click();
  await expect(chip).toContainText('你指定的');
  await expect(card).toContainText('你指定的');
  await card.getByRole('button', { name: '关闭' }).click();
  await rpc(opt, 'setOverride', ['101'], null);
  await expect(chip).toContainText('简介自述');
  await expect(card).toHaveCount(0);

  // 没有风险标记的人，点进详情也给出结论；未知的显示分数
  await rpc(opt, 'patchSettings', { detailDisplay: 'standard' });
  await page.goto(`https://x.com/synth_human/status/${id(2)}`);
  await expect(chip).toContainText('手绘');
  await rpc(opt, 'patchSettings', { ruleWeights: { 'platform.commission': 0 } });
  await expect(chip).toContainText(/未知 · 偏手绘 \d+深入分析$/);
});

test('深色页面下的结论标签和评分横条', async ({ ext }) => {
  const { id } = await mockX(ext.context, 'new', { dark: true });
  const page = await ext.context.newPage();
  await page.goto(`https://x.com/synth_ai/status/${id(1)}`);
  await expect(page.locator('article:has(form) [data-xaf-ui=chip] b')).toHaveText('AI 100');
  await page.locator('article:has(form) [data-xaf-ui=chip] button').click();
  await expect(page.locator('[data-xaf-ui=card] .bars .fill')).toHaveCount(2);
  if (process.env.SHOTS) await page.screenshot({ path: 'private/shots/dark.png' });
});

test('画师主页：结论在简介旁，换页后跟着换', async ({ ext }) => {
  await mockX(ext.context, 'new');
  const page = await ext.context.newPage();
  await page.goto('https://x.com/synth_ai');
  const chip = page.locator('#profile [data-xaf-ui=chip]');
  await expect(chip.getByRole('button')).toHaveText(/^AI 100简介自述$/);
  expect(Math.abs((await y(chip)).mid - (await y(page.locator('#profile .id > span').first())).mid)).toBeLessThan(8);
  const opt = await options(ext);
  await rpc(opt, 'patchSettings', { detailDisplay: 'detailed' });
  const card = page.locator('[data-xaf-ui=card]');
  await expect(card).toContainText('注册时间');
  if (process.env.SHOTS) await page.screenshot({ path: 'private/shots/profile.png' });
  await rpc(opt, 'patchSettings', { detailDisplay: 'standard' });
  await expect(card).toHaveCount(0);

  // 站内跳转：不刷新页面
  await page.evaluate(() => { history.pushState({}, '', '/synth_human'); (window as unknown as { show(): void }).show(); });
  await expect(chip).toHaveCount(1);
  await expect(chip).toContainText('手绘');
  await page.evaluate(() => { history.pushState({}, '', '/home'); (window as unknown as { show(): void }).show(); });
  await expect(page.locator('[data-xaf-ui=chip]')).toHaveCount(0);
});

test('发现画师：分类、口味、时间线标签', async ({ ext }) => {
  await mockX(ext.context, 'new');
  const page = await ext.context.newPage();
  await page.goto('https://x.com/home');
  await expect(page.locator('[data-xaf-ui=badge]').first()).toBeVisible();
  await page.evaluate(() => fetch('https://api.x.com/graphql/h/artistsQuery'));
  const opt = await options(ext);
  await expect.poll(async () => ((await rpc(opt, 'queryUsers', { tier: 'any', sort: 'discoverScore' })) as { total: number }).total).toBe(2);
  await opt.locator('nav').getByText('发现画师').click();
  await expect(opt.getByText('synth_rising name')).toBeVisible();
  await expect(opt.locator('main')).toContainText('来 X');
  if (process.env.SHOTS) await opt.screenshot({ path: 'private/shots/discover.png' });
  // AI 作者不会出现
  await expect(opt.locator('main')).not.toContainText('synth_ai');
  await opt.getByRole('button', { name: '新来 X' }).click();
  await expect(opt.getByText('synth_rising name')).toHaveCount(0);
  await expect(opt.getByText('synth_newcomer name')).toBeVisible();
  await opt.getByRole('button', { name: '不合口味' }).click();
  await expect(opt.getByText('synth_newcomer name')).toHaveCount(0);

  // 没开启时点“核对 Pixiv”，说明去哪里开，不访问 Pixiv
  await opt.locator('nav').getByText('检测规则').click();
  await expect(opt.getByRole('switch', { name: '核对 Pixiv 标注' })).toHaveAttribute('aria-checked', 'false');
  await rpc(opt, 'checkPixiv', '101').then(() => { throw new Error('不该成功'); }, (e: Error) => expect(e.message).toContain('还没开启'));

  // 时间线名字旁的标签，可关
  await page.bringToFront();
  const li = page.locator('li').first();
  await li.locator('[role=article]').evaluate((el) => { el.setAttribute('data-href', '/synth_rising/status/1800000000000002010'); });
  await expect(li.locator('[data-xaf-ui=badge] em')).toHaveText('潜力画师');
  await rpc(opt, 'patchSettings', { allLabels: false });
  await expect(li.locator('[data-xaf-ui=badge]')).toHaveCount(0);
  await expect(li.locator('[data-xaf-ui=tier] button')).toHaveText('潜力画师');
  await rpc(opt, 'patchSettings', { discoverBadges: false });
  await expect(li.locator('[data-xaf-ui=tier]')).toHaveCount(0);
});

test('自动核对 Pixiv：站内点进主页、X 没有新数据时也会查，失败要说明', async ({ ext }) => {
  // 简介里换成带 Pixiv 链接的人；Pixiv 用本机模拟
  const { requests } = await mockX(ext.context, 'new');
  const page = await ext.context.newPage();
  await page.goto('https://x.com/home');
  await expect(page.locator('[data-xaf-ui=badge]').first()).toBeVisible();
  const opt = await options(ext);
  await expect.poll(async () => (await rpc(opt, 'getUser', '103')) !== null).toBe(true);
  await opt.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, no) => { indexedDB.databases().then((l) => { const r = indexedDB.open(l[0]!.name!); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); });
    const store = db.transaction('users', 'readwrite').objectStore('users');
    await new Promise((ok) => { const g = store.get('103'); g.onsuccess = () => { store.put({ ...g.result, links: ['https://www.pixiv.net/users/123'] }).onsuccess = ok; }; });
    db.close();
  });
  const before = requests.length;
  const go = () => page.evaluate(() => { history.pushState({}, '', '/synth_plain'); (window as unknown as { show(): void }).show(); });
  await go();
  const card = page.locator('[data-xaf-ui=card]');
  await page.locator('#profile [data-xaf-ui=chip] .chip').click();
  await expect(card).toContainText('核对功能没开启');
  await page.keyboard.press('Escape');
  await rpc(opt, 'patchSettings', { pixiv: true });
  await page.locator('#profile [data-xaf-ui=chip] .chip').click();
  await expect(card).toContainText('自动核对没开启');
  expect(requests.length).toBe(before);
});

test('诊断页清空一个人：确认后才清，开着的主页自动刷新重读', async ({ ext }) => {
  await mockX(ext.context, 'new');
  const page = await ext.context.newPage();
  await page.goto('https://x.com/synth_ai');
  const chip = page.locator('#profile [data-xaf-ui=chip] button');
  await expect(chip).toHaveText(/^AI 100简介自述$/);
  const opt = await options(ext);
  await opt.locator('nav').getByText('诊断').click();
  await expect(opt.getByRole('switch').first()).toHaveAttribute('aria-checked', 'false');
  await expect(opt.getByPlaceholder('用户名或主页链接')).toHaveCount(0);
  await opt.getByRole('switch').first().click();
  await opt.getByPlaceholder('用户名或主页链接').fill('https://x.com/synth_ai');
  await opt.getByRole('button', { name: '清空重读' }).click();
  const loaded = page.waitForEvent('load');
  await opt.getByRole('dialog').getByRole('button', { name: '清空重读' }).click();
  await expect(opt.getByText('已清空 @synth_ai')).toBeVisible();
  await loaded;
  await expect(chip).toHaveText(/^AI 100简介自述$/);
});

test('多抓一些：小窗口翻完自动关，当前页面不动', async ({ ext }) => {
  await mockX(ext.context, 'new');
  const page = await ext.context.newPage();
  await page.goto('https://x.com/synth_human');
  await page.locator('#profile [data-xaf-ui=chip] .chip').click();
  const card = page.locator('[data-xaf-ui=card]');
  const opened = ext.context.waitForEvent('page');
  const asked = ext.context.waitForEvent('request', { predicate: (r) => r.url().includes('/synth_human/media'), timeout: 8000 }).then((r) => r.url(), () => null);
  await card.getByRole('button', { name: '多抓一些' }).click();
  const small = await opened;
  // 首次请求有时拦不到；拦到了就必须是照片页
  const first = await Promise.race([asked, page.waitForTimeout(1500).then(() => null)]);
  if (first) expect(first).toContain('/media?filter=photo');
  // 弹出窗口的第一次请求拦不到，这里重新打开一次同样的地址
  await expect.poll(() => small.url()).not.toBe('about:blank');
  await small.addInitScript(() => {
    const w = window as unknown as { picked: string[] }; w.picked = [];
    document.addEventListener('DOMContentLoaded', () => {
      const tab = document.createElement('div'); tab.setAttribute('role', 'tab'); tab.setAttribute('aria-selected', 'true'); tab.textContent = '视频';
      tab.onclick = () => { const m = document.createElement('div'); m.innerHTML = ['视频', '照片', '直播'].map((t) => `<div role="menuitem">${t}</div>`).join(''); m.onclick = (e) => { const t = (e.target as Element).textContent!; w.picked.push(t); tab.textContent = t; m.remove(); }; document.body.append(m); };
      document.querySelector('main')!.prepend(tab);
    });
  });
  await small.goto('https://x.com/synth_human/media#xaf-collect');
  const closed = small.waitForEvent('close', { timeout: 25_000 });
  await expect(small.getByText('正在多读一些作品')).toBeVisible();
  if (process.env.SHOTS) { await small.screenshot({ path: 'private/shots/collect.png' }); await page.screenshot({ path: 'private/shots/collect-main.png' }); }
  expect(small.url()).toContain('/synth_human/media');
  // 旧版界面默认停在“视频”：从下拉菜单换到照片，且只点照片
  await expect.poll(() => small.evaluate(() => (window as unknown as { picked: string[] }).picked)).toEqual(['照片']);
  await expect(card.getByRole('button', { name: '多抓一些' })).toBeDisabled();
  await closed;
  await expect(card).toContainText('翻到底了，共读到');
  await expect(card.getByRole('button', { name: '多抓一些' })).toBeEnabled();
  expect(page.url()).toBe('https://x.com/synth_human');
  // 别的网页带同样的标记，不会被当成小窗口
  const other = await ext.context.newPage();
  await other.goto('https://x.com/synth_ai/media#xaf-collect');
  await expect(other.locator('[data-xaf-ui=badge]').first()).toBeVisible();
  await expect(other.locator('[data-xaf-ui=collect]')).toHaveCount(0);
});

test('还没有结论的带图推文先显示“判断中”，等不到资料就撤掉；没图的不显示', async ({ ext }) => {
  await mockX(ext.context, 'new');
  const page = await ext.context.newPage();
  await page.goto('https://x.com/home');
  await expect(page.locator('[data-xaf-ui=badge]').first()).toBeVisible();
  await expect(page.locator('[data-xaf-ui=wait]')).toHaveCount(0);
  await page.evaluate(() => {
    const row = (n: number, img: string) => `<li><div role="article" data-href="/ghost${n}/status/99${n}"><div id="r99${n}-author"><a href="/ghost${n}">ghost${n}</a></div><p>正文</p>${img}</div></li>`;
    document.getElementById('tl')!.insertAdjacentHTML('afterbegin', row(1, '<img src="https://pbs.twimg.com/media/zz.jpg">') + row(2, ''));
  });
  const wait = page.locator('[data-xaf-ui=wait]');
  await expect(wait).toHaveCount(1);
  await expect(wait.locator('span')).toHaveText('判断中');
  if (process.env.SHOTS) await page.screenshot({ path: 'private/shots/wait.png' });
  await expect(wait).toHaveCount(0, { timeout: 15_000 });
});

test('同时改几项设置，一项都不丢', async ({ ext }) => {
  const opt = await options(ext);
  await Promise.all([rpc(opt, 'patchSettings', { hoverCard: 'off' }), rpc(opt, 'patchSettings', { clickCard: 'brief' }), rpc(opt, 'patchSettings', { accountThreshold: 66 }), rpc(opt, 'patchSettings', { discoverBadges: false })]);
  expect(await rpc(opt, 'getSettings')).toMatchObject({ hoverCard: 'off', clickCard: 'brief', accountThreshold: 66, discoverBadges: false });
});

test('悬停和点击可以各选档位或关闭', async ({ ext }) => {
  await mockX(ext.context, 'new');
  const page = await ext.context.newPage();
  await page.goto('https://x.com/synth_ai');
  const chip = page.locator('#profile [data-xaf-ui=chip] button'), card = page.locator('[data-xaf-ui=card]');
  await expect(chip).toBeVisible();
  const opt = await options(ext);
  await opt.locator('nav').getByText('处理策略').click();
  await opt.getByLabel(/每人最多读多少条/).fill('100'); await opt.getByLabel(/每人最多读多少条/).press('Enter');
  await opt.getByLabel(/看谁关注了此人/).click();
  await expect.poll(async () => { const x = (await rpc(opt, 'getSettings')) as { deepPosts: number; deepFollowers: boolean }; return [x.deepPosts, x.deepFollowers]; }).toEqual([100, false]);
  await opt.getByLabel('鼠标停在标签上时').selectOption('off');
  await opt.getByLabel('点标签时').selectOption('brief');
  await page.bringToFront();
  await chip.hover();
  await page.waitForTimeout(700);
  await expect(card).toHaveCount(0);
  await chip.click();
  await expect(card.getByRole('button', { name: '展开全部' })).toBeVisible();
  await expect(card.locator('.bars')).toHaveCount(0);
  await card.getByRole('button', { name: '展开全部' }).click();
  await expect(card).toContainText('注册时间');
  await page.keyboard.press('Escape');
  await rpc(opt, 'patchSettings', { clickCard: 'off' });
  await page.waitForTimeout(200);
  await chip.click();
  await page.waitForTimeout(500);
  await expect(card).toHaveCount(0);
});

test('AI 设置：结果保留天数单独一栏，并发数不用展开高级就能看到', async ({ ext }) => {
  const opt = await options(ext);
  await opt.locator('nav').getByText('AI API').click();
  await opt.getByLabel('保留天数').fill('45');
  await expect.poll(async () => ((await rpc(opt, 'getSettings')) as { ai: { resultDays: number } }).ai.resultDays).toBe(45);
  await opt.getByLabel('选择服务商添加…').selectOption('claude');
  await expect(opt.getByLabel(/^并发数/)).toBeVisible();
  await expect(opt.getByLabel(/^并发数/)).toHaveValue('6');
  await expect(opt.getByLabel('最大输出 Tokens')).toBeHidden();
  // 作品图片：默认不发；选了就自动用上能看图的配置
  const use = opt.locator('#ai-image-use');
  await expect(use).toHaveValue('off');
  await use.selectOption('deep');
  await expect.poll(async () => { const x = ((await rpc(opt, 'getSettings')) as { ai: { send: { images: boolean }; imageAuto: boolean; visionProfileId: string | null; textProfileId: string | null } }).ai; return [x.send.images, x.imageAuto, x.visionProfileId !== null && x.visionProfileId === x.textProfileId]; }).toEqual([true, false, true]);
  if (process.env.SHOTS) await opt.screenshot({ path: 'private/shots/ai-settings.png', fullPage: true });
});

test('账号处理：折叠成细条、点了才屏蔽且只点对的那一项；隐藏则完全不显示', async ({ ext }) => {
  const { id } = await mockX(ext.context, 'new');
  const page = await ext.context.newPage();
  await page.goto('https://x.com/home');
  await expect(badge(page, id(1))).toHaveText('AI 100');
  // 模拟 X 的"…"菜单，混入几个容易点错的
  await page.evaluate(() => {
    const w = window as unknown as { picked: string[]; opened: number };
    w.picked = []; w.opened = 0;
    document.addEventListener('click', (e) => { const m = (e.target as Element).closest('[role=menuitem]'); if (m) { w.picked.push(m.textContent!); document.querySelector('#menu')!.remove(); } });
    for (const a of document.querySelectorAll('[role=article]')) {
      const b = document.createElement('button'); b.setAttribute('aria-haspopup', 'menu'); b.textContent = '…';
      b.onclick = () => { w.opened++; const m = document.createElement('div'); m.id = 'menu'; m.innerHTML = ['Unblock @synth_ai', 'Mute @synth_ai', 'Block @synth_ai2', 'Block @synth_ai', 'Report post'].map((t) => `<div role="menuitem">${t}</div>`).join(''); document.body.append(m); };
      a.prepend(b);
    }
  });
  const opt = await options(ext);
  await opt.locator('nav').getByText('处理策略').click();
  await opt.getByLabel('处理方式').selectOption('block');
  await opt.getByLabel('AI 分数达到').fill('90');
  await opt.getByLabel('AI 分数达到').press('Enter');
  await page.bringToFront();
  // 没图的 7 也算这个人的推文
  await expect(page.locator('[data-xaf=fold]')).toHaveCount(3);
  const bar = page.locator('li', { has: page.locator(`[data-href$="/${id(1)}"]`) }).first().locator('[data-xaf-ui=bar]');
  await expect(bar).toContainText('AI 100 @synth_ai · 简介自述');
  await expect.poll(async () => (await bar.boundingBox())?.height ?? 99).toBeLessThan(34);
  if (process.env.SHOTS) await page.screenshot({ path: 'private/shots/fold.png' });
  const w = () => page.evaluate(() => { const x = window as unknown as { picked: string[]; opened: number }; return [x.opened, x.picked]; });
  expect(await w()).toEqual([0, []]);
  await bar.getByRole('button', { name: '屏蔽' }).click();
  await expect.poll(w).toEqual([1, ['Block @synth_ai']]);

  await rpc(opt, 'patchSettings', { accountAction: 'hide' });
  await expect(post(page, id(7))).toBeHidden();
  await expect(page.locator('[data-xaf-ui=bar]')).toHaveCount(0);
  await rpc(opt, 'patchSettings', { accountAction: 'none' });
  await expect(post(page, id(7))).toBeVisible();
});

test('深入分析：未知后面有按钮，点了立刻有进度，做完标签更新', async ({ ext }) => {
  test.setTimeout(80_000);
  const server = createServer((req, res) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors).end(); return; }
    req.resume().on('end', () => setTimeout(() => {
      const content = JSON.stringify({ classification: 'suspected_ai', ai_score: 90, human_score: 5, evidence: ['合成理由'], counter_evidence: [], missing_information: [], requires_visual_review: false });
      res.writeHead(200, { ...cors, 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
    }, 1800));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  try {
    const { id } = await mockX(ext.context, 'new');
    const page = await ext.context.newPage();
    await page.goto('https://x.com/home');
    const at = post(page, id(6));
    await expect(at.locator('[data-xaf-ui=badge] .chip')).toContainText('未知');
    await expect(post(page, id(2)).getByRole('button', { name: '深入分析' })).toHaveCount(0); // 有结论的不放
    const opt = await options(ext);
    const s = (await rpc(opt, 'getSettings')) as { ai: object };
    const profile = { id: 'p1', name: '测试', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, model: 'm', vision: false, structuredOutput: false, temperature: null, maxTokens: 500, timeoutSec: 10, concurrency: 2, retries: 0, dailyRequests: 5, dailyTokens: 0, systemPrompt: '', keyStorage: 'session' };
    await rpc(opt, 'patchSettings', { ai: { ...s.ai, mode: 'manual', textProfileId: 'p1', profiles: [profile] } });
    await page.bringToFront();
    const opened = ext.context.waitForEvent('page');
    await at.getByRole('button', { name: '深入分析' }).click();
    const bar = at.locator('[data-xaf-ui=deep] .deep');
    await expect(bar).toHaveText(/(排队中|抓取作品) \d+%/);
    const small = await opened;
    await expect.poll(() => small.url()).not.toBe('about:blank');
    await small.goto('https://x.com/synth_plain/media#xaf-collect');
    await expect(bar).toHaveText(/抓取作品 \d+%/);
    if (process.env.SHOTS) await page.screenshot({ path: 'private/shots/deep.png' });
    // 进度只能一点点往前，不能跳
    const seen = page.evaluate(async () => {
      const out: number[] = [];
      for (let i = 0; i < 400; i++) {
        const el = document.querySelector('[data-xaf-ui=deep]');
        if (!el && out.length) break;
        const m = /(\d+)%/.exec(el?.shadowRoot?.querySelector('.txt')?.textContent ?? '');
        if (m) out.push(Number(m[1]));
        await new Promise((r) => setTimeout(r, 100));
      }
      return out;
    });
    // 媒体页翻完，同一个小窗口接着看谁关注了此人
    await expect.poll(() => small.url(), { timeout: 25_000 }).toContain('/synth_plain/followers_you_follow');
    await expect.poll(() => small.url(), { timeout: 20_000 }).toContain('/synth_plain/verified_followers');
    await expect(bar).toHaveText(/看被谁关注 \d+%/, { timeout: 10_000 });
    await expect(bar).toHaveText(/模型分析 \d+%/, { timeout: 25_000 });
    await expect(page.locator('[data-xaf-ui=toast]')).toContainText('@synth_plain：疑似 AI', { timeout: 10_000 });
    await expect(at.locator('[data-xaf-ui=deep]')).toHaveCount(0);
    const steps = await seen;
    expect(steps.at(-1)).toBeGreaterThanOrEqual(95);
    for (let i = 1; i < steps.length; i++) { expect(steps[i]!).toBeGreaterThanOrEqual(steps[i - 1]!); expect(steps[i]! - steps[i - 1]!).toBeLessThanOrEqual(12); }
    await expect(at.locator('[data-xaf-ui=badge] .chip')).toContainText('疑似 AI');
  } finally { server.close(); }
});

test('浮窗不乱跑：结论更新、标签重画后位置不变，鼠标移开能收起', async ({ ext }) => {
  const { id } = await mockX(ext.context, 'new');
  const page = await ext.context.newPage();
  await page.goto('https://x.com/home');
  const card = page.locator('[data-xaf-ui=card]'), box = async () => { const b = (await card.getByRole('dialog').boundingBox())!; return [Math.round(b.x), Math.round(b.y)]; };
  const opt = await options(ext);
  await page.bringToFront();
  await badge(page, id(2)).first().click();
  await expect(card).toContainText('注册时间');
  const at = await box();
  expect(at[0]).toBeGreaterThan(20);
  // 别人的结论变了，不该动这里的标签
  await badge(page, id(2)).first().evaluate((el) => { (el as HTMLElement & { mine?: boolean }).mine = true; });
  await rpc(opt, 'setOverride', ['101'], 'mixed');
  await expect(badge(page, id(1)).first()).toContainText('混合');
  expect(await badge(page, id(2)).first().evaluate((el) => (el as HTMLElement & { mine?: boolean }).mine)).toBe(true);
  // 此人自己的结论变了：标签重画，浮窗刷新但不挪
  await rpc(opt, 'setOverride', ['102'], 'unknown');
  await expect(card).toContainText('你指定的');
  expect(await box()).toEqual(at);
  await page.evaluate(() => (window as unknown as { rebuild(): void }).rebuild());
  await page.waitForTimeout(400);
  expect(await box()).toEqual(at);
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);

  // 悬停时标签被重画：移开仍能收起
  await badge(page, id(1)).first().hover();
  await expect(card).toHaveCount(1);
  await rpc(opt, 'setOverride', ['101'], 'ai');
  await expect(badge(page, id(1)).first()).toHaveText('AI');
  await page.mouse.move(900, 650); await page.mouse.move(905, 655);
  await expect(card).toHaveCount(0);
});

test('深入分析遇到 X 报错：只重试一次，然后用已读到的收尾，不卡住', async ({ ext }) => {
  test.setTimeout(70_000);
  const { id } = await mockX(ext.context, 'new');
  const page = await ext.context.newPage();
  await page.goto('https://x.com/home');
  const at = post(page, id(6)), bar = at.locator('[data-xaf-ui=deep] .deep');
  const opened = ext.context.waitForEvent('page');
  await at.getByRole('button', { name: '深入分析' }).click();
  const small = await opened;
  await expect.poll(() => small.url()).not.toBe('about:blank');
  // 一打开就是报错页，点了重试也没用
  await small.addInitScript(() => {
    const w = window as unknown as { tries: number }; w.tries = 0;
    document.addEventListener('DOMContentLoaded', () => { const b = document.createElement('button'); b.textContent = 'Retry'; b.onclick = () => { w.tries++; }; document.querySelector('main')!.append('Something went wrong', b); });
  });
  await small.goto('https://x.com/synth_plain/media#xaf-collect');
  await expect(bar).toHaveText(/X 报错，稍等重试 \d+%/, { timeout: 10_000 });
  const tries = small.waitForFunction(() => (window as unknown as { tries: number }).tries === 1, undefined, { timeout: 15_000 });
  await tries;
  await small.waitForEvent('close', { timeout: 20_000 });
  await expect(page.locator('[data-xaf-ui=toast]')).toContainText('X 报错、停止加载了', { timeout: 15_000 });
  await expect(at.locator('[data-xaf-ui=deep]')).toHaveCount(0);
  // 歇着的时候不再开窗口，直接说明
  const opt = await options(ext);
  await expect(rpc(opt, 'collectMore', '103')).rejects.toThrow('分钟后再抓');
});

test('设置页：数字能用键盘输入，同一刻连点两项都保住', async ({ ext }) => {
  const opt = await options(ext);
  await opt.goto(opt.url().replace(/#.*$/, '') + '#ai');
  const edge = opt.locator('#ai-img-edge');
  await edge.click(); await edge.press('Control+a'); await edge.pressSequentially('512'); await edge.press('Enter');
  const ai = async () => ((await rpc(opt, 'getSettings')) as { ai: { imageMaxEdge: number; send: Record<string, boolean> } }).ai;
  await expect.poll(async () => (await ai()).imageMaxEdge).toBe(512);
  const boxes = opt.locator('input[type=checkbox]');
  const before = Object.values((await ai()).send).filter(Boolean).length, total = await boxes.count();
  expect(total).toBeGreaterThan(2);
  // 同一个任务里连点，第二次拿到的还是旧设置
  await boxes.evaluateAll((l) => { const on = l.filter((x) => (x as HTMLInputElement).checked).slice(0, 2) as HTMLInputElement[]; on.forEach((x) => x.click()); });
  await expect.poll(async () => Object.values((await ai()).send).filter(Boolean).length).toBe(before - 2);
});

test('诊断页误判统计：先显示偏差说明，点击后才计算并提示没有样本', async ({ ext }) => {
  const opt = await options(ext);
  // 记录实际发出的统计请求，避免把加载中或隐藏的结果当成没有计算。
  await opt.evaluate(() => {
    const root = document.documentElement;
    root.dataset.accuracyCalls = '0';
    chrome.runtime.sendMessage = new Proxy(chrome.runtime.sendMessage, {
      apply(send, receiver, args) {
        if (args[0]?.method === 'getAccuracyStats') {
          root.dataset.accuracyCalls = String(Number(root.dataset.accuracyCalls) + 1);
        }
        return Reflect.apply(send, receiver, args);
      },
    });
  });
  await opt.locator('nav').getByText('诊断').click();
  const section = opt.locator('section').filter({ has: opt.getByRole('heading', { name: '误判统计' }) }).last();
  const calculate = section.getByRole('button', { name: /计算|开始统计|重新统计/ });
  await expect(calculate).toBeEnabled();
  await expect(section.getByText(/偏差|不能代表|不代表/).first()).toBeVisible();
  await expect(opt.locator('html')).toHaveAttribute('data-accuracy-calls', '0');
  await calculate.click();
  await expect(opt.locator('html')).toHaveAttribute('data-accuracy-calls', '1');
  await expect(section.getByText(/(没有|暂无|还没|尚无).{0,16}(样本|手动指定|统计数据)/).first()).toBeVisible();
});

test('诊断页误判统计：导入筛选、键盘打开详情、下载匿名样本', async ({ ext }) => {
  const { id } = await mockX(ext.context, 'new');
  const page = await ext.context.newPage();
  await page.goto('https://x.com/home');
  await expect(badge(page, id(1))).toHaveText('AI 100');
  await expect(badge(page, id(2))).toHaveText(/^手绘 \d+$/);

  const opt = await options(ext);
  await rpc(opt, 'setOverride', ['101'], 'human');
  expect(await rpc(opt, 'importList', { target: 'ai', text: '@synth_human' })).toMatchObject({ added: 1 });
  await opt.locator('nav').getByText('诊断').click();
  const section = opt.locator('section').filter({ has: opt.getByRole('heading', { name: '误判统计' }) }).last();
  await section.getByRole('button', { name: '开始统计' }).click();
  const total = section.getByText('计入人数', { exact: true }).locator('..');
  await expect(total.getByText('1', { exact: true })).toBeVisible();
  await expect(section.getByRole('heading', { name: '五项重点判错' })).toBeVisible();
  await expect(section.getByText('样本不足 20 人')).toHaveCount(5);
  await expect(section.getByRole('heading', { name: '7×7 分类对照表' })).toBeVisible();
  const matrix = section.getByRole('table').filter({ has: opt.getByRole('rowheader') });
  await expect(matrix.getByRole('cell')).toHaveCount(49);

  await section.getByRole('checkbox', { name: '计入导入名单' }).check();
  await expect(total.getByText('2', { exact: true })).toBeVisible();
  const row = section.getByRole('button', { name: '查看 @synth_human 详情' });
  await row.focus();
  await expect(row).toBeFocused();
  await opt.keyboard.press('Enter');
  await expect(opt.getByRole('dialog')).toContainText('@synth_human');
  await opt.keyboard.press('Escape');
  await expect(opt.getByRole('dialog')).toHaveCount(0);

  const downloading = opt.waitForEvent('download');
  await section.getByRole('button', { name: '导出匿名统计' }).click();
  const download = await downloading;
  const raw = await readFile(await download.path(), 'utf8');
  const data = JSON.parse(raw);
  expect(data.includeImported).toBe(true);
  expect(data.samples).toHaveLength(2);
  expect(data.samples).toEqual(expect.arrayContaining([
    expect.objectContaining({ manual: 'human', auto: 'ai' }),
    expect.objectContaining({ manual: 'ai', auto: 'human' }),
  ]));
  for (const value of ['synth_ai', 'synth_human', 'AIイラストを投稿しています', 'イラストを描いています。AI学習禁止 skeb.jp/@example']) {
    expect(raw).not.toContain(value);
  }
});
