import { describe, expect, it } from 'vitest';
import { PROVIDERS, providerProfile } from '@/core/providers';
import { aiProfileSchema } from '@/core/settings';
import { validateBaseUrl } from '@/ai';
import type { AiTaskRecord } from '@/db/schema';
import { dossier, failWith, good, hang, KEY, photo, reply, setup, T0, tweet, verdict } from './helpers';

const only = async (x: ReturnType<typeof setup>) => (await x.svc.listTasks())[0]!;
const go = async (x: ReturnType<typeof setup>) => {
  await x.svc.enqueue('9001', 'text', { auto: false });
  await x.svc.run();
};

describe('请求', () => {
  it('成功', async () => {
    const x = setup();
    await x.svc.setKey('p1', KEY);
    await go(x);
    const [url, init] = x.fetch.mock.calls[0]!;
    expect(url).toBe('https://api.example.com/v1/chat/completions');
    expect(init).toMatchObject({ redirect: 'error', credentials: 'omit', headers: { authorization: `Bearer ${KEY}` } });
    expect(x.body()).toMatchObject({ model: 'm1', max_tokens: 1200, temperature: 0.1 });
    expect(x.body().response_format).toBeUndefined();
    expect(x.onResult).toHaveBeenCalledExactlyOnceWith('9001', expect.objectContaining({ classification: 'suspected_ai', aiScore: 60, usedVision: false, model: 'm1', at: T0 }));
    expect(await only(x)).toMatchObject({ status: 'done', attempts: 1, error: null });
    expect(await x.svc.usage(7)).toEqual([{ day: '2026-06-15', profileId: 'p1', requests: 1, promptTokens: 100, completionTokens: 20, cachedTokens: 0, errors: 0 }]);
    expect(await x.svc.today()).toEqual({ requests: 1, tokens: 120, limit: 50 });
    expect(await x.svc.nextWakeAt()).toBeNull();
  });

  it('Claude Haiku 预设：不传温度，带浏览器直连声明；别家不带', async () => {
    const { id: _i, ...preset } = providerProfile('claude', 'p1')!;
    const x = setup(preset);
    await x.svc.setKey('p1', KEY);
    x.fetch.mockImplementation(async () => new Response(JSON.stringify({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(good) }], stop_reason: 'end_turn', usage: { input_tokens: 300, cache_creation_input_tokens: 0, cache_read_input_tokens: 2700, output_tokens: 90 } })));
    await go(x);
    const [url, init] = x.fetch.mock.calls[0]!;
    // 原生接口：兼容接口不支持提示词缓存
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init!.headers).toMatchObject({ 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true', 'x-api-key': KEY });
    expect(init!.headers).not.toHaveProperty('authorization');
    expect(x.body()).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 4000, output_config: { format: { type: 'json_schema' } }, system: [{ type: 'text', cache_control: { type: 'ephemeral' } }], messages: [{ role: 'user' }] });
    expect(x.body()).not.toHaveProperty('temperature');
    expect(x.onResult).toHaveBeenCalledOnce();
    expect((await x.svc.usage(1))[0]).toMatchObject({ promptTokens: 3000, cachedTokens: 2700, completionTokens: 90 });
    const y = setup(); await go(y);
    expect(y.fetch.mock.calls[0]![1]!.headers).not.toHaveProperty('anthropic-dangerous-direct-browser-access');
  });

  it('缓存：每个人的固定说明逐字相同，人的资料只在最后；别家的命中数也记下', async () => {
    const x = setup();
    x.dossiers.set('2', dossier('2', { tweets: [tweet('9', '别的内容')] }));
    let i = 0;
    x.fetch.mockImplementation(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(good) } }], usage: { prompt_tokens: 1000, completion_tokens: 50, ...(i++ ? { prompt_cache_hit_tokens: 700 } : { prompt_tokens_details: { cached_tokens: 600 } }) } })));
    await go(x);
    await x.svc.enqueue('2', 'text', { auto: false }); await x.svc.run();
    expect(x.body(0).messages[0]).toEqual(x.body(1).messages[0]);
    expect(x.body(0).messages[1]).not.toEqual(x.body(1).messages[1]);
    expect((await x.svc.usage(1))[0]).toMatchObject({ promptTokens: 2000, cachedTokens: 1300 });
  });

  it.each(PROVIDERS.map((p) => p.id))('服务商预设有效：%s', (id) => {
    const p = providerProfile(id, 'x')!;
    expect(aiProfileSchema.safeParse(p).success).toBe(true);
    expect(validateBaseUrl(p.baseUrl).ok).toBe(true);
    expect(p.temperature).toBeNull();
  });

  it('没有密钥也能用', async () => {
    const x = setup({ baseUrl: 'http://localhost:11434' });
    await go(x);
    expect(x.fetch.mock.calls[0]![1]!.headers).not.toHaveProperty('authorization');
    expect((await only(x)).status).toBe('done');
  });

  it('格式不对：失败，不产生结论', async () => {
    const x = setup();
    x.fetch.mockImplementation(async () => reply('这个画师是 AI'));
    await go(x);
    expect(await only(x)).toMatchObject({ status: 'failed', attempts: 1, error: '模型没有按要求的格式回答' });
    expect(x.onResult).not.toHaveBeenCalled();
    expect(await x.db.ai_cache.count()).toBe(0);
  });

  it('429 按 Retry-After 等待后重试', async () => {
    const x = setup();
    x.fetch.mockResolvedValueOnce(failWith(429, 'slow down', { 'retry-after': '90' }));
    await go(x);
    expect(await only(x)).toMatchObject({ status: 'queued', attempts: 1 });
    expect(await x.svc.nextWakeAt()).toBe(T0 + 90_000);
    x.clock.t += 80_000;
    await x.svc.run();
    expect(x.fetch).toHaveBeenCalledTimes(1);
    x.clock.t += 10_000;
    await x.svc.run();
    expect(await only(x)).toMatchObject({ status: 'done', attempts: 2 });
  });

  it('服务器一直出错：重试用完后失败', async () => {
    const x = setup({ retries: 2 });
    x.fetch.mockImplementation(async () => failWith(502, 'bad gateway'));
    await go(x);
    for (let i = 0; i < 5; i++) {
      x.clock.t += 60_000;
      await x.svc.run();
    }
    expect(x.fetch).toHaveBeenCalledTimes(3);
    expect(await only(x)).toMatchObject({ status: 'failed', attempts: 3 });
    expect(x.onResult).not.toHaveBeenCalled();
  });

  it('超时', async () => {
    const x = setup({ timeoutSec: 0.02, retries: 0 });
    x.fetch.mockImplementation(hang);
    await go(x);
    expect(await only(x)).toMatchObject({ status: 'failed', error: expect.stringContaining('超时') });
    expect(x.onResult).not.toHaveBeenCalled();
  });

  it('401 暂停该配置，重启后仍暂停，重填密钥后恢复', async () => {
    const x = setup({ concurrency: 1 });
    x.dossiers.set('9002', dossier('9002'));
    await x.svc.setKey('p1', KEY);
    let release = () => {};
    const both = new Promise<void>((r) => (release = r));
    x.fetch.mockImplementation(async () => {
      await both;
      return failWith(401, `Incorrect API key: ${KEY}`);
    });
    await x.svc.enqueue('9001', 'text', { auto: false });
    x.clock.t += 1;
    await x.svc.enqueue('9002', 'text', { auto: false });
    release();
    await x.svc.run();
    expect(x.fetch).toHaveBeenCalledTimes(1);
    const tasks = await x.svc.listTasks();
    expect(tasks.find((t) => t.userId === '9001')).toMatchObject({ status: 'failed', error: expect.stringContaining('密钥无效') });
    expect(tasks.find((t) => t.userId === '9002')).toMatchObject({ status: 'queued', error: expect.stringContaining('已暂停') });
    expect(JSON.stringify(tasks)).not.toContain('SECRET');
    expect(await x.svc.nextWakeAt()).toBeNull();
    await x.make().run();
    expect(x.fetch).toHaveBeenCalledTimes(1);
    x.fetch.mockResolvedValue(reply(JSON.stringify(good)));
    await x.svc.setKey('p1', `${KEY}x`);
    await x.svc.run();
    expect((await x.svc.listTasks()).find((t) => t.userId === '9002')!.status).toBe('done');
  });

  it('不支持的参数逐个去掉，并记住', async () => {
    const x = setup({ structuredOutput: true });
    x.fetch.mockImplementation(async (_u, init) => {
      const b = JSON.parse(init!.body as string);
      if (b.max_tokens) return failWith(400, "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead.");
      if (b.temperature !== undefined) return failWith(400, "Unsupported value: 'temperature' does not support 0.1");
      if (b.response_format) return failWith(400, 'This response_format type is unavailable now');
      return reply(JSON.stringify(good));
    });
    await go(x);
    expect(x.body(0).response_format.type).toBe('json_schema');
    expect(x.fetch).toHaveBeenCalledTimes(4);
    expect(x.body(3)).toMatchObject({ max_completion_tokens: 1200 });
    expect((await only(x)).status).toBe('done');
    expect((await x.svc.usage(1))[0]).toMatchObject({ requests: 4, errors: 3 });
    x.dossiers.set('9002', dossier('9002'));
    await x.svc.enqueue('9002', 'text', { auto: false });
    await x.svc.run();
    expect(x.fetch).toHaveBeenCalledTimes(5);
  });

  it('自定义路径 404 时改试 /v1', async () => {
    const x = setup({ baseUrl: 'https://relay.example.com/api' });
    x.fetch.mockImplementation(async (u) => (u.includes('/api/v1/') ? reply(JSON.stringify(good)) : failWith(404, 'nope')));
    await go(x);
    expect((await only(x)).status).toBe('done');
  });
});

describe('去重与缓存', () => {
  it('同一人同类任务只排一个', async () => {
    const x = setup();
    const all = await Promise.all([1, 2, 3].map(() => x.svc.enqueue('9001', 'text', { auto: false })));
    expect(new Set(all.map((t) => t.id)).size).toBe(1);
    await x.svc.run();
    expect(x.fetch).toHaveBeenCalledTimes(1);
  });

  it('命中缓存；换模型、提示词或过期后失效', async () => {
    const x = setup();
    await go(x);
    x.dossiers.get('9001')!.user.followers = 1005;
    await go(x);
    expect(x.fetch).toHaveBeenCalledTimes(1);
    expect(x.onResult).toHaveBeenCalledTimes(2);
    x.settings.ai.profiles[0]!.model = 'm2';
    await go(x);
    expect(x.fetch).toHaveBeenCalledTimes(2);
    x.settings.ai.profiles[0]!.systemPrompt = '更严格一些';
    await go(x);
    expect(x.fetch).toHaveBeenCalledTimes(3);
    x.clock.t += 31 * 864e5;
    await go(x);
    expect(x.fetch).toHaveBeenCalledTimes(4);
  });
});

describe('额度、重启、取消', () => {
  it('次数用完排到第二天，重试也计数', async () => {
    const x = setup({ dailyRequests: 1 });
    x.fetch.mockResolvedValueOnce(failWith(500, 'oops'));
    await go(x);
    x.clock.t += 60_000;
    await x.svc.run();
    expect(x.fetch).toHaveBeenCalledTimes(1);
    expect(await only(x)).toMatchObject({ status: 'queued', attempts: 1, error: expect.stringContaining('到了你在插件里设的每日上限') });
    expect(await x.svc.nextWakeAt()).toBe(new Date(2026, 5, 16).getTime());
    x.clock.t = new Date(2026, 5, 16, 0, 1).getTime();
    await x.svc.run();
    expect((await only(x)).status).toBe('done');
  });

  it('降级途中额度用完：退回队列且不算尝试', async () => {
    const x = setup({ dailyRequests: 1 });
    x.fetch.mockResolvedValue(failWith(400, 'temperature is not supported'));
    await go(x);
    expect(x.fetch).toHaveBeenCalledTimes(1);
    expect(await only(x)).toMatchObject({ status: 'queued', attempts: 0 });
  });

  it('Token 用完；0 表示不限', async () => {
    const x = setup({ dailyTokens: 100, dailyRequests: 0 }, { resultDays: 0 });
    await go(x);
    await go(x);
    expect(x.fetch).toHaveBeenCalledTimes(1);
    x.settings.ai.profiles[0]!.dailyTokens = 0;
    await x.svc.run();
    expect(x.fetch).toHaveBeenCalledTimes(2);
  });

  it('worker 重启后接着处理，次数累计', async () => {
    const x = setup({ retries: 1 });
    const task: AiTaskRecord = {
      id: 't1', userId: '9001', handle: null, kind: 'text', status: 'running', attempts: 1, error: null, createdAt: T0 - 1000, updatedAt: T0 - 1000,
      dedupeKey: 'k', profileId: 'p1', priority: 0, notBefore: 0, auto: false,
    };
    await x.db.ai_tasks.bulkAdd([task, { ...task, id: 't2', userId: '9002', attempts: 2 }]);
    expect(await x.svc.nextWakeAt()).toBe(T0 + 60_000);
    await x.svc.run();
    expect(await x.db.ai_tasks.get('t1')).toMatchObject({ status: 'done', attempts: 2 });
    expect(await x.db.ai_tasks.get('t2')).toMatchObject({ status: 'failed' });
  });

  it('取消会中止请求，不写结果', async () => {
    const x = setup();
    x.fetch.mockImplementation(hang);
    const t = await x.svc.enqueue('9001', 'text', { auto: false });
    while (!x.fetch.mock.calls.length) await new Promise((r) => setTimeout(r, 1));
    expect(await x.svc.cancel([t.id])).toBe(1);
    await x.svc.run();
    expect(x.fetch.mock.calls[0]![1]!.signal!.aborted).toBe(true);
    expect(await only(x)).toMatchObject({ status: 'cancelled' });
    expect(x.onResult).not.toHaveBeenCalled();
  });

  it('并发上限', async () => {
    const x = setup({ concurrency: 2 });
    let now = 0;
    let max = 0;
    x.fetch.mockImplementation(async () => {
      max = Math.max(max, ++now);
      await new Promise((r) => setTimeout(r, 5));
      now--;
      return reply(JSON.stringify(good));
    });
    for (let i = 1; i <= 6; i++) {
      x.dossiers.set(`${i}`, dossier(`${i}`));
      await x.svc.enqueue(`${i}`, 'text', { auto: false });
    }
    await x.svc.run();
    expect(max).toBe(2);
    expect(x.onResult).toHaveBeenCalledTimes(6);
  });
});

describe('密钥', () => {
  it('按设置存放、搬移、删除', async () => {
    const x = setup();
    await x.svc.setKey('p1', ` ${KEY}\n`);
    expect(JSON.stringify(x.storage.session.data)).toContain(KEY);
    expect(x.storage.local.data).toEqual({});
    x.settings.ai.profiles[0]!.keyStorage = 'local';
    await x.svc.syncKeys();
    expect(JSON.stringify(x.storage.local.data)).toContain(KEY);
    expect(x.storage.session.data).toEqual({});
    expect(await x.svc.hasKey('p1')).toBe(true);
    x.settings.ai.profiles = [];
    await x.svc.syncKeys();
    expect(x.storage.local.data).toEqual({});
    expect(await x.svc.hasKey('p1')).toBe(false);
  });
  it('域名变了不发送密钥', async () => {
    const x = setup();
    await x.svc.setKey('p1', KEY);
    x.settings.ai.profiles[0]!.baseUrl = 'https://evil.example.com';
    expect(await x.svc.hasKey('p1')).toBe(false);
    await go(x);
    expect(x.fetch).not.toHaveBeenCalled();
    expect(await only(x)).toMatchObject({ status: 'failed', error: expect.stringContaining('重新填写密钥') });
  });
  it('测试连接、列模型的报错不含密钥', async () => {
    const x = setup();
    await x.svc.setKey('p1', KEY);
    x.fetch.mockImplementation(async () => new Response(`invalid ${KEY}`, { status: 403 }));
    const r = await x.svc.testProfile('p1');
    expect(r.ok).toBe(false);
    expect(r.message).toContain('没有权限');
    expect(r.message).not.toContain('SECRET');
    await expect(x.svc.listModels('p1')).rejects.toThrow(/^(?!.*SECRET)/);
    x.fetch.mockImplementation(async () => { throw new TypeError(`bad header ${KEY}`); });
    expect((await x.svc.testProfile('p1')).message).not.toContain('SECRET');
    x.fetch.mockImplementation(async (u) => (u.endsWith('/models') ? new Response(JSON.stringify({ data: [{ id: 'b' }, { id: 'a' }] })) : reply(JSON.stringify(good))));
    expect(await x.svc.listModels('p1')).toEqual(['a', 'b']);
    expect((await x.svc.testProfile('p1')).ok).toBe(true);
  });
});

describe('自动分析', () => {
  it('正在看的人先分析，其余刚看到的在前', async () => {
    const x = setup({ concurrency: 1 }, { mode: 'all' });
    x.fetch.mockImplementation(async () => { await new Promise((r) => setTimeout(r, 40)); return reply(JSON.stringify(good)); });
    for (const id of ['1', '2', '3', '4']) { x.clock.t++; x.dossiers.set(id, dossier(id)); await x.svc.maybeEnqueue(verdict({ userId: id }), x.dossiers.get(id)!); }
    await x.svc.maybeEnqueue(verdict({ userId: '4' }), x.dossiers.get('4')!, 8);
    await x.svc.run();
    expect(x.onResult.mock.calls.map(([id]) => id)).toEqual(['4', '3', '2', '1']);
  });
  it('成功、失败后都通知页面撤下“分析中”', async () => {
    for (const status of [200, 400]) {
      const x = setup();
      if (status !== 200) x.fetch.mockImplementation(async () => new Response('bad', { status }));
      await go(x);
      expect(x.onSettled).toHaveBeenCalledWith('9001');
    }
  });
  const settle = async (x: ReturnType<typeof setup>, v = verdict(), d = x.dossiers.get('9001')!) => {
    await x.svc.maybeEnqueue(v, d);
    await x.svc.run();
    return x.fetch.mock.calls.length;
  };
  it('按模式决定', async () => {
    expect(await settle(setup({}, { mode: 'off' }))).toBe(0);
    expect(await settle(setup({}, { mode: 'manual' }))).toBe(0);
    expect(await settle(setup({}, { mode: 'uncertain' }))).toBe(1);
    expect(await settle(setup({}, { mode: 'uncertain' }), verdict({ classification: 'unknown' }))).toBe(0);
    const ev = [{ code: 'x', side: 'ai' as const, strength: 'weak' as const, weight: 5, source: 'bio' as const, detail: '', at: null }];
    expect(await settle(setup({}, { mode: 'uncertain' }), verdict({ classification: 'unknown', evidence: ev }))).toBe(1);
    const topic = [{ code: 'bio.ai.topic', side: 'context' as const, strength: 'weak' as const, weight: 0, source: 'bio' as const, detail: '', at: null }];
    expect(await settle(setup({}, { mode: 'uncertain' }), verdict({ classification: 'unknown', evidence: topic }))).toBe(1);
    expect(await settle(setup({}, { mode: 'uncertain' }), verdict({ classification: 'human' }))).toBe(0);
    expect(await settle(setup({}, { mode: 'all' }), verdict({ classification: 'human' }))).toBe(1);
    expect(await settle(setup({}, { mode: 'all' }), verdict({ by: 'user' }))).toBe(0);
  });
  it('反复触发不会反复花钱', async () => {
    const x = setup({}, { mode: 'all', resultDays: 0 });
    await settle(x);
    x.dossiers.get('9001')!.tweets.push(tweet('2', '又一条'));
    expect(await settle(x)).toBe(1);
    x.clock.t += 25 * 36e5;
    expect(await settle(x)).toBe(2);
  });
  it('资料多出一倍以上，当天就自动再分析；失败的不提前重试', async () => {
    const x = setup({}, { mode: 'all', resultDays: 0 });
    const d = x.dossiers.get('9001')!;
    const fill = (n: number) => { d.tweets = Array.from({ length: n }, (_, i) => tweet(String(1000 + i), `图 ${i}`)); };
    fill(20);
    expect(await settle(x)).toBe(1);
    fill(34);
    expect(await settle(x)).toBe(1);
    fill(40);
    expect(await settle(x)).toBe(2);
    expect(await settle(x)).toBe(2);
    fill(79);
    expect(await settle(x)).toBe(2);
    const y = setup({ retries: 0 }, { mode: 'all' });
    y.fetch.mockImplementation(async () => new Response('bad', { status: 400 }));
    await settle(y);
    const n = y.fetch.mock.calls.length;
    y.dossiers.get('9001')!.tweets = d.tweets;
    expect(await settle(y)).toBe(n);
  });
  it('正在看的未知画师，没有 AI 迹象也分析', async () => {
    const x = setup({}, { mode: 'uncertain' });
    await x.svc.maybeEnqueue(verdict({ classification: 'unknown' }), x.dossiers.get('9001')!, 8);
    await x.svc.run();
    expect(x.fetch).toHaveBeenCalledTimes(1);
  });
  it('看图要同时满足三个条件', async () => {
    const vision = { mode: 'uncertain' as const, imageAuto: true, textProfileId: null, visionProfileId: 'p1' };
    const model = { classification: 'suspected_ai' as const, aiScore: 50, humanScore: 0, evidence: [], counterEvidence: [], missingInformation: [], requiresVisualReview: true, usedVision: false, model: 'm', at: T0 };
    const d = dossier('9001', { model, tweets: [tweet('1', 'a', { media: [photo('A')] })] });
    const send = { bio: true, tweets: true, stats: true, images: true, identity: false };
    const mk = (s: typeof send) => {
      const x = setup({ vision: true }, { ...vision, send: s });
      x.dossiers.set('9001', d);
      x.fetch.mockImplementation(async (u) => (u.startsWith('https://pbs.twimg.com/') ? new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } }) : reply(JSON.stringify(good))));
      return x;
    };
    expect(await settle(mk({ ...send, images: false }), verdict(), d)).toBe(0);
    // 只在深入分析和手动时发图：自动分析不发，手动照发
    const manual = mk(send); manual.settings.ai.imageAuto = false;
    expect(await settle(manual, verdict(), d)).toBe(0);
    await manual.svc.enqueue('9001', 'vision', { auto: false }); await manual.svc.run();
    expect(manual.onResult.mock.calls[0]![1].usedVision).toBe(true);
    expect(await settle(mk(send), verdict(), { ...d, model: { ...model, requiresVisualReview: false } })).toBe(0);
    const x = mk(send);
    expect(await settle(x, verdict(), d)).toBe(2);
    expect(x.fetch.mock.calls[0]).toMatchObject(['https://pbs.twimg.com/media/A.jpg?name=small', { credentials: 'omit' }]);
    expect(x.body(1).messages[1].content[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AQID' } });
    expect(x.onResult.mock.calls[0]![1].usedVision).toBe(true);
  });
  it('关闭 AI 后清掉队列，不再发送', async () => {
    const x = setup();
    x.fetch.mockResolvedValue(failWith(500, 'x'));
    await go(x);
    x.settings.ai.mode = 'off';
    x.clock.t += 60_000;
    await x.svc.run();
    expect((await only(x)).status).toBe('cancelled');
    expect(x.fetch).toHaveBeenCalledTimes(1);
  });
});

describe('批量分析', () => {
  it('没变化的沿用旧结果；强制时重新请求，且只请求一次', async () => {
    const x = setup();
    expect(await x.svc.enqueueMany(['9001'], 'text', false)).toEqual({ queued: 1, reused: 0, skipped: 0 });
    await x.svc.run();
    expect(x.fetch).toHaveBeenCalledTimes(1);
    expect(await x.svc.enqueueMany(['9001'], 'text', false)).toEqual({ queued: 0, reused: 1, skipped: 0 });
    await x.svc.run();
    expect(x.fetch).toHaveBeenCalledTimes(1);
    expect(await x.svc.enqueueMany(['9001'], 'text', true)).toEqual({ queued: 1, reused: 0, skipped: 0 });
    await x.svc.run();
    expect(x.fetch).toHaveBeenCalledTimes(2);
    // 拿到结果后标记已清除：后台中断重跑会用刚存下的结果
    expect((await x.db.ai_tasks.toArray()).some((t) => t.force)).toBe(false);
  });
  it('没开启 AI 时直接说明原因', async () => {
    const x = setup({}, { mode: 'off' });
    expect(await x.svc.profileFor('text')).toBe('AI 分析没有开启');
    await expect(x.svc.enqueueMany(['9001'], 'text', false)).rejects.toThrow('没有开启');
  });
});
