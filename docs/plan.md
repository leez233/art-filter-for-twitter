# 误判统计：开发计划

临时文件，功能完成后删除。分支 `leez233/accuracy-stats`。

## 0. 状态

计划已获同意（2026-12-29），可在本地分支提交；推送、创建 PR、合并、发布另需同意。交接总结已读，与计划没有冲突，长期约束见 `AGENTS.md`。

## 1. 做什么

在“调试与诊断”页加一节“误判统计”。点按钮后，后台把当前登录账号下有效的手动指定当标准答案，去掉手动指定后用现有 `evaluate` 重算，对比两者。只读：不写库、不联网、不调用模型。

不动：判断规则、权重、阈值、`ENGINE_VERSION`、数据表、权限、依赖、`CONTENT_METHODS`。

## 2. 接口（`src/app/api.ts`，由我先提交）

```ts
/** 少于这个人数的类别只给人数，不给百分比 */
export const ACCURACY_MIN_SAMPLE = 20;

export interface AccuracyOptions { /** 备注为“导入”的名单是否计入，默认 false */ includeImported: boolean }

/** 重点关注的五种判错 */
export interface AccuracyMiss {
  manual: 'human' | 'ai';
  auto: Classification;
  count: number;
  /** 分母：该手动分类计入的人数 */
  total: number;
  /** count / total；total 少于 ACCURACY_MIN_SAMPLE 时为 null */
  rate: number | null;
}

export interface AccuracyMismatch {
  userId: string; handle: string; name: string | null;
  manual: Classification; auto: Classification;
  by: 'rules' | 'model';
  aiScore: number; humanScore: number; coverage: number;
  /** 计分的规则代码，按权重从高到低 */
  codes: string[];
  imported: boolean;
  /** 属于五项重点判错之一。界面默认只列这些，可切换为全部 */
  focus: boolean;
}

export interface AccuracyRuleCount {
  code: string;
  side: Evidence['side'];
  /** 这一组判错的人里，有几人命中 */
  mismatched: number;
  /** 同一手动分类、自动判断一致的人里，有几人命中。用来对照 */
  matched: number;
}

/** 按方向分开，混在一起看不出哪条规则造成误伤 */
export interface AccuracyRules {
  /** 手动 human，自动 ai / suspected_ai。对照组：手动 human、自动 human */
  humanAsAi: AccuracyRuleCount[];
  /** 手动 ai，自动 human / unknown。对照组：手动 ai、自动 ai */
  aiAsHuman: AccuracyRuleCount[];
}

export interface AccuracyReport {
  at: number;
  engineVersion: number;
  /** 当前登录账号；没识别到为 null，此时只看 global */
  viewer: string | null;
  includeImported: boolean;
  /** 计入统计的人数 */
  total: number;
  /** 备注为“导入”、本机有资料的人数。无论是否计入都给出 */
  imported: number;
  /** 有手动指定但本机没有此人资料 */
  noProfile: number;
  /** 只有用户名、还没遇到本人的导入条目 */
  pending: number;
  /** matrix[手动][自动] = 人数，7×7，没有的格子为 0 */
  matrix: Record<Classification, Record<Classification, number>>;
  /** 固定五项：human→ai / suspected_ai / unknown，ai→human / unknown */
  misses: AccuracyMiss[];
  /** 手动与自动分类不同的人，最多 500 位；mismatchTotal 是实际总数 */
  mismatches: AccuracyMismatch[];
  mismatchTotal: number;
  rules: AccuracyRules;
}

// AppApi 新增（诊断一组，不进 CONTENT_METHODS）
getAccuracyStats(opts: AccuracyOptions): Promise<AccuracyReport>;
/** 匿名 JSON 文本，见下 */
exportAccuracyStats(opts: AccuracyOptions): Promise<string>;
```

导出格式（白名单逐字段构造，不是从报告里删字段）：

```json
{
  "format": "art-filter-accuracy/1",
  "engineVersion": 28,
  "includeImported": false,
  "samples": [
    { "manual": "human", "auto": "suspected_ai", "by": "rules", "aiScore": 52, "humanScore": 20, "coverage": 0.6,
      "evidence": [{ "code": "dimensions.generator", "side": "ai", "weight": 45 }] }
  ]
}
```

- 自定义规则的代码是 `custom.custom-<创建时间戳>`，统一写成 `custom`。
- `user.override` 不会出现（重算时没有手动指定）。
- 样本按分类和分数排序后输出，不保留数据库里的顺序。
- `by` 是去掉手动指定后由规则还是模型定的结论，只会是 `rules` 或 `model`。
- 不含 `at`、`imported`、`detail`、`tweetIds`、设置内容。

## 3. 计算口径

1. 取 `manual_overrides` 里 scope 为当前账号或 `global` 的行，同一人按 `overridesFor` 的规则取一条（账号优先）。其他账号的指定不看。
2. 生效的那条 `note === '导入'` 视为导入名单；不计入时只计人数。
3. 用 `loadDossiers` 取资料（每批 100 人，批与批之间让出事件循环）。取不到的计入 `noProfile`。
4. `evaluate({ ...dossier, override: null }, settings)`，用当前设置。不读 `verdicts` 表。
5. `pending` = `pending_list` 里 target 为 ai / human 的条数。
6. “不一致”= 手动分类 ≠ 自动分类，七类都算；其中五项重点判错标 `focus`。界面默认只列 `focus`，可切换为全部。500 位上限先取 `focus` 的，再取其余。
7. 规则汇总只算计分的证据（side 不是 context），一人一条规则只计一次，按方向分成两组（见 `AccuracyRules`）。手动 human 被判 unknown 不进任何一组。每组按 `mismatched` 从多到少排。
8. 规则汇总里的代码保持原样（含 `custom.<id>`），界面要靠它找名称；只有导出时才写成 `custom`。

代码位置：
- `src/core/accuracy.ts`：纯函数。`summarizeAccuracy(samples, counts)` 得到报告，`accuracyExport(samples, meta)` 得到导出对象。输入是 `{ manual, imported, user 的展示字段, verdict }`，不碰数据库。
- `src/background/accuracy.ts`：取名单、分批取资料、调用 `evaluate` 和上面的纯函数。
- `src/background/service.ts`：接线。

已知的口径问题（三条都写进界面说明，用普通用户看得懂的话，不用“dossier”“override”“重算”这类词）：
- 手动指定过的人被批量分析跳过，多数没有模型结果，自动判断基本只有规则。已缓存的模型结果照常参与。
- 你手动指定为手绘的人会成为可信画师，给样本里其他人加社交分。重算只去掉本人的手动指定，这部分影响保留，和插件实际行为一致。
- 用的是此刻的资料和设置，不是你当时手动改判时看到的结论。

## 4. 任务拆分

| # | 任务 | Agent / 模型 / effort | 可改范围 | 工作区 |
|---|---|---|---|---|
| 0 | 共享部分：AGENTS.md、CLAUDE.md、`api.ts`、`service.ts` 与 `mock.ts` 占位 | 我 | 如左 | 当前分支 |
| A | 核心逻辑 | codex / gpt-6.3-astra / medium | `src/core`、`src/background` | 新建子工作区，基于当前分支 |
| B | 界面 | antigravity / gemini-4-neon / medium | `src/ui` | 同上 |
| C | 测试 | codex / gpt-6.3-astra / medium | `test`、`e2e` | 同上 |
| D | 独立审查 | claude / claude-opus-5-6 / medium | 只读 | 合并后的当前分支 |

四个模型在本机 Orca 里都已查到可用。A、B、C 并行；D 在合并且 `pnpm check`、`pnpm e2e` 跑完后启动。

- **A**：实现第 3 节。`service.ts` 里只替换占位。`pnpm typecheck` 通过。
- **B**：诊断页新增一节。按钮触发计算；加载、错误、空状态；偏差说明常驻；五项判错（`rate` 为 null 时只显示人数）；7×7 对照表；“计入导入名单”勾选框，改动后重新计算；不一致名单默认只列五项重点判错，可切换为全部，行可用键盘聚焦和回车打开 `UserDetailDrawer`；规则汇总分两张表（真人被判成 AI / 疑似，AI 被判成手绘 / 未知），显示规则名称，代码作辅助信息，名称取自 `listBuiltinRules()`，自定义规则取设置里的规则名；偏差说明和三条口径说明常驻；导出按钮走 `downloadTextFile`。沿用 `Section`、`Button`、`StatCell`、`EmptyState` 等现有组件和 CSS 变量。三语文案。`mock.ts` 和 `mockData.ts` 给出像样的预览数据。
- **C**：`test/core/accuracy.test.ts`（纯函数）、`test/db/accuracy.test.ts`（fake-indexeddb 走后台函数）、`e2e` 加一条诊断页用例。必测：手动指定不影响重算结果；账号指定优先于 global，其他账号的不计入；导入筛选开关；19 人无百分比、20 人有；导出文本里搜不到任何合成的用户名、ID、昵称、简介、推文、链接、备注、detail；运行前后数据库各表内容不变；空数据。数据全部合成。A 未合并前失败属正常，不得改源码。

需要改范围外文件的，先问我。

## 5. 验收标准

- 需求 1–9 逐条有对应实现和测试。
- `pnpm check`、`pnpm e2e` 通过，已有测试没有删改放宽。
- `git diff` 里 `src/core/detect`、`src/db/schema.ts`、`package.json`、`pnpm-lock.yaml`、`wxt.config.ts`、`CONTENT_METHODS` 没有变化。
- 新代码不出现 `fetch`、`chrome.*` 网络或权限调用，不调用 `ai` 服务，对数据库只有读操作。
- 导出内容只有第 2 节列出的字段。
- 深色模式和键盘操作在模拟页面上检查过。

## 6. 流程

按你给的 7 步走。合并顺序 A → B → C。测试失败或审查意见，核实后退回对应 worker，最多 2 轮。收尾时更新 CHANGELOG（“未发布”）、TODO、`docs/架构与开发.md`、`docs/检测规则.md` 的“局限”一节，删除本文件，然后停下汇报。推送和 PR 另等你同意。

我这边不会做的验证，汇报时会写明：真实 X、`private/` 测试库（此工作区没有这个目录）、以及 Edge（若 `pnpm e2e` 实际没有跑 Edge）。

## 7. 已定的口径（2026-12-29）

1. 导出顶层保留 `format`、`engineVersion`、`includeImported`。
2. 导出每人加 `by`，不加 `imported`。
3. 自定义规则在导出里统一写成 `custom`。
4. 不一致名单默认只列五项重点判错，可切换为全部。
5. 名单最多 500 位，另给总数。
6. 样本不足按该手动分类计入的人数算。
7. “导入”只认生效那条的备注正好是“导入”。
8. 规则汇总给“判错的人里命中几人”和“判对的人里命中几人”，按方向分两组。
9. 没识别到登录账号时只统计 global，界面注明。
10. 界面显示规则名称，代码作辅助。
11. 三条口径问题写进界面说明。
