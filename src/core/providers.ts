import { newAiProfile, type AiProfile } from './settings';

/**
 * 常见服务商的默认配置。地址按各家官方文档核对于 2026-12；Claude 默认填最便宜的 Haiku，也可以换成别的 Claude 模型；其他家的模型名更换频繁，不预填，由用户点“获取模型列表”选。
 * 温度一律留空：不少新模型不接受自定义温度。输出上限给到 4000，因为有的模型把思考也算进去。
 */
interface Provider extends Pick<AiProfile, 'name' | 'baseUrl'>, Partial<Pick<AiProfile, 'model' | 'vision' | 'structuredOutput' | 'timeoutSec' | 'concurrency' | 'dailyRequests'>> {
  id: string;
  /** 本机服务不需要密钥 */
  local?: boolean;
}
export const PROVIDERS: readonly Provider[] = [
  // 对话走 Claude 原生接口，兼容接口不支持提示词缓存
  { id: 'claude', name: 'Claude', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-haiku-5-5', vision: true, structuredOutput: true, concurrency: 6, dailyRequests: 1000 },
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', structuredOutput: true },
  { id: 'gemini', name: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com' },
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1' },
  { id: 'bailian', name: '阿里云百炼', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
  { id: 'siliconflow', name: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1' },
  { id: 'moonshot', name: 'Kimi（Moonshot）', baseUrl: 'https://api.moonshot.cn/v1' },
  { id: 'zhipu', name: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4' },
  { id: 'volcengine', name: '火山方舟（豆包）', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3' },
  { id: 'xai', name: 'xAI Grok', baseUrl: 'https://api.x.ai/v1' },
  { id: 'mistral', name: 'Mistral', baseUrl: 'https://api.mistral.ai/v1' },
  { id: 'groq', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1' },
  { id: 'ollama', name: 'Ollama', baseUrl: 'http://localhost:11434/v1', local: true, timeoutSec: 180, concurrency: 1 },
  { id: 'lmstudio', name: 'LM Studio', baseUrl: 'http://localhost:1234/v1', local: true, timeoutSec: 180, concurrency: 1 },
];
export function providerProfile(providerId: string, id: string): AiProfile | null {
  const p = PROVIDERS.find((x) => x.id === providerId);
  if (!p) return null;
  const { id: _i, local: _l, ...rest } = p;
  return { ...newAiProfile(id), temperature: null, maxTokens: 4000, timeoutSec: 60, ...rest };
}
