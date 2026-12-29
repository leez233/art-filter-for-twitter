import type { Action, Settings } from '@/core/settings';
import type { Classification, EvidenceSource, Verdict } from '@/core/types';
import { en } from './locales/en';
import { ja } from './locales/ja';
import { zhCN } from './locales/zh-CN';
import type { Messages } from './locales/zh-CN';

export type Lang = Settings['language'];

type DeepString<T> = {
  [K in keyof T]: T[K] extends string ? string : DeepString<T[K]>;
};

export type LocaleDict = DeepString<Messages>;

const DICTS: Record<Lang, LocaleDict> = {
  'zh-CN': zhCN,
  en,
  ja,
};

export function getMessages(lang: Lang): LocaleDict {
  return DICTS[lang] ?? zhCN;
}

/** Exported for reuse by content scripts as well as UI pages. Must not import React. */
export function classLabel(c: Classification, lang: Settings['language']): string {
  return getMessages(lang).classes[c];
}

export function actionLabel(a: Action, lang: Lang): string {
  return getMessages(lang).actions[a];
}

export function sourceLabel(s: EvidenceSource, lang: Lang): string {
  return getMessages(lang).sources[s];
}

export function verdictByLabel(by: Verdict['by'], lang: Lang): string {
  return getMessages(lang).verdictBy[by];
}

export function formatTemplate(template: string, vars: Record<string, string | number>): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replaceAll(`{${k}}`, String(v));
  }
  return out;
}
