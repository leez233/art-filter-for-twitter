import { CONTENT_METHODS, type ApiMethod } from '@/app/api';
import { createService } from '@/background/service';
import { db } from '@/db/schema';
import type { PageRequest } from '@/page/protocol';

type Rpc = { type: 'rpc'; method: ApiMethod; args: unknown[]; viewer?: string | null };

export default defineBackground({
  type: 'module',
  main() {
    // 设置和密钥只给扩展自己的页面读，X 页面里的脚本读不到
    void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
    const service = createService(db);

    chrome.runtime.onMessage.addListener((msg: PageRequest | Rpc, sender, reply) => {
      if (sender.id !== chrome.runtime.id) return;
      const own = sender.url?.startsWith(chrome.runtime.getURL('')) ?? false;
      const run = async () => {
        if (msg.type !== 'rpc') return service.onPage(msg, sender.tab?.id);
        if (own) return service.onRpc(msg.method, msg.args, 'global');
        if (!(CONTENT_METHODS as readonly string[]).includes(msg.method)) throw new Error('页面脚本不能执行这个操作');
        return service.onRpc(msg.method, msg.args, (await service.rememberViewer(msg.viewer)) ?? 'global', sender.tab);
      };
      run().then(
        (value) => reply(msg.type === 'rpc' ? { ok: true, value } : value),
        (e: unknown) => { const error = e instanceof Error ? e.message : '出错了'; reply(msg.type === 'rpc' ? { ok: false, error } : null); },
      );
      return true;
    });
    chrome.alarms.onAlarm.addListener((a) => void service.onAlarm(a.name));
    chrome.tabs.onRemoved.addListener((id) => service.onTabClosed(id));
    void service.start();
  },
});
