# AimRule

[English](#english) · [中文](#中文)

AimRule is a DeepSeek Harness plugin that turns policy text, chat logs, and
source files into an editable, nested business-rule canvas in the right
Sidebar — then exports Mermaid, pseudocode, YAML, and test cases. Each node can
point back at the code or document line it came from.

AimRule 是 DeepSeek Harness 插件：在右侧栏把政策条文、对话记录和源码变成可编辑的
嵌套业务规则画布，再导出 Mermaid、伪代码、YAML 和测试用例；节点可以指回它来自的
代码或文档行。

[![npm](https://img.shields.io/npm/v/@aimrule/dsh-plugin-flow)](https://www.npmjs.com/package/@aimrule/dsh-plugin-flow)
[![license](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue)](LICENSE)
[![dsh-plugin](https://img.shields.io/badge/topic-dsh--plugin-2f6feb)](https://github.com/shawnkuku/aimrule-agent)

> AimRule now opens as a **业务规则流程图** card in the right Sidebar guide and renders in a
> canvas-only Sidebar tab; all requests are typed in the Harness main conversation.
> Earlier composer-launcher screenshots under `docs/` are kept for history only.

---

## English

### What it does

- **Turns unstructured material into rules** — policy clauses, chat logs, source
  files, or workspace files/folders.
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
| `sidebarRightTabs` + `sidebar.right.pane.tab` | adds a **业务规则流程图** card to the right Sidebar guide and its canvas tab |
| Harness conversation | the tab is canvas-only; every request is typed in the main chat and the Agent drives the canvas |
| session workspace | reads/writes `<workspace>/.aimrule/flows/<id>.md` |
| `dsh-resource://file` | opens a node's source file at its recorded line |
| default model (`llm`) | extraction, local edits, AI tests, module detection |
| theme tokens | follows the Harness light/dark theme |
| agent tools | five `aimrule_*` tools act on the same canvas |

```text
right Sidebar guide ──► 流程图 tab ──── host /aimrule/api ──── default model
                             │                    │
                             │                    └── .aimrule/flows/<id>.md
                             ▼
                    Harness main conversation ── agent tools (aimrule_*)
```

The tab is **bound to the current session's workspace**; the workspace is a
locked label, not a selector. The **切换** menu changes canvases inside that
workspace, and the clock button opens canvas history. The tab is **canvas-only**
— it has no private chat input. Describe changes in the Harness main
conversation; the **⋯** menu inserts a canvas context block (name, flow id,
workspace, selection) straight into the composer, and the Agent reads or updates
this canvas through the `aimrule_*` tools.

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

1. **Open** — open the right Sidebar guide and pick **业务规则流程图**, or use the
   **更多工具** menu if the guide is crowded. A tab opens beside the conversation.
2. **Pick a canvas** — the workspace is fixed to the current session. Use
   **切换** to choose/create a canvas, or the clock button for **画布历史**.
3. **Describe in the main chat** — insert the canvas context from the tab's
   **⋯** menu (name, flow id, workspace, selection), or a node's **插入主对话**,
   then type the request in the Harness conversation. Ask for a new flow, a
   branch change, or a code-driven extraction; the Agent uses
   `aimrule_generate`, `aimrule_parse_code`, or `aimrule_canvas`.
4. **Refine** — drag nodes, connect handles, double-click a module to enter it;
   click a node to select it. Right-click a node and choose **属性** to open the
   inspector and edit it. On a narrow tab the inspector becomes a drawer over the
   canvas.
5. **Trace** — a node that quotes source code shows `§ file:line`. Click it, or
   use the inspector's single **定位** action, to open the workspace file at that
   line. The preview's folder toggle reveals the workspace navigator beside it,
   with the file's ancestors expanded. The stored line is treated as a hint: opening
   re-anchors the node's `sourceRef` quote in the current file, so inserted or
   reformatted code still lands on the matching line; if the quote is gone, the
   stored line is kept. When no file is recorded yet, **定位** opens the
   workspace file picker and navigates to the picked file right away.
6. **Verify and ship** — run **测试** (Tests), then **导出** (Export) for Mermaid,
   pseudocode, YAML, and test cases.

### Canvas basics

- Drag blank space to marquee-select; hand button or Space to pan; ⌘/Ctrl + wheel
  to zoom.
- During a marquee selection, rest the pointer at or beyond any canvas edge for
  about half a second to auto-scroll horizontally or vertically. Hovering the
  edge or dragging a single node does not trigger edge scrolling. Horizontal and
  vertical scrollbars appear at the bottom and right when the content overflows,
  and both can be dragged.
- Drag a node to move; drag its right handle to connect; double-click a module to
  enter it.
- Drag a connection line (or its selected round handle) to bend it around other
  nodes; the edge inspector's **拉直连线** resets the curve.
- Node silhouettes follow dsh-flow's shape language: stadium for start/end
  terminals, diamond for decisions, rectangle/rounded for compute/action,
  subroutine for modules, cylinder for data, and the matching input/output,
  manual, preparation, document, delay, connector, and note shapes.
- Right-click a node for **属性**, copy, insert-into-main-chat, merge, or delete;
  right-click an edge for **属性**, straighten, or delete; right-click blank
  space to create/copy/paste.
- Auto layout offers **vertical** (default, top-to-bottom) and **horizontal**
  (left-to-right) from the toolbar or the More tools menu.
- Clicking a node or edge only updates the selection. The inspector drawer opens
  from the right-click **属性** item on a node or connection line.
- Arrow keys nudge selected nodes (Shift = 10px); ⌘Z / ⇧⌘Z undo/redo; Esc closes
  an overlay or goes up one module level.

### Node types

The core palette — start, judge, calc, action, end, and the structural module —
is always available. Optional types are opt-in and appear only after the reader
enables them:

**database, input, output, manual, manual output, preparation, document,
delay, connector, note**

Open **＋ → 管理节点类型…** or **⋯ → 节点类型…** to toggle them. The optional set
mirrors the flowchart shapes used by `dsh-flow` (cylinder, parallelogram,
trapezoid, hexagon, circle, flag, and so on), while keeping the default canvas to
the five semantic nodes plus modules. The choice is stored per device and flows
keep any optional-type nodes that already exist even when the type is switched
back off.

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
| `aimrule_parse_code` | Source file + relative imports + called methods (default 6 levels, `depth` 1–8) → nested modules with recovered branches and calculations. |
| `aimrule_canvas` | Read the canvas, or replace it with a constructed graph. |
| `aimrule_test` | Generate or run the canvas tests. |
| `aimrule_export` | Write the four engineering artifacts. |

One method is one module. Code parsing builds a module for every collected
method and nests callees under their caller from the call tree, so the canvas
reaches the end of the call chain instead of stopping at two levels. Modules
with the same `file:line` are merged, so every caller links to the same module
instead of copying its subtree. In `merge` mode
the extractor is also given the existing modules and reuses a matching one
rather than importing a second copy. When a later algorithm in another flow
mentions a method that already exists in the workspace, its complete module
subtree is imported from the module catalog once, and the caller points at it.

### Storage and isolation

- Each canvas is one Markdown file: `<workspace>/.aimrule/flows/<id>.md`, with a
  readable summary and a machine `aimrule` JSON fence.
- Old `<id>.json` files migrate to `<id>.json.bak`; a broken `.md` falls back to
  the JSON backup and keeps a `.md.corrupt` copy.
- Each workspace has its own canvas files and module catalog. Caches, flow ids,
  and recently used modules are keyed by workspace.
- Different workspaces are isolated. Sessions in the same workspace share that
  workspace's canvases.
- The request draft, open source picker, notes, and errors reset when the flow,
  workspace, or session changes.

### Develop and release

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
| `sidebarRightTabs` + `sidebar.right.pane.tab` | 在右侧栏引导页加 **业务规则流程图** 卡片，并注册画布页签 |
| Harness 主对话 | 页签只做画布；所有请求都在主对话里发起，由 Agent 调工具读写画布 |
| 会话工作区 | 读写 `<workspace>/.aimrule/flows/<id>.md` |
| `dsh-resource://file` | 在记录的行号处打开节点的来源文件 |
| 默认模型 `llm` | 条文提炼、局部改造、AI 用例、模块检测 |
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
选中节点）直接插入主对话输入框，Agent 通过 `aimrule_*` 工具读写这张画布。

### 安装

```bash
npm install @aimrule/dsh-plugin-flow
```

也可以把发布 tarball `aimrule-dsh-plugin-flow-<version>.tgz` 交给 DSH 插件管理器，
或在 profile 里启用 `aimrule` bundle。

安装后刷新页面即可，无需配置。宿主使用 Harness 默认模型；LibreOffice 只在导入
PDF / 旧版 Office 时需要。

### 使用步骤

1. **打开**：打开右侧栏引导页，选 **业务规则流程图**；引导页卡片较多时也可以从 **更多工具**
   进入。页签会开在对话右侧。
2. **选画布**：工作区已锁定为当前会话；用 **切换** 选/建画布，或点时钟按钮打开
   **画布历史**。
3. **在主对话里描述**：直接在 Harness 主对话输入；也可以用页签 **⋯** 菜单把画布
   上下文（名称、flow id、工作区、选中节点）插入输入框，或在节点右键选
   **插入主对话**。Agent 会用 `aimrule_generate`、`aimrule_parse_code`、
   `aimrule_canvas` 等工具更新画布。
4. **调整**：拖节点、拉连线、双击模块进入；单击节点只选中，右键节点选 **属性**
   才打开右侧检查器编辑。页签较窄时，检查器会变成覆盖在画布右侧的抽屉。
5. **溯源**：引用了源码的节点会显示 `§ 文件:行`。点它，或点检查器里唯一的
   **定位**，会在记录的行号打开工作区文件；预览旁的文件夹按钮可展开文件树并定位
   到该文件。行号只是提示：打开时会用节点的 `sourceRef` 原文在当前文件中重新锚定，所以代码
   插入或格式化导致行号变化后仍会跳到匹配行；原文已不存在时才回退到保存的行号。
   还没有记录文件时，**定位** 会先打开工作区文件选择器，选中后直接跳到该文件。
6. **验证并交付**：点 **测试** 跑用例，点 **导出** 拿 Mermaid、伪代码、YAML 和
   测试用例。

### 画布基础

- 空白处拖拽框选；手形按钮或按住 Space 平移；⌘/Ctrl + 滚轮缩放。
- 只有框选多选时，鼠标在画布边缘或超出边缘停留约 0.5 秒才会自动横向/纵向滚动；
  单纯悬停边缘或拖动单个节点不会触发。内容超出视口时底部和右侧出现可拖动的
  横向/纵向滚动条。
- 拖节点移动；拖右侧端点连线；双击模块进入内部。
- 拖拽连线（或选中后的圆点）可以拉扯弧度、绕开其他节点；连线检查器里的
  **拉直连线** 可恢复默认曲线。
- 节点轮廓参考 dsh-flow：开始/结束用跑道与双圆，判断用菱形，计算/动作用矩形/
  圆角矩形，模块用子程序双框，数据用圆柱，输入/输出、人工、准备、文档、延迟、
  连接点、注释分别使用对应的平行四边形、旗形、梯形、六边形、文档、D 形、圆形、
  折角形状。
- 右键节点：属性、复制、插入主对话、合并模块、删除；右键连线：属性、拉直、删除；
  右键空白：新建/复制/粘贴。
- 自动布局提供 **纵向**（默认，自上而下）和 **横向**（从左到右），在工具条或
  「更多工具」菜单里选择。
- 单击节点或连线只更新选中状态；检查器抽屉要通过节点/连线右键的 **属性** 打开。
- 方向键微调（Shift = 10px）；⌘Z / ⇧⌘Z 撤销重做；Esc 关闭浮层或返回上一层模块。

同一个方法只保留一个模块。代码解析会为调用树里的每个方法建 module，并按调用关系
把被调方法嵌到调用方内部，能一直下钻到调用链末端，不再停在两层。相同 `file:line`
的 module 会合并，所有调用方连到同一个模块；`merge` 模式下还会把已有模块清单交给模型，并直接复用匹配的模块，不再重复
导入它的内部节点。后续在其他流程图生成算法时，如果方法已存在于工作区模块库，
会从模块库导入一次完整模块（含内部节点和连线），调用方直接连到该模块。

### 节点类型

默认始终启用核心节点：开始、判断、计算、动作、结束，以及结构性的模块。可选节点
按需启用，启用后才出现在添加菜单、类型选择器和图例中：

**数据库、输入、输出、人工、人工输出、准备、文档、延迟、连接点、注释**

在 **＋ → 管理节点类型…** 或 **⋯ → 节点类型…** 里勾选。可选类型参考
`dsh-flow` 的流程图形状（圆柱、平行四边形、梯形、六边形、圆形、旗形等），默认
画布仍只保留五个语义节点加模块。选择按设备保存；即使之后关掉某个类型，流程里
已有的该类型节点仍会保留和显示。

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
| `aimrule_parse_code` | 源码、相对导入及被调用方法（默认 6 层，`depth` 可调 1–8）→ 嵌套模块与还原的分支、计算。 |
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
- 切换画布、工作区或会话时，页签里的请求草稿、来源选择器、待确认点提示和错误提示都会清空。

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

代码采用 AGPL-3.0-or-later 开源；AimRule 名称和图标另按
[商标规则](TRADEMARK.md)，修改后的公开分支必须换名换标；闭源或商业使用需单独
商业许可。见 [LICENSE](LICENSE)。不构成法律意见。
