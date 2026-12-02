# AimRule

[English](#english) · [中文](#中文)

AimRule turns policy text, chat logs, and source files into an editable, nested
business-rule canvas in the **DeepSeek Harness** right Sidebar — then exports
Mermaid, pseudocode, YAML, and test cases. Nodes remember the code or document
line they came from.

AimRule 是 **DeepSeek Harness** 的插件：在右侧栏把政策条文、对话记录和源码变成
可编辑的嵌套业务规则画布，再导出 Mermaid、伪代码、YAML 和测试用例；节点会记住
自己来自哪一行代码或文档。

[![npm](https://img.shields.io/npm/v/@aimrule/dsh-plugin-flow)](https://www.npmjs.com/package/@aimrule/dsh-plugin-flow)
[![license](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue)](LICENSE)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-2f6feb)](https://github.com/shawnkuku/aimrule-agent)

[Full bilingual manual / 完整中英说明](aimrule/README.md) ·
[Release / 版本](https://github.com/shawnkuku/aimrule-agent/releases/latest) ·
[License / 许可](LICENSE) ·
[Trademark / 商标](aimrule/TRADEMARK.md)

---

## English

### What it does

- **Unstructured → rules**: policy clauses, chat logs, source files, and
  workspace files/folders.
- **Editable nested canvas**: start / judge / calc / action / end / module, with
  real edges and a right inspector.
- **Canvas history and reusable modules**: every canvas in the workspace, plus a
  searchable module picker with content preview and AI reuse detection.
- **Tests and exports**: deterministic tests, AI-suggested cases, Mermaid /
  pseudocode / YAML / test cases.

### How it fits into Harness

AimRule is a normal DSH plugin bundle. It does not start another server or
require a second model key.

| Harness capability | How AimRule uses it |
| --- | --- |
| `dsh.bundle.patch` | registers the host half under `/aimrule/api` |
| `sidebarRightTabs` + `sidebar.right.pane.tab` | adds the **流程图** guide card and its canvas tab |
| Harness main conversation | the tab is canvas-only; every request is typed in the main chat and the Agent drives the canvas |
| session workspace | reads/writes `<workspace>/.aimrule/flows/<id>.md` |
| `dsh-resource://file` | opens a node's source file at its recorded line |
| default model | extraction, local edits, AI tests, module detection |
| theme tokens | follows the Harness light/dark theme |
| agent tools | five `aimrule_*` tools on the same canvas |

```text
right Sidebar guide ──► 流程图 tab ──── host /aimrule/api ──── default model
                             │                    │
                             │                    └── .aimrule/flows/<id>.md
                             ▼
                    Harness main conversation ── agent tools (aimrule_*)
```

The tab is **bound to the current session's workspace**; the workspace is a
locked label, not a selector. **切换** changes canvases in that workspace, and the
clock button opens **canvas history**. The tab is **canvas-only** — it has no
private chat input. Describe changes in the Harness main conversation; the
**⋯** menu inserts a canvas context block (name, flow id, workspace, selection)
straight into the main composer, and the Agent reads or updates the canvas with tools.

### Install

```bash
npm install @aimrule/dsh-plugin-flow
```

Or install the release tarball `aimrule-dsh-plugin-flow-<version>.tgz` with the
DSH plugin manager, or enable the `aimrule` bundle in your profile. Refresh the
page after installation; no configuration is required.

### Use it

1. Open the right Sidebar guide and pick **业务规则流程图** (or use **更多工具**).
2. The workspace is fixed to the current session. Use **切换** to choose/create a
   canvas, or the clock button for **画布历史**.
3. Describe changes in the Harness main conversation. Use the tab's **⋯** menu to
   insert the canvas context (name, flow id, workspace, selection) into the
   composer, or a node's right-click **插入主对话**; then type the request. The
   Agent uses `aimrule_*` tools.
4. Refine the canvas; click a node's `§ file:line` to open the source and show
   it in the workspace navigator; run **测试** (Tests); open **导出** (Export).

### Repository layout

| Path | What it is |
| --- | --- |
| `aimrule/` | The DSH plugin package: host, built client, shared code, tests, docs. |
| `aimrule/README.md` | Full bilingual manual. |
| `scripts/release.mjs` | Release tool: bump, build, test, pack, commit, tag. |
| `dist/` | Generated tarball/ZIP, local only, git-ignored. |
| `LICENSE` | GNU AGPL-3.0 text. |
| `aimrule/NOTICE`, `aimrule/TRADEMARK.md` | Copyright and trademark policy. |

`aimrule/client.js` is committed intentionally: DSH loads it as the built client
bundle. The packaged installation artifacts are the tarball/ZIP under `dist/`.

### Development and release

```bash
cd aimrule
node build.mjs
node test/host-check.mjs
node test/code-source-check.mjs
node test/source-locate-check.mjs
node test/client-bundle-check.mjs
node test/workspace-tree-check.mjs
node test/render-check.mjs
node test/evaluate-check.mjs
```

From the repository root:

```bash
node scripts/release.mjs patch
node scripts/release.mjs patch --push
```

### License

AGPL-3.0-or-later. The AimRule name and logo follow a separate trademark policy;
modified public forks must rebrand. Closed-source or commercial use needs a
commercial license. Not legal advice.

---

## 中文

### 它是什么

- **非结构化材料 → 规则**：政策条文、对话记录、源码、工作区文件/文件夹、上传
  文档。
- **可编辑的嵌套画布**：开始 / 判断 / 计算 / 动作 / 结束 / 模块，真实连线，
  右侧检查器。
- **画布历史与模块复用**：工作区全部画布，加上可搜索、可预览、带 AI 复用检测的
  模块选择器。
- **测试与导出**：确定性测试、AI 建议用例，以及 Mermaid / 伪代码 / YAML /
  测试用例。

### 和 Harness 怎么集成

AimRule 是标准的 DSH 插件 bundle，不启动第二个服务，也不需要第二个模型 Key。

| Harness 能力 | AimRule 的用法 |
| --- | --- |
| `dsh.bundle.patch` | 注册宿主半区，API 在 `/aimrule/api` |
| `sidebarRightTabs` + `sidebar.right.pane.tab` | 在右侧栏引导页加 **流程图** 卡片和画布页签 |
| Harness 主对话 | 页签只做画布；所有请求都在主对话里发起，由 Agent 读写画布 |
| 会话工作区 | 读写 `<workspace>/.aimrule/flows/<id>.md` |
| `dsh-resource://file` | 在记录的行号打开节点来源文件 |
| 默认模型 | 条文提炼、局部改造、AI 用例、模块检测 |
| 主题 token | 自动跟随 Harness 亮色/暗色 |
| Agent 工具 | 五个 `aimrule_*` 工具操作同一张画布 |

```text
右侧栏引导页 ──► 流程图页签 ──── 宿主 /aimrule/api ──── 默认模型
                    │                    │
                    │                    └── .aimrule/flows/<id>.md
                    ▼
            Harness 主对话 ── Agent 工具（aimrule_*）
```

页签**绑定当前会话的工作区**，工作区是锁定标签，不是下拉选择器；**切换** 换的是
同一工作区里的画布，时钟按钮打开**画布历史**。页签**只有画布，没有聊天输入框**：所有
请求都在 Harness 主对话里发起；**⋯** 菜单可把画布上下文（名称、flow id、工作区、
选中节点）直接插入主对话输入框，Agent 通过 `aimrule_*` 工具读写画布。

### 安装

```bash
npm install @aimrule/dsh-plugin-flow
```

也可以把发布 tarball `aimrule-dsh-plugin-flow-<version>.tgz` 交给 DSH 插件管理器，
或在 profile 里启用 `aimrule` bundle。安装后刷新页面即可，无需配置。

### 使用步骤

1. 打开右侧栏引导页，选 **业务规则流程图**（卡片较多时从 **更多工具** 进入）。
2. 工作区已锁定为当前会话；用 **切换** 选/建画布，或点时钟按钮打开**画布历史**。
3. 在 Harness 主对话里描述要求；用页签 **⋯** 菜单把画布上下文（名称、flow id、
   工作区、选中节点）插入主对话输入框，或在节点右键选 **插入主对话**，再输入要求。
   Agent 会用 `aimrule_*` 工具读写画布。
4. 调整画布；点节点的 `§ 文件:行` 打开源码；点 **测试** 跑用例，点 **导出** 拿
   工程产物。

### 仓库结构

| 路径 | 说明 |
| --- | --- |
| `aimrule/` | DSH 插件包：宿主、构建后的客户端、共享代码、测试、文档。 |
| `aimrule/README.md` | 完整中英使用说明。 |
| `scripts/release.mjs` | 发布脚本：升版本、构建、测试、打包、提交、打 tag。 |
| `dist/` | 本地生成的 tarball/ZIP，已被 git 忽略。 |
| `LICENSE` | GNU AGPL-3.0 全文。 |
| `aimrule/NOTICE`、`aimrule/TRADEMARK.md` | 版权与商标规则。 |

`aimrule/client.js` 是插件运行所需的构建产物，需要提交；真正的安装包在 `dist/`。

### 开发与发布

```bash
cd aimrule
node build.mjs
node test/host-check.mjs
node test/code-source-check.mjs
node test/source-locate-check.mjs
node test/client-bundle-check.mjs
node test/workspace-tree-check.mjs
node test/render-check.mjs
node test/evaluate-check.mjs
```

在仓库根目录发布：

```bash
node scripts/release.mjs patch
node scripts/release.mjs patch --push
```

### 许可

代码采用 AGPL-3.0-or-later 开源；AimRule 名称和图标另按商标规则，修改后的公开
分支必须换名换标；闭源或商业使用需单独商业许可。不构成法律意见。
