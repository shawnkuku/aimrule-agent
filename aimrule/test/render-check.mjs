/**
 * Render check: mount the real AimRule page in jsdom against a stubbed host,
 * then assert the canvas, nodes, edges, and side panels appear without a crash.
 *
 * Run: node test/render-check.mjs
 */

import { build } from '/Users/kuangjixiang/node_modules/esbuild/lib/main.js'
import { JSDOM } from '/Users/kuangjixiang/node_modules/jsdom/lib/api.js'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, '.build')
mkdirSync(out, { recursive: true })

await build({
  entryPoints: [join(here, 'ssr-entry.jsx')],
  outfile: join(out, 'entry.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  jsx: 'transform',
  jsxFactory: 'h',
  logLevel: 'warning',
})

const demo = {
  version: 1,
  project: { name: '审批规则', description: '' },
  nodes: [
    { id: 'n1', type: 'start', pos: { x: 0, y: 0 }, data: { label: '流程入口' } },
    { id: 'n2', type: 'judge', pos: { x: 320, y: 0 }, data: { label: '是否命中例外', condition: '状态 == "例外"', sourceRef: '规则 1', file: 'src/policy.ts', line: 12, endLine: 12 } },
    { id: 'm1', type: 'module', pos: { x: 640, y: 0 }, data: { label: '例外处理' } },
    { id: 'n3', type: 'calc', parentId: 'm1', pos: { x: 0, y: 0 }, data: { label: '指标', expr: '指标 = 基数 * 系数' } },
    { id: 'n4', type: 'end', pos: { x: 960, y: 0 }, data: { label: '流程结束' } },
  ],
  edges: [
    { id: 'e1', source: 'n1', target: 'n2', label: '' },
    { id: 'e2', source: 'n2', target: 'm1', label: '否' },
    { id: 'e3', source: 'm1', target: 'n4', label: '' },
  ],
  templates: [{ id: 't1', name: '示例模板', nodes: [], edges: [] }],
  sources: [{ id: 's1', title: '规则样本', kind: 'text', text: '状态为例外的，转人工复核。' }],
  tests: [],
  testInputs: { 基数: 100, 系数: 0.3 },
}

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://127.0.0.1:58999/', pretendToBeVisual: true })
const { window } = dom
globalThis.window = window
globalThis.document = window.document
globalThis.HTMLElement = window.HTMLElement
globalThis.Element = window.Element
globalThis.Node = window.Node
globalThis.getComputedStyle = window.getComputedStyle
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const errors = []
const originalError = console.error
console.error = (...args) => {
  const line = args.map((item) => (item && item.stack) || String(item)).join(' ')
  if (!line.includes('not wrapped in act')) errors.push(line)
  originalError(...args)
}

const calls = []
const flowList = [
  { id: 'flow-1', name: '审批规则', description: '', updatedAt: '2026-11-25T12:00:00.000Z', nodes: 4, edges: 3, modules: 1 },
  { id: 'flow-2', name: '例外处理', description: '', updatedAt: '2026-11-24T12:00:00.000Z', nodes: 3, edges: 2, modules: 1 },
]
const moduleList = [
  {
    key: 'flow-2:m9',
    flowId: 'flow-2',
    flowName: '例外处理',
    moduleId: 'm9',
    name: '指标计算',
    nodeCount: 2,
    nodes: [
      { id: 'm9', type: 'module', parentId: null, pos: { x: 0, y: 0 }, data: { label: '指标计算' } },
      { id: 'c9', type: 'calc', parentId: 'm9', pos: { x: 0, y: 80 }, data: { label: '指标', expr: '指标 = 基数 * 系数' } },
    ],
    edges: [],
  },
]
window.fetch = async (path, options) => {
  const url = String(path)
  calls.push({ path: url, options })
  if (url.includes('/aimrule/api/flows/delete')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, flows: [flowList[0]] }) }
  }
  if (url.includes('/aimrule/api/flows') && options && options.method === 'POST') {
    return { ok: true, status: 200, json: async () => ({ ok: true, flow: 'flow-2', flows: flowList }) }
  }
  if (url.includes('/aimrule/api/flows')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, flows: flowList }) }
  }
  if (url.includes('/aimrule/api/modules/detect')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        candidates: [
          {
            name: '例外处理',
            reason: '两个流程图都出现同一组判断与例外动作',
            occurrences: [
              { flowId: 'flow-2', flowName: '例外处理', nodeIds: ['m9', 'c9'] },
              { flowId: 'flow-1', flowName: '审批规则', nodeIds: ['m1', 'n3'] },
            ],
          },
        ],
      }),
    }
  }
  if (url.includes('/aimrule/api/modules/extract')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, flowId: 'flow-2', moduleId: 'm_new' }) }
  }
  if (url.includes('/aimrule/api/modules')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, modules: moduleList }) }
  }
  if (url.includes('/aimrule/api/workspace/tree')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        entries: [
          { path: 'docs', name: 'docs', type: 'dir' },
          { path: 'docs/policy.md', name: 'policy.md', type: 'file', size: 128 },
        ],
      }),
    }
  }
  if (url.includes('/aimrule/api/tests/generate')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        cases: [{ id: 'ai_1', name: 'AI 生成用例', rule: 'n2', inputs: { 状态: '例外' }, expect: {} }],
        defaults: { 状态: '例外', 基数: 100, 系数: 0.3 },
        notes: [],
      }),
    }
  }
  if (url.includes('/aimrule/api/state') && (!options || options.method !== 'PUT')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, state: demo, flow: 'flow-1', flows: flowList }) }
  }
  if (url.includes('/aimrule/api/state')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, flows: flowList }) }
  }
  if (url.includes('/aimrule/api/generate')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, state: demo, flow: 'flow-1', flows: flowList, attempts: 1, notes: [] }),
    }
  }
  if (url.includes('/aimrule/api/transcript')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        text: '【用户】\n当状态为例外时转人工复核\n\n【助手】\n明白，会保留例外分支。',
        messages: 2,
        chars: 34,
        items: [
          { role: '用户', text: '当状态为例外时转人工复核', seq: 1, time: 1795581000000 },
          { role: '助手', text: '明白，会保留例外分支。', seq: 2, time: 1795581001000 },
        ],
      }),
    }
  }
  return { ok: true, status: 200, json: async () => ({ ok: true, sessionId: 'sess-1' }) }
}
globalThis.fetch = window.fetch

const React = (await import('/Users/kuangjixiang/node_modules/react/index.js')).default
const { createRoot } = await import('/Users/kuangjixiang/node_modules/react-dom/client.js')
const ReactDOM = (await import('/Users/kuangjixiang/node_modules/react-dom/index.js')).default
const { mount, mountTab } = await import(pathToFileURL(join(out, 'entry.mjs')).href)
const Page = mount(React)
const tabApi = mountTab(React, ReactDOM)

const container = window.document.getElementById('root')
const root = createRoot(container)
const useSessions = (selector) =>
  selector({
    byId: {
      'sess-1': { id: 'sess-1', updatedAt: 200, cwd: '/tmp/proj', title: '审批规则会话', running: false },
      'sess-0': { id: 'sess-0', updatedAt: 100, cwd: '/tmp/old', running: false },
    },
  })
const useWorkspaces = (selector) =>
  selector({
    items: [
      { workspaceId: 'w-other', path: '/tmp/old', title: '旧项目' },
      { workspaceId: 'w-proj', path: '/tmp/proj', title: '审批项目' },
    ],
  })
const openedSources = []
const insertedContexts = []
await React.act(async () => {
  root.render(
    React.createElement(Page, {
      mode: 'tab',
      useSessions,
      useWorkspaces,
      readCurrentSession: () => 'sess-1',
      openSource: (location) => openedSources.push(location),
      insertToConversation: (text) => {
        insertedContexts.push(text)
        return 'inserted'
      },
    }),
  )
})
await React.act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 120))
})

const html = container.innerHTML
const checks = [
  ['page root', html.includes('aimrule-root')],
  ['project title', html.includes('审批规则')],
  ['judge node', html.includes('是否命中例外')],
  ['module node', html.includes('例外处理')],
  ['edge labels', html.includes('aimrule-edge-label')],
  ['top toolbar', html.includes('aimrule-top-tools')],
  ['no in-tab chat', !html.includes('aimrule-chatbar') && !html.includes('aimrule-composer')],
  ['flow switcher', html.includes('aimrule-title-more')],
  ['sync status', html.includes('已同步')],
  ['style tag', html.includes('aimrule-node{')],
]

let failed = 0

/* ------------------------------------------------------ node shapes */

const shapeNames = [...container.querySelectorAll('.aimrule-node')].map((node) => node.getAttribute('data-shape'))
const allShaped = [...container.querySelectorAll('.aimrule-node')].every(
  (node) => node.querySelector('.aimrule-node-shape') && node.querySelectorAll('.aimrule-node-shape > *').length > 0,
)
const distinctShapes = new Set(shapeNames).size
console.log(`${allShaped && distinctShapes >= 4 ? 'PASS' : 'FAIL'} node types render distinct dsh-flow style shapes`)
if (!(allShaped && distinctShapes >= 4)) failed += 1

/* ----------------------------------------------------- project selection */

const projectTrigger = container.querySelector('.aimrule-workspace-trigger')
const projectValue = projectTrigger ? projectTrigger.textContent : ''
console.log(`${projectValue.includes('审批项目') ? 'PASS' : 'FAIL'} project defaults to the most recent session workspace`)
if (!projectValue.includes('审批项目')) failed += 1
const projectScopedCall = calls.some((call) => call.path.includes('/aimrule/api/state?project=' + encodeURIComponent('/tmp/proj')))
console.log(`${projectScopedCall ? 'PASS' : 'FAIL'} state is requested per project`)
if (!projectScopedCall) failed += 1

const findButton = (label) => [...container.querySelectorAll('button')].find((button) => (button.textContent || '').includes(label))

async function openNodeProperties(id) {
  const card = container.querySelector(`[data-node-id="${id}"]`)
  if (!card) throw new Error(`node ${id} not found`)
  await React.act(async () => {
    card.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 700, clientY: 300 }))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  const menu = container.querySelector('.aimrule-node-menu')
  const property = menu ? [...menu.querySelectorAll('button')].find((button) => (button.textContent || '').includes('属性')) : null
  if (!property) throw new Error('node property menu item missing')
  await React.act(async () => {
    property.click()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

/* ------------------------------------------------ canvas edge scrolling */

const stageEl = container.querySelector('.aimrule-stage')
stageEl.getBoundingClientRect = () => ({ left: 0, top: 0, right: 600, bottom: 420, width: 600, height: 420, x: 0, y: 0 })
await React.act(async () => {
  window.dispatchEvent(new window.Event('resize'))
  await new Promise((resolve) => setTimeout(resolve, 30))
})
const scrollbar = container.querySelector('.aimrule-hscroll')
const thumb = container.querySelector('.aimrule-hscroll-thumb')
const transformBefore = container.querySelector('.aimrule-world').style.transform
await React.act(async () => {
  stageEl.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }))
  window.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: 596, clientY: 200 }))
  await new Promise((resolve) => setTimeout(resolve, 300))
})
const transformEarly = container.querySelector('.aimrule-world').style.transform
await React.act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 900))
})
const transformAfter = container.querySelector('.aimrule-world').style.transform
const edgeScrolled = Boolean(scrollbar && thumb) && transformEarly === transformBefore && transformAfter !== transformBefore
console.log(`${edgeScrolled ? 'PASS' : 'FAIL'} multi-select at the canvas edge scrolls horizontally after the dwell`)
if (!edgeScrolled) failed += 1
await React.act(async () => {
  window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }))
  await new Promise((resolve) => setTimeout(resolve, 30))
})

const transformBeforeHover = container.querySelector('.aimrule-world').style.transform
await React.act(async () => {
  stageEl.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: 596, clientY: 200 }))
  await new Promise((resolve) => setTimeout(resolve, 700))
})
const hoverScrolled = container.querySelector('.aimrule-world').style.transform !== transformBeforeHover
console.log(`${hoverScrolled ? 'FAIL' : 'PASS'} hovering the edge alone does not scroll`)
if (hoverScrolled) failed += 1

/* ---------------------------------------------------- edge dragging */

const edgeHit = container.querySelector('[data-edge-id="e1"] .aimrule-edge-hit')
const edgePath = () => container.querySelector('[data-edge-id="e1"] .aimrule-edge')?.getAttribute('d')
const edgeBefore = edgePath()
await React.act(async () => {
  edgeHit.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 480, clientY: 200 }))
  window.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: 520, clientY: 250 }))
  window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }))
  await new Promise((resolve) => setTimeout(resolve, 30))
})
const edgeAfter = edgePath()
const edgeDragged =
  Boolean(edgeHit) &&
  edgeBefore !== edgeAfter &&
  Boolean(container.querySelector('.aimrule-edge-handle')) &&
  !container.querySelector('.aimrule-inspector')
console.log(`${edgeDragged ? 'PASS' : 'FAIL'} dragging a connection line bends it without opening the drawer`)
if (!edgeDragged) failed += 1

await React.act(async () => {
  edgeHit.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 520, clientY: 250 }))
  await new Promise((resolve) => setTimeout(resolve, 20))
})
const edgeMenu = container.querySelector('.aimrule-edge-menu')
const edgeMenuNoDrawer = Boolean(edgeMenu) && !container.querySelector('.aimrule-inspector')
await React.act(async () => {
  const property = edgeMenu ? [...edgeMenu.querySelectorAll('button')].find((button) => (button.textContent || '').includes('属性')) : null
  if (property) property.click()
  await new Promise((resolve) => setTimeout(resolve, 20))
})
const edgeInspector = container.querySelector('.aimrule-inspector h3')
const edgeProperties = edgeMenuNoDrawer && Boolean(edgeInspector && edgeInspector.textContent.includes('连线属性'))
console.log(`${edgeProperties ? 'PASS' : 'FAIL'} edge properties open only from the right-click menu`)
if (!edgeProperties) failed += 1
await React.act(async () => {
  stageEl.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 2, clientY: 2 }))
  window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }))
  await new Promise((resolve) => setTimeout(resolve, 20))
})

/* ---------------------------------------------------- layout directions */

const layoutButton = () => container.querySelector('.aimrule-layout-wrap button')
const nodeBox = (id) => {
  const element = container.querySelector(`[data-node-id="${id}"]`)
  return element ? { left: parseFloat(element.style.left), top: parseFloat(element.style.top) } : null
}
await React.act(async () => {
  layoutButton().click()
  await new Promise((resolve) => setTimeout(resolve, 20))
})
const layoutMenu = container.querySelector('.aimrule-layout-menu')
await React.act(async () => {
  const vertical = layoutMenu ? [...layoutMenu.querySelectorAll('button')].find((button) => (button.textContent || '').includes('纵向布局')) : null
  if (vertical) vertical.click()
  await new Promise((resolve) => setTimeout(resolve, 80))
})
const startBox = nodeBox('n1')
const secondBox = nodeBox('n2')
const verticalLayout = Boolean(startBox && secondBox && startBox.left === secondBox.left && secondBox.top > startBox.top)
console.log(`${verticalLayout ? 'PASS' : 'FAIL'} vertical layout stacks the flow top-to-bottom`)
if (!verticalLayout) failed += 1

await React.act(async () => {
  layoutButton().click()
  await new Promise((resolve) => setTimeout(resolve, 20))
})
await React.act(async () => {
  const horizontal = [...container.querySelectorAll('.aimrule-layout-menu button')].find((button) => (button.textContent || '').includes('横向布局'))
  if (horizontal) horizontal.click()
  await new Promise((resolve) => setTimeout(resolve, 80))
})
const startBoxH = nodeBox('n1')
const secondBoxH = nodeBox('n2')
const horizontalLayout = Boolean(startBoxH && secondBoxH && startBoxH.top === secondBoxH.top && secondBoxH.left > startBoxH.left)
console.log(`${horizontalLayout ? 'PASS' : 'FAIL'} horizontal layout keeps the flow left-to-right`)
if (!horizontalLayout) failed += 1

await React.act(async () => {
  layoutButton().click()
  await new Promise((resolve) => setTimeout(resolve, 20))
})
await React.act(async () => {
  const vertical = [...container.querySelectorAll('.aimrule-layout-menu button')].find((button) => (button.textContent || '').includes('纵向布局'))
  if (vertical) vertical.click()
  await new Promise((resolve) => setTimeout(resolve, 80))
})
const verticalBar = container.querySelector('.aimrule-vscroll')
const transformBeforeVertical = container.querySelector('.aimrule-world').style.transform
await React.act(async () => {
  stageEl.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }))
  window.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: 300, clientY: 416 }))
  await new Promise((resolve) => setTimeout(resolve, 1150))
})
const transformAfterVertical = container.querySelector('.aimrule-world').style.transform
const verticalScrolled = Boolean(verticalBar) && transformAfterVertical !== transformBeforeVertical
console.log(`${verticalScrolled ? 'PASS' : 'FAIL'} multi-select at the bottom edge scrolls vertically after the dwell`)
if (!verticalScrolled) failed += 1
await React.act(async () => {
  window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }))
  await new Promise((resolve) => setTimeout(resolve, 30))
})

/* --------------------------------------------- drawer waits for release */

await React.act(async () => {
  const fit = [...container.querySelectorAll('button')].find((button) => (button.textContent || '').trim() === '⤢')
  if (fit) fit.click()
  await new Promise((resolve) => setTimeout(resolve, 40))
  stageEl.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 2, clientY: 2 }))
  window.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: 520, clientY: 360 }))
  await new Promise((resolve) => setTimeout(resolve, 30))
})
const drawerDuringDrag = Boolean(container.querySelector('.aimrule-inspector'))
const selectedDuringDrag = container.querySelectorAll('.aimrule-node[data-selected="true"]').length
const transformBeforeMarqueeScroll = container.querySelector('.aimrule-world').style.transform
await React.act(async () => {
  stageEl.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: 596, clientY: 200 }))
  await new Promise((resolve) => setTimeout(resolve, 1150))
})
const transformAfterMarqueeScroll = container.querySelector('.aimrule-world').style.transform
const marqueeScrolled = transformAfterMarqueeScroll !== transformBeforeMarqueeScroll
await React.act(async () => {
  window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }))
  await new Promise((resolve) => setTimeout(resolve, 30))
})
const drawerAfterRelease = Boolean(container.querySelector('.aimrule-inspector'))
await openNodeProperties('n2')
const propertyTitle = container.querySelector('.aimrule-inspector h3')
const propertyOpened = Boolean(propertyTitle && propertyTitle.textContent.includes('个节点'))
const drawerDeferred = !drawerDuringDrag && selectedDuringDrag >= 2 && !drawerAfterRelease && marqueeScrolled && propertyOpened
console.log(`${drawerDeferred ? 'PASS' : 'FAIL'} multi-select scrolls at the edge without opening the drawer until Properties is chosen`)
if (!drawerDeferred) failed += 1

/* ------------------------------------------------------ node type manager */

const addMenuButton = () => container.querySelector('.aimrule-tool-add')
const addMenuText = () => {
  const menu = container.querySelector('.aimrule-add-menu')
  return menu ? menu.textContent || '' : ''
}
await React.act(async () => {
  addMenuButton().click()
  await new Promise((resolve) => setTimeout(resolve, 20))
})
const optionalHiddenByDefault = !addMenuText().includes('数据库')
await React.act(async () => {
  const manage = [...container.querySelectorAll('.aimrule-add-menu button')].find((button) => (button.textContent || '').includes('管理节点类型'))
  if (manage) manage.click()
  await new Promise((resolve) => setTimeout(resolve, 20))
})
const typeModal = container.querySelector('.aimrule-type-modal')
await React.act(async () => {
  const row = typeModal ? [...typeModal.querySelectorAll('label.aimrule-type-row')].find((item) => (item.textContent || '').includes('数据库')) : null
  const input = row ? row.querySelector('input') : null
  if (input) input.click()
  await new Promise((resolve) => setTimeout(resolve, 20))
})
await React.act(async () => {
  findButton('完成').click()
  await new Promise((resolve) => setTimeout(resolve, 20))
})
await React.act(async () => {
  addMenuButton().click()
  await new Promise((resolve) => setTimeout(resolve, 20))
})
const optionalShownAfterEnable = addMenuText().includes('数据库')
await React.act(async () => {
  const database = [...container.querySelectorAll('.aimrule-add-menu button')].find((button) => (button.textContent || '').includes('数据库'))
  if (database) database.click()
  await new Promise((resolve) => setTimeout(resolve, 20))
})
const injected = container.querySelector('[data-type="database"]')
const databaseShape = injected && injected.getAttribute('data-shape') === 'cylinder' && Boolean(injected.querySelector('.aimrule-node-shape ellipse'))
if (injected) await openNodeProperties(injected.getAttribute('data-node-id'))
const dbSelect = [...container.querySelectorAll('.aimrule-inspector select')].find((select) => select.value === 'database')
const typeManagerReady = optionalHiddenByDefault && Boolean(typeModal) && optionalShownAfterEnable && Boolean(injected && dbSelect)
console.log(`${typeManagerReady ? 'PASS' : 'FAIL'} optional node types stay off until enabled, then can be added`)
if (!typeManagerReady) failed += 1

/* ------------------------------------------------------- sidebar tab API */

const definition = tabApi.aimruleTabDefinition()
const definitionReady =
  definition.id === '@aimrule/dsh-plugin-flow' &&
  definition.kind === 'aimrule' &&
  definition.priority === 'extension' &&
  definition.keepMounted === true &&
  Array.isArray(definition.guide) &&
  definition.guide.length === 1 &&
  definition.guide[0].title() === '业务规则流程图'
console.log(`${definitionReady ? 'PASS' : 'FAIL'} sidebar tab type declares one flowchart guide entry`)
if (!definitionReady) failed += 1

/* ----------------------------------------------------- plugin wiring */

const tabDefinitions = []
const slotRegistrations = []
const fakeCtx = {
  effect(fn) {
    const disposer = fn()
    return typeof disposer === 'function' ? disposer : () => {}
  },
  sidebarRightTabs: {
    register(definition) {
      tabDefinitions.push(definition)
      return () => {}
    },
  },
  slots: {
    inject(owner, callback) {
      callback()
    },
    register(options, component) {
      slotRegistrations.push({ options, component })
      return () => {}
    },
  },
  get() {
    return undefined
  },
}
tabApi.createPlugin().apply(fakeCtx)
const bodySlot = slotRegistrations.find((item) => item.options.name === 'sidebar.right.pane.tab')
const titleSlot = slotRegistrations.find((item) => item.options.name === 'sidebar.right.pane.tab.title')
const wired =
  tabDefinitions.length === 1 &&
  tabDefinitions[0].kind === tabApi.AIMRULE_TAB_KIND &&
  Boolean(bodySlot && bodySlot.options.key === tabApi.AIMRULE_TAB_ID) &&
  Boolean(titleSlot && titleSlot.options.key === tabApi.AIMRULE_TAB_ID)
console.log(`${wired ? 'PASS' : 'FAIL'} plugin registers the tab type, body, and chip title`)
if (!wired) failed += 1

const openedResources = []
const sidebarClient = {
  get(service) {
    if (service === 'sidebarRight') {
      return {
        openResource(address, options) {
          openedResources.push({ address, options })
        },
      }
    }
    return undefined
  },
}
tabApi.openSourceInSidebar(sidebarClient, 'sess-1', { file: 'src/policy.ts', line: 12 })
const addressOk =
  openedResources.length === 1 &&
  openedResources[0].address === 'dsh-resource://file/session/sess-1/src/policy.ts' &&
  openedResources[0].options.params.line === 12
console.log(`${addressOk ? 'PASS' : 'FAIL'} node location opens the session file address at its line`)
if (!addressOk) failed += 1

const locatePayloads = []
const originalFetch = globalThis.fetch
globalThis.fetch = async (url, options) => {
  if (String(url).includes('/aimrule/api/locate')) {
    locatePayloads.push(JSON.parse(options.body))
    return { ok: true, status: 200, json: async () => ({ ok: true, line: 87, endLine: 88, matched: true }) }
  }
  return originalFetch(url, options)
}
const openedBeforeReanchor = openedResources.length
await tabApi.openSourceInSidebar(sidebarClient, 'sess-1', { file: 'src/policy.ts', line: 12, quote: 'if (total > limit) {' }, '/tmp/proj')
globalThis.fetch = originalFetch
const reanchored =
  openedResources.length === openedBeforeReanchor + 1 &&
  openedResources[openedResources.length - 1].options.params.line === 87 &&
  locatePayloads[0] &&
  locatePayloads[0].path === 'src/policy.ts' &&
  locatePayloads[0].project === '/tmp/proj'
console.log(`${reanchored ? 'PASS' : 'FAIL'} locate re-anchors a moved quote before opening the preview`)
if (!reanchored) failed += 1

const strictClient = new Proxy(
  {},
  {
    get(_target, property) {
      if (property === 'get') {
        return (service) =>
          service === 'sidebarRight'
            ? { openResource() {}, active: () => null }
            : undefined
      }
      throw new Error(`cannot get property "${String(property)}" without inject`)
    },
  },
)
let strictLocateOk = true
try {
  await tabApi.openSourceInSidebar(strictClient, 'sess-1', { file: 'src/policy.ts', line: 12 })
} catch {
  strictLocateOk = false
}
console.log(`${strictLocateOk ? 'PASS' : 'FAIL'} locate reads optional services through ctx.get, not properties`)
if (!strictLocateOk) failed += 1
const invokedCommands = []
const navigatorClient = {
  get(service) {
    if (service === 'sidebarRight') {
      return {
        openResource() {},
        active() {
          return { contentId: 'dsh-resource://file/session/sess-1/src/policy.ts' }
        },
      }
    }
    if (service === 'shortcuts') {
      return {
        invoke(id, context) {
          invokedCommands.push({ id, context })
        },
      }
    }
    return undefined
  },
}
tabApi.openSourceInSidebar(navigatorClient, 'sess-1', { file: 'src/policy.ts', line: 12 })
await new Promise((resolve) => setTimeout(resolve, 420))
const navigatorRevealed = invokedCommands.length === 1 && invokedCommands[0].id === 'workspace.files'
console.log(`${navigatorRevealed ? 'PASS' : 'FAIL'} file preview reveals the workspace navigator beside the opened line`)
if (!navigatorRevealed) failed += 1


let composerMode = 'insert'
const composerInput = {
  text: '',
  draft: '',
  focused: false,
  insertQuote(text) {
    this.text = text
    return composerMode === 'insert'
  },
  setDraft(text) {
    this.draft = text
  },
  focus() {
    this.focused = true
  },
  state: {
    get() {
      return { draft: composerMode === 'append' ? 'existing instruction' : '' }
    },
  },
}
const composerClient = {
  get(service) {
    if (service === 'sessions') {
      return {
        scope: () => ({ session: 'sess-1' }),
      }
    }
    if (service === 'conversation') {
      return {
        input: {
          for: () => composerInput,
        },
      }
    }
    return undefined
  },
}
const insertMode = tabApi.insertIntoMainComposer(composerClient, 'sess-1', '【AimRule 节点】n2')
const firstComposerText = composerInput.text
composerMode = 'append'
const appendMode = tabApi.insertIntoMainComposer(composerClient, 'sess-1', '第二条上下文')
const composerInserted =
  insertMode === 'inserted' &&
  firstComposerText === '【AimRule 节点】n2' &&
  appendMode === 'appended' &&
  composerInput.draft.includes('existing instruction') &&
  composerInput.draft.includes('第二条上下文') &&
  composerInput.focused
console.log(`${composerInserted ? 'PASS' : 'FAIL'} composer insertion quotes, appends, and focuses the main input`)
if (!composerInserted) failed += 1


/* ------------------------------------------------------- node sources */

const nodeSource = container.querySelector('[data-node-id="n2"] .aimrule-node-src-link')
await React.act(async () => {
  if (!nodeSource) throw new Error('node source link missing')
  nodeSource.click()
})
const sourceOpened = openedSources[0] && openedSources[0].file === 'src/policy.ts' && openedSources[0].line === 12
console.log(`${sourceOpened ? 'PASS' : 'FAIL'} clicking a node source link opens the file at its line`)
if (!sourceOpened) failed += 1

await React.act(async () => {
  stageEl.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 2, clientY: 2 }))
  window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }))
  await new Promise((resolve) => setTimeout(resolve, 20))
})
await openNodeProperties('n2')
const fileInput = [...container.querySelectorAll('.aimrule-inspector input')].find((input) => input.value === 'src/policy.ts')
const lineInput = [...container.querySelectorAll('.aimrule-inspector input[type="number"]')].find((input) => String(input.value) === '12')
console.log(`${fileInput && lineInput ? 'PASS' : 'FAIL'} inspector exposes the node's code location`)
if (!(fileInput && lineInput)) failed += 1
await React.act(async () => {
  findButton('定位').click()
})
const inspectorOpened = openedSources[1] && openedSources[1].file === 'src/policy.ts'
console.log(`${inspectorOpened ? 'PASS' : 'FAIL'} inspector locate button opens the recorded line`)
if (!inspectorOpened) failed += 1

await React.act(async () => {
  findButton('选择').click()
  await new Promise((resolve) => setTimeout(resolve, 30))
})
const sourceModal = container.querySelector('.aimrule-source-modal')
const sourceTreeLoaded = calls.some((call) => call.path.includes('/aimrule/api/workspace/tree'))
console.log(`${sourceModal && sourceTreeLoaded ? 'PASS' : 'FAIL'} source picker opens the workspace tree`)
if (!(sourceModal && sourceTreeLoaded)) failed += 1
await React.act(async () => {
  const row = [...container.querySelectorAll('.aimrule-source-tree .aimrule-tree-row')].find((item) => (item.textContent || '').includes('policy.md'))
  if (row) row.click()
})
const sourcePicked = !container.querySelector('.aimrule-source-modal') && (container.innerHTML || '').includes('policy.md')
console.log(`${sourcePicked ? 'PASS' : 'FAIL'} picking a workspace file records it on the node`)
if (!sourcePicked) failed += 1



/* ---------------------------------------------------- canvas pan + menu */

const stage = container.querySelector('.aimrule-stage')
const worldTransform = () => container.querySelector('.aimrule-world').style.transform
await React.act(async () => {
  container.querySelector('.aimrule-tool-pan').click()
})
const handState =
  stage.getAttribute('data-tool') === 'hand' &&
  container.querySelector('.aimrule-tool-pan').getAttribute('data-active') === 'true'
const handCursor = window.getComputedStyle(stage).cursor
const handReady = handState && (handCursor === 'grab' || handCursor === '')
console.log(`${handReady ? 'PASS' : 'FAIL'} hand tool applies a grab cursor to the canvas`)
if (!handReady) failed += 1
const beforePan = worldTransform()
await React.act(async () => {
  stage.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }))
  window.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: 60, clientY: 50 }))
  window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }))
})
const panned = beforePan !== worldTransform()
await React.act(async () => {
  container.querySelector('.aimrule-tool-pan').click()
})
console.log(`${panned ? 'PASS' : 'FAIL'} hand tool pans the canvas`)
if (!panned) failed += 1

await React.act(async () => {
  stage.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 120, clientY: 120 }))
})
const canvasMenu = container.querySelector('.aimrule-canvas-menu')
const nodesBeforeAdd = container.querySelectorAll('[data-node-id]').length
await React.act(async () => {
  const action = [...(canvasMenu ? canvasMenu.querySelectorAll('button') : [])].find((button) => (button.textContent || '').trim() === '动作')
  if (action) action.click()
})
const addedNode = container.querySelectorAll('[data-node-id]').length === nodesBeforeAdd + 1 && !container.querySelector('.aimrule-canvas-menu')
console.log(`${canvasMenu && addedNode ? 'PASS' : 'FAIL'} blank context menu creates a node`)
if (!(canvasMenu && addedNode)) failed += 1

await React.act(async () => {
  const card = container.querySelector('[data-node-id="n1"]')
  card.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }))
  window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }))
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'c', metaKey: true, bubbles: true }))
})
await React.act(async () => {
  stage.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 300, clientY: 300 }))
})
const nodesBeforePaste = container.querySelectorAll('[data-node-id]').length
await React.act(async () => {
  const paste = [...container.querySelectorAll('.aimrule-canvas-menu button')].find((button) => (button.textContent || '').includes('粘贴'))
  if (paste) paste.click()
})
const pastedNode = container.querySelectorAll('[data-node-id]').length === nodesBeforePaste + 1
console.log(`${pastedNode ? 'PASS' : 'FAIL'} copied nodes can be pasted from the blank menu`)
if (!pastedNode) failed += 1

/* ------------------------------------------------ selection + node menu */

await React.act(async () => {
  const card = container.querySelector('[data-node-id="n2"]')
  if (!card) throw new Error('judge card not found')
  card.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }))
  window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }))
})
const drawerClosedOnClick = !container.querySelector('.aimrule-inspector')
await openNodeProperties('n2')
const inspectorVisible = Boolean(container.querySelector('.aimrule-inspector'))
const noInTabChat = !container.innerHTML.includes('aimrule-chatbar')
console.log(`${drawerClosedOnClick && inspectorVisible && noInTabChat ? 'PASS' : 'FAIL'} selecting a node keeps the drawer closed until Properties is chosen`)
if (!(drawerClosedOnClick && inspectorVisible && noInTabChat)) failed += 1

const nudgedBefore = parseFloat(container.querySelector('[data-node-id="n2"]').style.left)
await React.act(async () => {
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
})
const nudgedAfter = parseFloat(container.querySelector('[data-node-id="n2"]').style.left)
console.log(`${nudgedAfter === nudgedBefore + 1 ? 'PASS' : 'FAIL'} arrow keys nudge the selected node`)
if (nudgedAfter !== nudgedBefore + 1) failed += 1

await React.act(async () => {
  stage.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 1200, clientY: 700 }))
  window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }))
})
await React.act(async () => {
  const card = container.querySelector('[data-node-id="n2"]')
  card.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 700, clientY: 300 }))
})
const nodeMenu = container.querySelector('.aimrule-node-menu')
const noInspector = !container.querySelector('.aimrule-inspector')
const menuText = nodeMenu ? nodeMenu.textContent || '' : ''
const hasMenuItems = ['复制', '插入主对话', '合并模块'].every((label) => menuText.includes(label))
const mergeDisabled = Boolean(nodeMenu && [...nodeMenu.querySelectorAll('button')].find((button) => (button.textContent || '').includes('合并模块') || button.disabled))
await React.act(async () => {
  const add = nodeMenu ? [...nodeMenu.querySelectorAll('button')].find((button) => (button.textContent || '').includes('插入主对话')) : null
  if (add) add.click()
  await new Promise((resolve) => setTimeout(resolve, 20))
})
const nodeContext = insertedContexts[0] || ''
const contextInserted =
  nodeContext.includes('是否命中例外') &&
  nodeContext.includes('位置：') &&
  nodeContext.includes('flow=flow-1') &&
  !container.querySelector('.aimrule-node-menu')
console.log(`${nodeMenu && noInspector && hasMenuItems ? 'PASS' : 'FAIL'} node right-click shows copy/insert/merge without node details`)
if (!(nodeMenu && noInspector && hasMenuItems)) failed += 1
console.log(`${contextInserted ? 'PASS' : 'FAIL'} node context is inserted straight into the main composer`)
if (!contextInserted) failed += 1


await React.act(async () => {
  container.querySelector('.aimrule-more-trigger').click()
})
const moreMenu = container.querySelector('.aimrule-more-menu')
await React.act(async () => {
  const add = moreMenu ? [...moreMenu.querySelectorAll('button')].find((button) => (button.textContent || '').includes('插入画布上下文')) : null
  if (add) add.click()
  await new Promise((resolve) => setTimeout(resolve, 20))
})
const canvasContext = insertedContexts[1] || ''
const canvasContextInserted =
  canvasContext.includes('flow=flow-1') && canvasContext.includes('审批规则') && canvasContext.includes('规模：')
console.log(`${canvasContextInserted ? 'PASS' : 'FAIL'} the canvas menu inserts flow context into the main composer`)
if (!canvasContextInserted) failed += 1

await React.act(async () => {
  stage.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 0, clientY: 0 }))
  window.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: 1400, clientY: 400 }))
  window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }))
})
const marqueeSelected = container.querySelectorAll('.aimrule-node[data-selected="true"]').length
await openNodeProperties('n2')
const inspectorCount = container.querySelector('.aimrule-inspector h3')
await React.act(async () => {
  const card = container.querySelector('[data-node-id="n2"]')
  card.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 700, clientY: 300 }))
})
const multiMenu = container.querySelector('.aimrule-node-menu')
const multiTitle = multiMenu ? multiMenu.querySelector('.aimrule-canvas-menu-title').textContent : ''
const mergeEnabled = Boolean(multiMenu && [...multiMenu.querySelectorAll('button')].find((button) => (button.textContent || '').includes('合并模块') && !button.disabled))

console.log(`${marqueeSelected >= 2 && inspectorCount && inspectorCount.textContent.includes('个节点') ? 'PASS' : 'FAIL'} marquee selects multiple nodes`)
if (!(marqueeSelected >= 2 && inspectorCount && inspectorCount.textContent.includes('个节点'))) failed += 1
console.log(`${multiTitle.includes('个节点') && mergeEnabled ? 'PASS' : 'FAIL'} multi-selection menu enables merge`)
if (!(multiTitle.includes('个节点') && mergeEnabled)) failed += 1

await React.act(async () => {
  const mask = container.querySelector('.aimrule-flow-mask')
  if (mask) mask.click()
})
await React.act(async () => {
  stage.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, clientX: 900, clientY: 700 }))
})
const doubleClickMenu = container.querySelector('.aimrule-canvas-menu')
const doubleClickTitle = doubleClickMenu ? doubleClickMenu.querySelector('.aimrule-canvas-menu-title') : null
const doubleClickOpened = Boolean(doubleClickTitle && doubleClickTitle.textContent.includes('新建节点'))
await React.act(async () => {
  const mask = container.querySelector('.aimrule-flow-mask')
  if (mask) mask.click()
})
console.log(`${doubleClickOpened ? 'PASS' : 'FAIL'} double-clicking empty canvas opens the node menu`)
if (!doubleClickOpened) failed += 1
await React.act(async () => {
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
})

/* ---------------------------------------------------------- test cases */

await React.act(async () => {
  findButton('测试').click()
})
const testsModal = container.innerHTML.includes('测试验证')
console.log(`${testsModal ? 'PASS' : 'FAIL'} test modal opens`)
if (!testsModal) failed += 1

await React.act(async () => {
  findButton('✦ AI 生成').click()
  await new Promise((resolve) => setTimeout(resolve, 40))
})
const aiCases = container.querySelectorAll('.aimrule-case').length
const aiCall = calls.find((call) => call.path.includes('/aimrule/api/tests/generate'))
let aiPayload = null
try {
  aiPayload = aiCall ? JSON.parse(aiCall.options.body) : null
} catch {
  aiPayload = null
}
const aiGenerated = Boolean(aiCases === 1 && aiPayload && Array.isArray(aiPayload.doc && aiPayload.doc.nodes) && aiPayload.flow === 'flow-1')
console.log(`${aiGenerated ? 'PASS' : 'FAIL'} AI generates test cases from the current canvas`)
if (!aiGenerated) failed += 1

await React.act(async () => {
  findButton('从画布生成用例').click()
})
const caseCount = container.querySelectorAll('.aimrule-case').length
console.log(`${caseCount === 2 ? 'PASS' : 'FAIL'} generates one case pair (${caseCount})`)
if (caseCount !== 2) failed += 1

await React.act(async () => {
  findButton('全部运行').click()
  await new Promise((resolve) => setTimeout(resolve, 820))
})
const badges = [...container.querySelectorAll('.aimrule-badge')].map((node) => node.textContent)
console.log(`case statuses: ${JSON.stringify(badges)}`)
const ran = badges.length === 2 && badges.every((text) => text === '跑通')
console.log(`${ran ? 'PASS' : 'FAIL'} runs every generated case`)
if (!ran) failed += 1

const persisted = calls.some(
  (call) => call.options && call.options.method === 'PUT' && String(call.options.body).includes('"tests"'),
)
console.log(`${persisted ? 'PASS' : 'FAIL'} test cases persist into the document`)
if (!persisted) failed += 1

const casesBeforeDelete = container.querySelectorAll('.aimrule-case').length
await React.act(async () => {
  const remove = container.querySelector('.aimrule-case-delete')
  if (remove) remove.click()
})
const casesAfterDelete = container.querySelectorAll('.aimrule-case').length
console.log(`${casesBeforeDelete === 2 && casesAfterDelete === 1 ? 'PASS' : 'FAIL'} a test case can be deleted`)
if (!(casesBeforeDelete === 2 && casesAfterDelete === 1)) failed += 1

/* ------------------------------------------------------- canvas history */

await React.act(async () => {
  container.querySelector('.aimrule-history-btn').click()
  await new Promise((resolve) => setTimeout(resolve, 40))
})
const historyRows = container.querySelectorAll('.aimrule-history-row').length
const historyCurrent = container.querySelector('.aimrule-history-row[data-current=true]')
const historyOk = historyRows === 2 && Boolean(historyCurrent && (historyCurrent.textContent || '').includes('当前'))
await React.act(async () => {
  const close = container.querySelector('.aimrule-modal-head .aimrule-btn')
  if (close) close.click()
})
const historyClosed = !container.querySelector('.aimrule-history-row')
console.log(`${historyOk && historyClosed ? 'PASS' : 'FAIL'} canvas history lists workspace flows`)
if (!(historyOk && historyClosed)) failed += 1

/* ------------------------------------------------- flows + module reuse */

const flowTrigger = container.querySelector('.aimrule-title-more')
await React.act(async () => {
  flowTrigger.click()
})
const flowNames = [...container.querySelectorAll('.aimrule-flow-option-name')].map((node) => node.textContent)
const activeFlow = container.querySelector('.aimrule-flow-option[data-active=true] .aimrule-flow-option-name')
const flowScopedCall = calls.some((call) => call.path.includes('/aimrule/api/state') && call.path.includes('flow=flow-1'))
console.log(`${flowNames.length === 2 && flowNames.includes('审批规则') && activeFlow && activeFlow.textContent === '审批规则' ? 'PASS' : 'FAIL'} flow menu lists the workspace flows`)
if (!(flowNames.length === 2 && flowNames.includes('审批规则') && activeFlow && activeFlow.textContent === '审批规则')) failed += 1
console.log(`${flowScopedCall ? 'PASS' : 'FAIL'} state is requested per flow`)
if (!flowScopedCall) failed += 1
await React.act(async () => {
  const mask = container.querySelector('.aimrule-flow-mask')
  if (mask) mask.click()
})

await React.act(async () => {
  findButton('⋯').click()
})
await React.act(async () => {
  findButton('模块库').click()
  await new Promise((resolve) => setTimeout(resolve, 40))
})
const moduleRows = container.querySelectorAll('.aimrule-module-row').length
const moduleRowButtons = container.querySelectorAll('.aimrule-module-row button').length
console.log(`${moduleRows === 1 && moduleRowButtons === 0 ? 'PASS' : 'FAIL'} full module library is management-only`)
if (!(moduleRows === 1 && moduleRowButtons === 0)) failed += 1
await React.act(async () => {
  const close = container.querySelector('.aimrule-modal-head .aimrule-btn')
  if (close) close.click()
})

/* ---------------------------------------------- quick module picker */

await React.act(async () => {
  container.querySelector('.aimrule-tool-modules').click()
  await new Promise((resolve) => setTimeout(resolve, 40))
})
const quickPanel = Boolean(container.querySelector('.aimrule-module-popover'))
const quickRows = container.querySelectorAll('.aimrule-module-pick').length
const quickDetail = container.querySelector('.aimrule-module-detail')
const quickPreview = Boolean(quickDetail && (quickDetail.textContent || '').includes('指标'))
const moduleSearch = container.querySelector('.aimrule-module-popover input')
const setSearchValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
await React.act(async () => {
  setSearchValue.call(moduleSearch, '基数')
  moduleSearch.dispatchEvent(new window.Event('input', { bubbles: true }))
  await new Promise((resolve) => setTimeout(resolve, 20))
})
const contentRows = container.querySelectorAll('.aimrule-module-pick').length
const contentDetail = container.querySelector('.aimrule-module-detail')
const contentFound = contentRows === 1 && contentDetail && (contentDetail.textContent || '').includes('基数')
console.log(`${quickPreview && contentFound ? 'PASS' : 'FAIL'} module picker previews and searches node content`)
if (!(quickPreview && contentFound)) failed += 1
await React.act(async () => {
  setSearchValue.call(moduleSearch, '')
  moduleSearch.dispatchEvent(new window.Event('input', { bubbles: true }))
  await new Promise((resolve) => setTimeout(resolve, 20))
})
const nodesBeforeQuick = container.querySelectorAll('[data-node-id]').length
await React.act(async () => {
  const row = container.querySelector('.aimrule-module-pick')
  if (row) row.click()
  await new Promise((resolve) => setTimeout(resolve, 30))
})
const quickInserted = container.querySelectorAll('[data-node-id]').length === nodesBeforeQuick + 1 && Boolean(container.querySelector('.aimrule-module-popover'))
const recentGroup = [...container.querySelectorAll('.aimrule-module-group')].some((group) => (group.textContent || '').includes('最近使用'))
console.log(`${recentGroup ? 'PASS' : 'FAIL'} inserted module appears under recent`)
if (!recentGroup) failed += 1
const quickDragRow = container.querySelector('.aimrule-module-pick')
const quickDragData = { effectAllowed: '', dropEffect: '', setData() {}, getData: () => 'flow-2:m9' }
const quickDragStart = new window.Event('dragstart', { bubbles: true, cancelable: true })
Object.defineProperty(quickDragStart, 'dataTransfer', { value: quickDragData })
await React.act(async () => {
  quickDragRow.dispatchEvent(quickDragStart)
})
const nodesBeforeQuickDrag = container.querySelectorAll('[data-node-id]').length
await React.act(async () => {
  const drop = new window.MouseEvent('drop', { bubbles: true, cancelable: true, clientX: 600, clientY: 400 })
  Object.defineProperty(drop, 'dataTransfer', { value: quickDragData })
  stage.dispatchEvent(drop)
  await new Promise((resolve) => setTimeout(resolve, 30))
})
const quickDropped = container.querySelectorAll('[data-node-id]').length === nodesBeforeQuickDrag + 1 && Boolean(container.querySelector('.aimrule-module-popover'))
await React.act(async () => {
  const close = container.querySelector('.aimrule-module-popover-head .aimrule-btn')
  if (close) close.click()
})
const quickClosed = !container.querySelector('.aimrule-module-popover')
console.log(`${quickPanel && quickRows > 0 && quickInserted && quickDropped && quickClosed ? 'PASS' : 'FAIL'} quick module picker inserts and drops modules`)
if (!(quickPanel && quickRows > 0 && quickInserted && quickDropped && quickClosed)) failed += 1

/* ------------------------------------------- module breadcrumb + escape */

await React.act(async () => {
  const moduleCard = container.querySelector('[data-node-id="m1"]')
  moduleCard.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
  window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }))
})
const drawerHiddenOnModuleClick = !container.querySelector('.aimrule-inspector')
await React.act(async () => {
  const moduleCard = container.querySelector('[data-node-id="m1"]')
  moduleCard.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
  window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }))
  moduleCard.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
  window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }))
  moduleCard.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }))
  await new Promise((resolve) => setTimeout(resolve, 30))
})
const crumbs = Boolean(container.querySelector('.aimrule-canvas-crumbs'))
console.log(`${drawerHiddenOnModuleClick ? 'PASS' : 'FAIL'} clicking a module does not open the drawer, so double-click can enter`)
if (!drawerHiddenOnModuleClick) failed += 1
const home = container.querySelector('.aimrule-crumb-home')
await React.act(async () => {
  if (home) home.click()
})
const backAtRoot = !container.querySelector('.aimrule-canvas-crumbs')
console.log(`${crumbs && backAtRoot ? 'PASS' : 'FAIL'} breadcrumb returns from a module to the root canvas`)
if (!(crumbs && backAtRoot)) failed += 1

await React.act(async () => {
  const moduleCard = container.querySelector('[data-node-id="m1"]')
  moduleCard.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }))
})
await React.act(async () => {
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
})
const escapeAtRoot = !container.querySelector('.aimrule-canvas-crumbs')
console.log(`${escapeAtRoot ? 'PASS' : 'FAIL'} Escape goes up one module level`)
if (!escapeAtRoot) failed += 1

/* ---------------------------------------------- AI reuse detection */

await React.act(async () => {
  findButton('⋯').click()
})
await React.act(async () => {
  findButton('模块库').click()
  await new Promise((resolve) => setTimeout(resolve, 40))
})
await React.act(async () => {
  findButton('AI 检测复用').click()
  await new Promise((resolve) => setTimeout(resolve, 40))
})
const candidateRows = container.querySelectorAll('.aimrule-candidate').length
console.log(`${candidateRows === 1 ? 'PASS' : 'FAIL'} AI detection lists reusable candidates`)
if (candidateRows !== 1) failed += 1

await React.act(async () => {
  findButton('抽为模块').click()
  await new Promise((resolve) => setTimeout(resolve, 40))
})
const extractCall = calls.find((call) => call.path.includes('/aimrule/api/modules/extract'))
let extractPayload = null
try {
  extractPayload = extractCall ? JSON.parse(extractCall.options.body) : null
} catch {
  extractPayload = null
}
const extracted = Boolean(extractPayload && extractPayload.flowId === 'flow-2' && extractPayload.nodeIds.length === 2 && extractPayload.name === '例外处理')
console.log(`${extracted ? 'PASS' : 'FAIL'} extraction posts the selected candidate nodes`)
if (!extracted) failed += 1
const candidatesLeft = container.querySelectorAll('.aimrule-candidate').length
console.log(`${candidatesLeft === 0 ? 'PASS' : 'FAIL'} extracted candidate leaves the list`)
if (candidatesLeft !== 0) failed += 1


for (const [name, ok] of checks) {
  if (!ok) failed += 1
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`)
}
console.log(`nodes rendered: ${(html.match(/data-node-id=/g) || []).length}`)
console.log(`edges rendered: ${(html.match(/data-edge-id=/g) || []).length}`)
if (errors.length > 0) {
  console.log('console.error output:')
  for (const line of errors.slice(0, 8)) console.log('  ' + line.slice(0, 400))
}
await React.act(async () => {
  root.unmount()
})
if (failed > 0) {
  console.error(`\n${failed} render check(s) failed`)
  process.exit(1)
}
console.log('\nrender check passed')
process.exit(0)
