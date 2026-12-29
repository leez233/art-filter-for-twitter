import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  publicDir: 'public',
  outDir: 'dist',
  modules: ['@wxt-dev/module-react'],
  vite: () => ({ plugins: [tailwindcss()] }),
  webExt: { disabled: true },
  manifestVersion: 3,
  manifest: {
    name: 'Art Filter for Twitter',
    description: '在本机识别并标记 X 上用生成式 AI 作画的创作者。默认只标记，数据存在本机；开启 AI 接口后，才会把你选的内容发到你填的地址。',
    // unlimitedStorage: 长期行为数据；alarms: Service Worker 休眠后继续处理队列
    permissions: ['storage', 'alarms', 'unlimitedStorage'],
    // 只有用户保存 AI 接口时，才针对那个域名单独申请
    optional_host_permissions: ['https://*/*', 'http://localhost/*', 'http://127.0.0.1/*'],
    action: { default_title: 'Art Filter for Twitter' },
    minimum_chrome_version: '111',
  },
});
