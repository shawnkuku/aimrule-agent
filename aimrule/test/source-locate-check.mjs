/**
 * Source location check: a node's quoted line becomes a navigable
 * `file:line`, including whitespace-normalized quotes and explicit paths.
 *
 * Run: node test/source-locate-check.mjs
 */

import assert from 'node:assert/strict'
import { lineAt, locateNodeSources, normalizeSourcePath } from '../host/source-locate.js'

assert.equal(lineAt('a\nb\nc', 4), 3)
assert.equal(normalizeSourcePath('./src\\a.ts'), 'src/a.ts')

const files = [
  {
    path: 'src/a.ts',
    startLine: 10,
    text: '// header\n\nfunction run() {\n  if (total > limit) {\n    return deny()\n  }\n}\n',
  },
  {
    path: 'src/b.ts',
    startLine: 1,
    text: 'export class Rule {\n  apply(value) {\n    return value * 2\n  }\n}\n',
  },
]
const nodes = [
  { id: 'n1', data: { sourceRef: 'if (total > limit) {', file: 'src/a.ts' } },
  { id: 'n2', data: { sourceRef: 'return value * 2', file: 'src/b.ts' } },
  { id: 'n3', data: { sourceRef: 'return  deny( )', file: 'src/a.ts' } },
  { id: 'n4', data: { sourceRef: 'src/b.ts:3' } },
  { id: 'n5', data: { sourceRef: 'not in any file', file: 'src/b.ts' } },
  { id: 'n6', data: { sourceRef: 'return 1', file: 'src/b.ts', line: 4 } },
]
const located = locateNodeSources(nodes, files)
assert.equal(located, 5)
assert.deepEqual({ file: nodes[0].data.file, line: nodes[0].data.line }, { file: 'src/a.ts', line: 13 })
assert.deepEqual({ file: nodes[1].data.file, line: nodes[1].data.line }, { file: 'src/b.ts', line: 3 })
assert.equal(nodes[2].data.line, 14)
assert.deepEqual({ file: nodes[3].data.file, line: nodes[3].data.line }, { file: 'src/b.ts', line: 3 })
assert.equal(nodes[4].data.file, 'src/b.ts', 'an unmatched quote keeps the model file name')
assert.equal(nodes[4].data.line, 0)
assert.equal(nodes[5].data.line, 4, 'an author-entered line survives')

const short = [{ id: 'n7', data: { sourceRef: 'x', file: 'src/a.ts' } }]
assert.equal(locateNodeSources(short, files), 0)

console.log('PASS quoted source lines resolve to a file and 1-based line')
