import { api } from '@/app/api';
import type { AppApi } from '@/app/api';

let mockPromise: Promise<AppApi> | null = null;

export function isExtensionRuntime(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);
}

function getMockApi(): Promise<AppApi> {
  if (!mockPromise) {
    mockPromise = import('./mock').then((m) => m.mockApi);
  }
  return mockPromise;
}

/**
 * Unified UI API client.
 * In the extension runtime, calls `api` from `@/app/api` directly.
 * Outside the extension (plain web preview), dynamically imports `./mock` in a separate chunk.
 */
export const uiApi: AppApi = new Proxy({} as AppApi, {
  get(_target, prop: string) {
    return async (...args: unknown[]) => {
      if (isExtensionRuntime()) {
        const fn = api[prop as keyof AppApi] as (...a: unknown[]) => Promise<unknown>;
        return fn(...args);
      }
      const mock = await getMockApi();
      const fn = mock[prop as keyof AppApi] as (...a: unknown[]) => Promise<unknown>;
      return fn(...args);
    };
  },
});
