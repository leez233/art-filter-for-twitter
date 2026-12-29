# Art Filter for Twitter

在 X（推特）时间线上标出用生成式 AI 作画的人，并说明理由。Chrome 和 Edge 扩展，数据全部存在你自己的浏览器里。

- 首次安装**只加标记，不隐藏任何内容**；折叠和隐藏要你自己开，随时能恢复。
- 平时不向 X 发送额外请求，只读网页本来就加载的数据。只有你点“多抓一些”或“深入分析”时，才会开小窗口替你翻对方的媒体页；深入分析还可能看对方的关注者。
- 不会自动关注、静音或屏蔽任何人；屏蔽只在你点按钮时，通过 X 自己的菜单执行。
- 不需要服务器，不配置 AI 也能用。可以接入自己的 AI 接口做辅助判断，默认关闭。

> [!WARNING]
> **判断会出错，真人画师也可能被标成 AI。** 规则按经验设定，还没有用真人画师样本测过误判率。结果只供你自己筛选时参考，请不要拿去公开指认或骚扰任何人。

> [!NOTE]
> “多抓一些”和“深入分析”会在小窗口里自动翻页，X 可能把这看成自动化操作，对账号有风险。是否使用由你决定，不要短时间内连续分析很多人。本项目与 X 公司无关。

## 安装

1. 在 [Releases](../../releases) 下载安装包：Edge 选 `-edge.zip`，Chrome 选 `-chrome.zip`，解压到一个固定的文件夹。没有安装包时，按下面的“开发”自己构建。
2. 打开 `edge://extensions` 或 `chrome://extensions`，打开"开发人员模式"。
3. 点"加载解压缩的扩展"，选择刚才解压的文件夹。
4. **刷新已经打开的 X 页面**。

更新时用新版文件替换这个文件夹里的内容，再在扩展页点"重新加载"，数据会保留。文件夹位置不要变。

## 使用

- 昵称旁出现 **AI / 疑似 AI / 混合 / 含 AI 图** 标记，点开看理由，也可以在那里改结论。你改过的永远优先。
- 工具栏图标：总开关、暂停一小时、本页统计。
- 设置页 →"处理策略"：看几天确认没有误判，再把"AI"改成折叠或隐藏。
- 设置页 →"黑白名单"：批量粘贴用户名或主页链接。没遇到过的人先排队，遇到后自动生效。
- 设置页 →"可信画师"：手绘证据扎实的画师会自动加入，也可以自己加。他们关注或转发过的人会得到手绘加分，并在"发现画师"里排得更前。

## 开发

需要 Node 22 以上。没有全局安装 pnpm 时，把 `pnpm` 换成 `npx pnpm`。

```
pnpm install
pnpm check        # 类型检查、单元测试、构建
pnpm build:edge
pnpm e2e          # 用本机 Chrome 测试；Edge：设置环境变量 BROWSER=edge
pnpm zip
```

构建结果在 `dist/edge-mv3` 和 `dist/chrome-mv3`，可以直接加载。

发布新版本：改好 `package.json` 的版本号和 `CHANGELOG.md`，提交后推送同名标签（如 `v0.6.3`），GitHub Actions 会自动检查、构建并放到 Releases。浏览器测试（`pnpm e2e`）不在自动流程里，发布前请在本机跑。

文档：[架构与开发](docs/架构与开发.md) · [数据能力与限制](docs/数据能力与限制.md) · [检测规则](docs/检测规则.md) · [AI 接口配置](docs/AI接口配置.md) · [隐私说明](docs/隐私说明.md) · [更新记录](CHANGELOG.md) · [待办](TODO.md)

参考了 [twitter-web-exporter](https://github.com/prinsss/twitter-web-exporter)（MIT，服务器渲染数据的旁听思路）、[MXGA](https://github.com/foru17/make-x-great-again)、[Nitter](https://github.com/zedeus/nitter)（均为 AGPL，只借鉴思路，没有复制代码）、[twitter-openapi](https://github.com/fa0311/twitter-openapi)（字段定义）。

## 许可证

[MIT](LICENSE)
