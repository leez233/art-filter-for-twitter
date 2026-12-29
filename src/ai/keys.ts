import type { AiProfile, Settings } from '@/core/settings';
import { AiError } from './errors';
import { validateBaseUrl } from './url';

/** chrome.storage.StorageArea 里用到的部分 */
export interface StorageLike {
  get(keys: string | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}
export interface AiStorage { session: StorageLike; local: StorageLike }

export const KEY_PREFIX = 'xaf-ai-key:';

/** origin：密钥只发给保存时的那个域名，防止导入的设置把它带去别处。null 表示保存时还没填地址，首次使用时绑定 */
interface Stored { key: string; origin: string | null }

const originOf = (p: AiProfile) => {
  const r = validateBaseUrl(p.baseUrl);
  return r.ok ? r.origin : null;
};
const parse = (v: unknown): Stored | null => {
  const o = v as Partial<Stored> | null | undefined;
  return o && typeof o.key === 'string' && o.key ? { key: o.key, origin: typeof o.origin === 'string' ? o.origin : null } : null;
};

export function createKeyStore(storage: AiStorage) {
  const name = (id: string) => KEY_PREFIX + id;

  /** 读取，同时把放错位置的旧副本搬过来或删掉 */
  async function load(p: AiProfile): Promise<Stored | null> {
    const want = storage[p.keyStorage];
    const other = storage[p.keyStorage === 'local' ? 'session' : 'local'];
    const n = name(p.id);
    const here = parse((await want.get(n))[n]);
    const there = parse((await other.get(n))[n]);
    if (there) {
      if (!here) await want.set({ [n]: there });
      await other.remove(n);
    }
    return here ?? there;
  }
  const mismatched = (s: Stored, p: AiProfile) => s.origin !== null && s.origin !== originOf(p);

  async function remove(id: string) {
    await Promise.all([storage.session.remove(name(id)), storage.local.remove(name(id))]);
  }

  return {
    async set(p: AiProfile, raw: string) {
      const key = raw.trim();
      if (!key) return remove(p.id);
      // 非 ASCII 会让 fetch 抛出带密钥原文的错误
      if (!/^[\x21-\x7e]+$/.test(key)) throw new Error('密钥里有空格、换行或非英文字符，请重新复制');
      await storage[p.keyStorage].set({ [name(p.id)]: { key, origin: originOf(p) } satisfies Stored });
      await storage[p.keyStorage === 'local' ? 'session' : 'local'].remove(name(p.id));
    },
    remove,
    async has(p: AiProfile) {
      const s = await load(p);
      return !!s && !mismatched(s, p);
    },
    /** 没存密钥返回 null（本地模型不需要） */
    async get(p: AiProfile): Promise<string | null> {
      const s = await load(p);
      if (!s) return null;
      if (mismatched(s, p)) throw new AiError('pause', '接口域名改过了。为防止密钥发给别的网站，请重新填写密钥');
      const origin = originOf(p);
      if (s.origin === null && origin) await storage[p.keyStorage].set({ [name(p.id)]: { key: s.key, origin } });
      return s.key;
    },
    /** 按当前设置搬移所有密钥，并删除已不存在的配置留下的密钥 */
    async sync(settings: Settings) {
      const ids = new Set(settings.ai.profiles.map((p) => p.id));
      for (const area of [storage.session, storage.local]) {
        const orphans = Object.keys(await area.get(null)).filter((k) => k.startsWith(KEY_PREFIX) && !ids.has(k.slice(KEY_PREFIX.length)));
        if (orphans.length) await area.remove(orphans);
      }
      // 域名改过的密钥留着不删：它不会被发出去，留着才能提示“请重新填写密钥”，改回原域名也能接着用
      for (const p of settings.ai.profiles) await load(p);
    },
  };
}
