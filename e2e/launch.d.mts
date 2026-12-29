import type { BrowserContext, LaunchOptions } from '@playwright/test';
export function launch(o?: { channel?: 'chrome' | 'msedge'; dir?: string } & LaunchOptions): Promise<{ context: BrowserContext; id: string }>;
