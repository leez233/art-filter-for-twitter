import { describe, expect, it } from 'vitest';
import { validateBaseUrl, wireOf } from '@/ai';
import { go, good, KEY, setup } from './helpers';

const answer = JSON.stringify(good);
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });

describe('接口格式', () => {
  it.each([
    ['https://api.openai.com/v1', 'chat'], ['https://api.anthropic.com/v1', 'anthropic'], ['https://relay.example.com/v1/messages', 'anthropic'], ['https://relay.example.com/v1/responses', 'responses'],
    ['https://generativelanguage.googleapis.com/v1beta', 'gemini'], ['https://generativelanguage.googleapis.com/v1beta/openai', 'chat'], ['https://relay.example.com', 'chat'], ['乱写', 'chat'],
  ])('自动识别 %s', (baseUrl, wire) => expect(wireOf({ baseUrl })).toBe(wire));
  it('手动选的优先', () => expect(wireOf({ baseUrl: 'https://relay.example.com/v1', apiFormat: 'anthropic' })).toBe('anthropic'));
  it.each([['https://a.example.com/v1/messages', 'https://a.example.com/v1'], ['https://a.example.com/v1/responses/', 'https://a.example.com/v1'], ['https://generativelanguage.googleapis.com', 'https://generativelanguage.googleapis.com/v1beta'], ['https://generativelanguage.googleapis.com/v1beta/models/x:generateContent', 'https://generativelanguage.googleapis.com/v1beta']])('整理地址 %s', (a, b) => expect(validateBaseUrl(a)).toMatchObject({ ok: true, url: b }));

  it('OpenAI Responses', async () => {
    const x = setup({ baseUrl: 'https://api.openai.com/v1', apiFormat: 'responses', structuredOutput: true });
    await x.svc.setKey('p1', KEY);
    x.fetch.mockImplementation(async () => json({ status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: answer }] }], usage: { input_tokens: 2000, output_tokens: 80, input_tokens_details: { cached_tokens: 1536 } } }));
    await go(x);
    expect(x.fetch.mock.calls[0]![0]).toBe('https://api.openai.com/v1/responses');
    expect(x.fetch.mock.calls[0]![1]!.headers).toMatchObject({ authorization: `Bearer ${KEY}` });
    expect(x.body()).toMatchObject({ store: false, prompt_cache_key: 'x-art-filter', input: [{ role: 'user', content: [{ type: 'input_text' }] }], text: { format: { type: 'json_schema', strict: true } } });
    expect(x.body()).not.toHaveProperty('messages');
    expect(x.onResult).toHaveBeenCalledOnce();
    expect((await x.svc.usage(1))[0]).toMatchObject({ promptTokens: 2000, cachedTokens: 1536, completionTokens: 80 });
  });
  it('Gemini 原生：思考内容不当成回答', async () => {
    const x = setup({ baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'models/gem-x', structuredOutput: true });
    await x.svc.setKey('p1', KEY);
    x.fetch.mockImplementation(async () => json({ candidates: [{ content: { parts: [{ text: '想一想 {', thought: true }, { text: answer }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1500, candidatesTokenCount: 60, thoughtsTokenCount: 40, cachedContentTokenCount: 1000 } }));
    await go(x);
    expect(x.fetch.mock.calls[0]![0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/gem-x:generateContent');
    expect(x.fetch.mock.calls[0]![1]!.headers).toMatchObject({ 'x-goog-api-key': KEY });
    expect(x.fetch.mock.calls[0]![1]!.headers).not.toHaveProperty('authorization');
    expect(x.body()).toMatchObject({ systemInstruction: { parts: [{}] }, generationConfig: { responseMimeType: 'application/json' } });
    expect(x.onResult).toHaveBeenCalledOnce();
    expect((await x.svc.usage(1))[0]).toMatchObject({ promptTokens: 1500, cachedTokens: 1000, completionTokens: 100 });
  });
  it('Claude 格式的中转站：不认缓存标记时去掉再试，图片转成原生写法', async () => {
    const x = setup({ baseUrl: 'https://relay.example.com/v1/messages' });
    await x.svc.setKey('p1', KEY);
    x.fetch.mockImplementationOnce(async () => json({ error: { message: 'system.0.cache_control: Extra inputs are not permitted' } }, 400));
    x.fetch.mockImplementation(async () => json({ content: [{ type: 'text', text: answer }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } }));
    await go(x);
    expect(x.fetch).toHaveBeenCalledTimes(2);
    expect(x.body(0).system[0]).toHaveProperty('cache_control'); expect(x.body(1).system[0]).not.toHaveProperty('cache_control');
    expect(x.fetch.mock.calls[0]![1]!.headers).toMatchObject({ 'x-api-key': KEY, authorization: `Bearer ${KEY}` });
    expect(x.onResult).toHaveBeenCalledOnce();
  });
  it.each([
    ['responses', { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: '不' }] }] }], ['anthropic', { content: [], stop_reason: 'refusal' }],
    ['gemini', { promptFeedback: { blockReason: 'SAFETY' } }], ['chat', { choices: [{ message: { content: null, refusal: '不' } }] }],
  ] as const)('拒答：%s', async (apiFormat, body) => {
    const x = setup({ apiFormat, retries: 0 });
    x.fetch.mockImplementation(async () => json(body));
    await go(x);
    expect((await x.svc.listTasks())[0]).toMatchObject({ status: 'failed', error: '模型拒绝回答' });
  });
});
