/**
 * Built-artifact check: load the shipped `client.js` the way the module loader
 * does, then verify the plugin contract and its right-Sidebar registration.
 *
 * Run: node test/client-bundle-check.mjs
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const code = readFileSync(join(here, '..', 'client.js'), 'utf8')
const React = (await import('/Users/kuangjixiang/node_modules/react/index.js')).default
const ReactDOM = (await import('/Users/kuangjixiang/node_modules/react-dom/index.js')).default

let captured
const style = { textContent: '' }
const element = {
  dataset: {},
  set textContent(value) {
    style.textContent = value
  },
}
const document = {
  querySelector: () => null,
  createElement: () => element,
  head: { appendChild() {} },
}
const window = {
  __ModuleLoader__: {
    load(definition) {
      captured = definition
    },
  },
}
const sandbox = {
  window,
  document,
  console,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  queueMicrotask,
  URL,
  URLSearchParams,
  Blob: class {},
  fetch: () => Promise.reject(new Error('not wired')),
  Promise,
  Map,
  Set,
  WeakMap,
  Date,
  Math,
  JSON,
  Number,
  String,
  Object,
  Array,
  Error,
  RegExp,
  encodeURIComponent,
  decodeURIComponent,
  navigator: { userAgent: 'node' },
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(code, sandbox, { filename: 'client.js' })

assert.ok(captured, 'client.js calls the module loader')
assert.equal(captured.id, '@aimrule/dsh-plugin-flow')
assert.equal(typeof captured.factory, 'function')

const plugin = captured.factory((name) => {
  if (name === 'react') return React
  if (name === 'react-dom') return ReactDOM
  throw new Error(`unexpected module ${name}`)
})
assert.equal(Array.from(plugin.inject).join(','), 'slots,sidebarRightTabs,sidebarRight,sessions,conversation')
assert.equal(typeof plugin.apply, 'function')

const definitions = []
const registrations = []
const ctx = {
  effect(fn) {
    return fn()
  },
  sidebarRightTabs: {
    register(definition) {
      definitions.push(definition)
      return () => {}
    },
  },
  slots: {
    inject(owner, callback) {
      callback()
    },
    register(options, component) {
      registrations.push({ options, component })
      return () => {}
    },
  },
  get() {
    return undefined
  },
}
plugin.apply(ctx)
assert.equal(definitions.length, 1)
assert.equal(definitions[0].kind, 'aimrule')
assert.equal(definitions[0].guide[0].title(), '业务规则流程图')
assert.ok(registrations.some((item) => item.options.name === 'sidebar.right.pane.tab' && item.options.key === definitions[0].id))
assert.ok(registrations.some((item) => item.options.name === 'sidebar.right.pane.tab.title' && item.options.key === definitions[0].id))

console.log('PASS built client.js loads and registers the right-Sidebar flowchart tab')
