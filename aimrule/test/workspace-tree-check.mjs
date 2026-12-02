/**
 * Source picker check: the page hands the complete workspace listing to the
 * native `sidebar.files.tree` Factory, keeps every directory expanded by
 * default, marks the selected node source, and reports truncation.
 *
 * Run: node test/workspace-tree-check.mjs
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

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://127.0.0.1:58998/', pretendToBeVisual: true })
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

const demo = {
  version: 1,
  project: { name: '审批规则', description: '' },
  nodes: [
    { id: 'n1', type: 'start', pos: { x: 0, y: 0 }, data: { label: '流程入口' } },
    { id: 'n2', type: 'end', pos: { x: 320, y: 0 }, data: { label: '流程结束' } },
  ],
  edges: [{ id: 'e1', source: 'n1', target: 'n2', label: '' }],
  templates: [],
  sources: [],
  tests: [],
  testInputs: {},
}

const entries = [
  { path: 'src', name: 'src', type: 'dir' },
  { path: 'src/app.jsx', name: 'app.jsx', type: 'file', size: 2048 },
  { path: 'src/deep', name: 'deep', type: 'dir' },
  { path: 'src/deep/more', name: 'more', type: 'dir' },
  { path: 'src/deep/more/file.ts', name: 'file.ts', type: 'file', size: 512 },
  { path: 'docs', name: 'docs', type: 'dir' },
  { path: 'docs/policy.md', name: 'policy.md', type: 'file', size: 128 },
  { path: 'README.md', name: 'README.md', type: 'file', size: 64 },
]

const calls = []
window.fetch = async (path, options) => {
  const url = String(path)
  calls.push({ path: url, options })
  if (url.includes('/aimrule/api/workspace/tree')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, entries, truncated: true }) }
  }
  if (url.includes('/aimrule/api/flows') && options && options.method === 'POST') {
    return { ok: true, status: 200, json: async () => ({ ok: true, flow: 'flow-1', flows: [{ id: 'flow-1', name: '审批规则' }] }) }
  }
  if (url.includes('/aimrule/api/flows')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, flows: [{ id: 'flow-1', name: '审批规则' }] }) }
  }
  if (url.includes('/aimrule/api/state') && (!options || options.method !== 'PUT')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, state: demo, flow: 'flow-1', flows: [{ id: 'flow-1', name: '审批规则' }] }) }
  }
  if (url.includes('/aimrule/api/state')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, flows: [{ id: 'flow-1', name: '审批规则' }] }) }
  }
  return { ok: true, status: 200, json: async () => ({ ok: true, sessionId: 'sess-1' }) }
}
globalThis.fetch = window.fetch

const React = (await import('/Users/kuangjixiang/node_modules/react/index.js')).default
const { createRoot } = await import('/Users/kuangjixiang/node_modules/react-dom/client.js')
const { mount } = await import(pathToFileURL(join(out, 'entry.mjs')).href)
const Page = mount(React)

const factoryCalls = []
const renderFactorySlot = (name, input, options) => {
  factoryCalls.push({ name, input, options })
  const Accessory = options && options.slots && options.slots.accessory
  return React.createElement(
    'div',
    { className: 'mock-native-tree' },
    ...input.entries.map((entry) => {
      const kind = entry.meta && entry.meta.kind === 'directory' ? 'directory' : 'file'
      const trigger = input.rowTriggerProps ? input.rowTriggerProps(entry, kind) : {}
      return React.createElement(
        'div',
        {
          key: entry.path,
          className: 'mock-native-row',
          'data-path': entry.path,
          onContextMenu: trigger.onContextMenu,
          onClick: kind === 'file' ? () => input.onOpen(entry) : undefined,
        },
        entry.name,
        Accessory ? React.createElement(Accessory, { entry }) : null,
      )
    }),
  )
}

const useSessions = (selector) =>
  selector({
    byId: { 'sess-1': { id: 'sess-1', updatedAt: 200, cwd: '/tmp/proj', title: '审批规则会话', running: false } },
  })
const useWorkspaces = (selector) => selector({ items: [{ workspaceId: 'w-proj', path: '/tmp/proj', title: '审批项目' }] })

const container = window.document.getElementById('root')
const root = createRoot(container)
await React.act(async () => {
  root.render(React.createElement(Page, { useSessions, useWorkspaces, renderFactorySlot, readCurrentSession: () => 'sess-1' }))
})
await React.act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 120))
})

const findButton = (label) => [...container.querySelectorAll('button')].find((button) => (button.textContent || '').includes(label))

let failed = 0
if (!container.querySelector('.aimrule-stage')) {
  console.error('page did not render the canvas')
  process.exit(1)
}
const check = (name, ok) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`)
  if (!ok) failed += 1
}

await React.act(async () => {
  const card = container.querySelector('[data-node-id="n2"]')
  card.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 600, clientY: 260 }))
  await new Promise((resolve) => setTimeout(resolve, 20))
})
await React.act(async () => {
  const property = [...container.querySelectorAll('.aimrule-node-menu button')].find((button) => (button.textContent || '').includes('属性'))
  if (!property) throw new Error('node property item missing')
  property.click()
  await new Promise((resolve) => setTimeout(resolve, 20))
})
await React.act(async () => {
  findButton('选择').click()
  await new Promise((resolve) => setTimeout(resolve, 30))
})

const call = factoryCalls[factoryCalls.length - 1]
const dirs = entries.filter((entry) => entry.type === 'dir').map((entry) => entry.path)
check('native tree factory receives the workspace', Boolean(call && call.name === 'sidebar.files.tree' && call.input.root === ''))
check('every listed entry reaches the native tree', Boolean(call && call.input.entries.length === entries.length && call.input.entries.some((entry) => entry.path === 'src/deep/more/file.ts')))
check('nested directories start expanded', Boolean(call && call.input.expanded.length === dirs.length && dirs.every((path) => call.input.expanded.includes(path))))
check('the source accessory is selected for the factory', Boolean(call && call.options.slots.accessory))
check('truncation is reported under the tree', container.textContent.includes('列表已截断'))
check('the native tree draws every row', container.querySelectorAll('.mock-native-row').length === entries.length)
check('the tree has no checkboxes', container.querySelectorAll('.mock-native-tree input').length === 0)
check('every row exposes a pick handler', Boolean(call && call.input.onOpen && call.input.rowTriggerProps))
check('deep file rows are drawn', container.querySelector('[data-path="src/deep/more/file.ts"]') !== null)

await React.act(async () => {
  const row = container.querySelector('[data-path="src/app.jsx"]')
  row.click()
  await new Promise((resolve) => setTimeout(resolve, 20))
})
check('picking a file closes the picker', !container.querySelector('.aimrule-source-modal'))
check('picking a file records the location on the node', Boolean(container.querySelector('[data-node-id="n2"] .aimrule-node-src-link')) && container.textContent.includes('app.jsx:1'))

await React.act(async () => {
  findButton('选择').click()
  await new Promise((resolve) => setTimeout(resolve, 20))
})
check('the selected file is marked in the tree', Boolean(container.querySelector('.aimrule-tree-referenced')))
await React.act(async () => {
  findButton('全部收起').click()
})
const collapsed = factoryCalls[factoryCalls.length - 1]
check('the collapse-all control empties the expanded set', Boolean(collapsed && collapsed.input.expanded.length === 0))
check('the control flips to expand-all', Boolean(findButton('全部展开')))

await React.act(async () => {
  findButton('全部展开').click()
})
const expandedAgain = factoryCalls[factoryCalls.length - 1]
check('the expand-all control restores every directory', Boolean(expandedAgain && expandedAgain.input.expanded.length === dirs.length))

const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
const search = container.querySelector('.aimrule-source-tools input.aimrule-input')
await React.act(async () => {
  setValue.call(search, 'more')
  search.dispatchEvent(new window.Event('input', { bubbles: true }))
  await new Promise((resolve) => setTimeout(resolve, 20))
})
const filtered = factoryCalls[factoryCalls.length - 1]
const filteredPaths = filtered ? filtered.input.entries.map((entry) => entry.path) : []
check(
  'search keeps the matching branch and its parents',
  ['src', 'src/deep', 'src/deep/more', 'src/deep/more/file.ts'].every((path) => filteredPaths.includes(path)) &&
    !filteredPaths.includes('README.md') &&
    !filteredPaths.includes('docs/policy.md'),
)
check('search highlights the query in the native tree', Boolean(filtered && filtered.input.highlight === 'more'))

for (const line of errors.slice(0, 5)) console.log('console.error:', line.slice(0, 300))
await React.act(async () => {
  root.unmount()
})
process.exit(failed === 0 && errors.length === 0 ? 0 : 1)
