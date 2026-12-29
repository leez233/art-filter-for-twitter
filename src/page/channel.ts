/**
 * MAIN 世界（能看到 X 的网络响应和 React 数据）与隔离世界（能联系扩展后台）之间的通道。
 * 事件详情只传 JSON 字符串。X 的页面脚本理论上能伪造这些事件，所以收到的一律按不可信数据处理，
 * 只能影响检测依据，触发不了设置修改、AI 调用或账号操作。
 */
import type { CaptureBatch } from '@/core/types';

export const EV = { batch: 'xaf:batch', ready: 'xaf:ready', hello: 'xaf:hello', need: 'xaf:need', config: 'xaf:config' } as const;

export interface Envelope {
  batch: CaptureBatch;
  parse: { ms: number; bytes: number; errors: number };
  /** 仅诊断模式：脱敏后的结构样本 */
  sample?: string;
}
export const emit = (name: string, data?: unknown) =>
  document.dispatchEvent(new CustomEvent(name, { detail: data === undefined ? '' : JSON.stringify(data) }));
export function listen<T>(name: string, fn: (data: T | null) => void) {
  document.addEventListener(name, (e) => {
    const raw = (e as CustomEvent<unknown>).detail;
    let data: T | null = null;
    if (typeof raw === 'string' && raw) { try { data = JSON.parse(raw) as T; } catch { return; } }
    fn(data);
  });
}
