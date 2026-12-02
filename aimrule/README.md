# AimRule

[English](#english) · [中文](#中文)

AimRule is a DeepSeek Harness plugin that turns policy text, chat logs, and
source files into an editable, nested business-rule canvas — then exports
Mermaid, pseudocode, YAML, and test cases.

AimRule 是 DeepSeek Harness 插件：把政策条文、对话记录和源码变成可编辑的嵌套
业务规则画布，再导出 Mermaid、伪代码、YAML 和测试用例。

[![npm](https://img.shields.io/npm/v/@aimrule/dsh-plugin-flow)](https://www.npmjs.com/package/@aimrule/dsh-plugin-flow)
[![license](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue)](LICENSE)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-2f6feb)](https://github.com/shawnkuku/aimrule-agent)

## Screens / 截图

| Open from the chat composer / 从聊天输入框打开 | The designer in a session-bound modal / 会话绑定的设计弹层 |
| --- | --- |
| ![Composer entry](docs/ui-composer-entry.png) | ![Designer](docs/ui-launcher.png) |

| Canvas and inspector / 画布与检查器 | Canvas history / 画布历史 |
| --- | --- |
| ![Canvas](docs/ui-canvas.png) | ![History](docs/ui-history.png) |

| Reusable modules / 模块复用 | Deterministic tests / 确定性测试 |
| --- | --- |
| ![Module picker](docs/ui-module-picker.png) | ![Tests](docs/ui-tests.png) |

---

## English

### What it does

- **Turns unstructured material into rules** — policy clauses, chat logs, source
  files, workspace files/folders, or uploaded documents.
- **Keeps the rules editable** — a nested canvas with start / judge / calc /
  action / end / module nodes and real edges.
- **Lets you verify before shipping** — deterministic tests, AI-suggested cases,
  failure-to-node jumps.
- **Produces engineering artifacts** — Mermaid flow, pseudocode, YAML contract,
  test-case list.

### How it fits into Harness

AimRule is a normal DSH plugin bundle. It does not start another server or
require a second model key.

| Harness capability | How AimRule uses it |
| --- | --- |
| `dsh.bundle.patch` | registers the host half under `/aimrule/api` |
| `conversation.input.left` | adds the AimRule icon to the chat composer |
| session workspace | reads/writes `<workspace>/.aimrule/flows/<id>.md` |
| default model (`llm`) | extraction, local edits, AI tests, module detection |
| theme tokens | follows the Harness light/dark theme |
| agent tools | five `aimrule_*` tools act on the same canvas |

```text
chat composer icon
        │
        ▼
AimRule modal ──── host /aimrule/api ──── default model
        │                    │
        └──── workspace ─────┴── .aimrule/flows/<id>.md
```

The modal is **bound to the current session's workspace**; the workspace is a
locked label, not a selector. The **切换** menu changes canvases inside that
workspace, and the clock button opens canvas history. AimRule has **no sidebar
entry**; the composer icon is the entry point.

### Install

```bash
npm install @aimrule/dsh-plugin-flow
```

Or install the release tarball `aimrule-dsh-plugin-flow-<version>.tgz` with the
DSH plugin manager, or enable the `aimrule` bundle in your profile.

After install, refresh the page. No configuration is required. The host uses
the default Harness model; LibreOffice is optional and only needed for PDF /
legacy Office import.

### Use it

1. **Open** — click the AimRule icon next to `+` in the chat composer.
2. **Pick a canvas** — the workspace is fixed to the current session. Use
   **切换** to choose/create a canvas, or the clock button for **画布历史**.
3. **Describe or attach** — type a rule, or `+` to add conversation records,
   canvas nodes/modules, workspace files/folders, or uploads. Press Enter.
   The workspace picker uses the Harness file tree: folders start open and
   toggle on click; right-click a row to add that file or folder to the dialog
   (clicking a file row toggles it too).
4. **Refine** — drag nodes, connect handles, double-click a module to enter it;
   the right inspector edits the selected node.
5. **Verify and ship** — run **测试** (Tests), then **导出** (Export) for Mermaid,
   pseudocode, YAML, and test cases.

### Canvas basics

- Drag blank space to marquee-select; hand button or Space to pan; ⌘/Ctrl + wheel
  to zoom.
- Drag a node to move; drag its right handle to connect; double-click a module to
  enter it.
- Right-click a node for copy, add-to-composer, merge, or delete; right-click
  blank space to create/copy/paste.
- Arrow keys nudge selected nodes (Shift = 10px); ⌘Z / ⇧⌘Z undo/redo; Esc closes
  an overlay or goes up one module level.

### Canvas history and modules

- **画布历史** lists every canvas in the workspace, most recently updated first,
  with time, node/edge/module counts and the current marker. Open, rename,
  delete, create, or export the current canvas from there.
- **▦ 模块** opens the quick module picker. It searches module names, source
  flows, and the labels/conditions/actions inside each module; hovering previews
  internal nodes; recently used modules come first.
- **完整模块库** is for management and **AI 检测复用** (find repeated subgraphs).

### Tests and exports

- **测试** runs the canvas as a deterministic rule program — no LLM, no `eval`.
  Generated cases cover each judge's hit/miss path; AI cases are suggestions and
  append by default.
- Failures name the key, expected value, and actual value, and can jump to the
  node.
- **导出** writes `flow.md`, `logic_pseudo.md`, `contract.yaml`, and
  `test_cases.yaml` into `aimrule-export/`.

### Agent tools

| Tool | Purpose |
| --- | --- |
| `aimrule_generate` | Policy text / chat log → nested rule graph. |
| `aimrule_parse_code` | Source file + relative imports + called methods → nested modules with recovered branches and calculations. |
| `aimrule_canvas` | Read the canvas, or replace it with a constructed graph. |
| `aimrule_test` | Generate or run the canvas tests. |
| `aimrule_export` | Write the four engineering artifacts. |

### Storage and isolation

- Each canvas is one Markdown file: `<workspace>/.aimrule/flows/<id>.md`, with a
  readable summary and a machine `aimrule` JSON fence.
- Old `<id>.json` files migrate to `<id>.json.bak`; a broken `.md` falls back to
  the JSON backup and keeps a `.md.corrupt` copy.
- Each workspace has its own canvas files and module catalog. Caches, flow ids,
  and recently used modules are keyed by workspace.
- Different workspaces are isolated. Sessions in the same workspace share that
  workspace's canvases.
- Composer attachments, chat selections, open-point notes, and errors reset when
  the flow, workspace, or session changes.

### Develop and release

```bash
cd aimrule
node build.mjs
node test/host-check.mjs
node test/render-check.mjs
node test/evaluate-check.mjs
```

From the repository root:

```bash
node scripts/release.mjs patch
node scripts/release.mjs patch --push
```

### License

AGPL-3.0-or-later. The code is open source; the AimRule name and logo follow a
separate [trademark policy](TRADEMARK.md), so modified public forks must rebrand.
Closed-source or commercial use needs a commercial license. See [LICENSE](LICENSE).
Not legal advice.

---

## 中文

### 它是什么

- **把非结构化材料变成规则**：政策条文、对话记录、源码、工作区文件/文件夹、
  上传的文档都可以作为输入。
- **规则可编辑**：开始 / 判断 / 计算 / 动作 / 结束 / 模块的嵌套画布，节点之间
  是真实连线。
- **发布前可验证**：确定性测试、AI 建议用例、失败时定位到节点。
- **产出工程产物**：Mermaid 流程、伪代码、YAML 契约、测试用例清单。

### 和 Harness 怎么集成

AimRule 是标准的 DSH 插件 bundle，不启动第二个服务，也不需要第二个模型 Key。

| Harness 能力 | AimRule 的用法 |
| --- | --- |
| `dsh.bundle.patch` | 注册宿主半区，API 在 `/aimrule/api` |
| `conversation.input.left` | 在聊天输入框加 AimRule 图标 |
| 会话工作区 | 读写 `<workspace>/.aimrule/flows/<id>.md` |
| 默认模型 `llm` | 条文提炼、局部改造、AI 用例、模块检测 |
| 主题 token | 自动跟随 Harness 亮色/暗色 |
| Agent 工具 | 五个 `aimrule_*` 工具操作同一张画布 |

```text
聊天输入框图标
        │
        ▼
AimRule 弹层 ──── 宿主 /aimrule/api ──── 默认模型
        │                    │
        └──── 当前工作区 ─────┴── .aimrule/flows/<id>.md
```

弹层**绑定当前会话的工作区**，工作区是锁定标签，不是下拉选择器；**切换** 换的是
同一工作区里的画布，时钟按钮打开**画布历史**。AimRule **没有侧栏入口**，入口就是
聊天输入框的图标。

### 安装

```bash
npm install @aimrule/dsh-plugin-flow
```

也可以把发布 tarball `aimrule-dsh-plugin-flow-<version>.tgz` 交给 DSH 插件管理器，
或在 profile 里启用 `aimrule` bundle。

安装后刷新页面即可，无需配置。宿主使用 Harness 默认模型；LibreOffice 只在导入
PDF / 旧版 Office 时需要。

### 使用步骤

1. **打开**：点聊天输入框 `+` 旁的 AimRule 图标。
2. **选画布**：工作区已锁定为当前会话；用 **切换** 选/建画布，或点时钟按钮打开
   **画布历史**。
3. **描述或引用**：输入规则，或用 `+` 引用对话记录、画布节点/模块、工作区文件/
   文件夹、上传附件，按 Enter 生成。工作区选择器使用 Harness 原生文件树：目录默认
   展开，点击文件夹行可展开/收起；右键行选“添加到对话框”即可引用文件或文件夹，
   点击文件行也能切换引用。
4. **调整**：拖节点、拉连线、双击模块进入；右侧检查器编辑选中节点。
5. **验证并交付**：点 **测试** 跑用例，点 **导出** 拿 Mermaid、伪代码、YAML 和
   测试用例。

### 画布基础

- 空白处拖拽框选；手形按钮或按住 Space 平移；⌘/Ctrl + 滚轮缩放。
- 拖节点移动；拖右侧端点连线；双击模块进入内部。
- 右键节点：复制、添加到对话框、合并模块、删除；右键空白：新建/复制/粘贴。
- 方向键微调（Shift = 10px）；⌘Z / ⇧⌘Z 撤销重做；Esc 关闭浮层或返回上一层模块。

### 画布历史与模块

- **画布历史** 按更新时间列出工作区全部画布，显示节点/连线/模块数量与当前标记；
  可打开、重命名、删除、新建，或导出当前画布。
- **▦ 模块** 打开快速选择器，可搜模块名、来源流程图以及模块内部的节点名、条件、
  动作；悬停预览内部节点，最近使用的排在最前。
- **完整模块库** 只做管理和 **AI 检测复用**（扫描重复子图）。

### 测试与导出

- **测试** 把画布当确定性规则程序运行，不调用 LLM、不使用 `eval`。生成的用例覆盖
  每个判断的是/否路径；AI 用例是建议，默认追加。
- 失败会给出字段、期望值、实际值，并支持定位到节点。
- **导出** 把 `flow.md`、`logic_pseudo.md`、`contract.yaml`、`test_cases.yaml`
  写入 `aimrule-export/`。

### Agent 工具

| 工具 | 作用 |
| --- | --- |
| `aimrule_generate` | 条文/对话 → 嵌套规则图。 |
| `aimrule_parse_code` | 源码、相对导入及被调用方法 → 嵌套模块与还原的分支、计算。 |
| `aimrule_canvas` | 读取画布，或用构造好的图替换。 |
| `aimrule_test` | 生成或运行画布测试。 |
| `aimrule_export` | 写四类工程产物。 |

### 存储与隔离

- 每张画布一个 Markdown：`<workspace>/.aimrule/flows/<id>.md`，有人类可读摘要和
  机器 `aimrule` JSON 围栏。
- 旧的 `<id>.json` 会迁移成 `<id>.json.bak`；`.md` 解析失败时回退到 JSON 备份，
  并保留 `.md.corrupt`。
- 每个工作区有独立的画布文件和模块目录；缓存、flow id、最近使用模块都按工作区
  区分。
- 不同工作区完全隔离；同一工作区的多个会话共享该工作区的画布。
- 切换画布、工作区或会话时，输入框附件、对话勾选、待确认点提示和错误提示都会清空。

### 开发与发布

```bash
cd aimrule
node build.mjs
node test/host-check.mjs
node test/render-check.mjs
node test/evaluate-check.mjs
```

在仓库根目录发布：

```bash
node scripts/release.mjs patch
node scripts/release.mjs patch --push
```

### 许可

代码采用 AGPL-3.0-or-later 开源；AimRule 名称和图标另按
[商标规则](TRADEMARK.md)，修改后的公开分支必须换名换标；闭源或商业使用需单独
商业许可。见 [LICENSE](LICENSE)。不构成法律意见。
