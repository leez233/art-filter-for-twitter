import type { PageStats, VerdictView } from '@/app/api';
import type { Settings } from '@/core/settings';
import type { Envelope } from './channel';

/** 发给页面脚本的设置不含任何 AI 接口信息 */
export type PageSettings = Omit<Settings, 'ai' | 'customRules' | 'ruleWeights'> & { aiMode: Settings['ai']['mode']; aiVision: boolean };

/** 多抓一些为什么停下：翻到底、够多了、没读到、被挡住、被关掉 */
export type CollectEnd = 'bottom' | 'limit' | 'empty' | 'covered' | 'closed' | 'error';

export type DeepStep = 'queue' | 'collect' | 'covered' | 'wait' | 'circle' | 'pixiv' | 'model' | 'done';

export type PageRequest =
  | { type: 'boot' }
  /** visiting：正在看谁的主页或推文 */
  | { type: 'ingest'; viewer: string | null; visiting: string | null; items: Envelope[] }
  /** 多抓一些的小窗口：报到和进度 */
  | { type: 'collect'; n: number; end: CollectEnd | null; hidden: boolean; /** X 报错了，正在等着重试 */ retrying?: boolean }
  /** 打开了某人的主页。X 用缓存显示时不会有新数据，所以要单独说一声 */
  | { type: 'visit'; handle: string }
  | { type: 'views'; viewer: string | null; handles: string[] };
export interface ViewsReply { views: VerdictView[] }

export type PageEvent =
  /** handles 为 null：全部重新取 */
  | { type: 'changed'; handles: string[] | null; settings: PageSettings | null }
  | { type: 'collect'; handle: string; n: number; end: CollectEnd | null }
  /** 深入分析的进度。pct 是按步骤和常见耗时估的，note 是结束时的说明 */
  | { type: 'deep'; handle: string; step: DeepStep; pct: number; note: string | null }
  /** 此人的记录被清空：正开着的主页重新加载 */
  | { type: 'reread'; handle: string }
  | { type: 'page-stats' };
export type StatsReply = PageStats;
