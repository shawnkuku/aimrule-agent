/**
 * Source location check: a node's quoted line becomes a navigable
 * `file:line`, including whitespace-normalized quotes and explicit paths.
 *
 * Run: node test/source-locate-check.mjs
 */

import assert from 'node:assert/strict'
import { lineAt, locateNodeSources, normalizeSourcePath, resolveQuoteLine } from '../host/source-locate.js'
import { TYPE_META, applySourceLocations, edgeHandlePoint, edgePath, nodePortInset, parseSourceRefLocation, sourceLocationOf, sourceRefLineForFile } from '../src/flow-model.js'
import { nodeShapeParts } from '../src/shapes.js'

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

const parsed = parseSourceRefLocation('HR.Web.Repository/StaffInfoManagement/BasicLogicManagement/StaffInfoUnit.cs:4361-4789')
assert.deepEqual(parsed, { file: 'HR.Web.Repository/StaffInfoManagement/BasicLogicManagement/StaffInfoUnit.cs', line: 4361, endLine: 4789 })
assert.equal(parseSourceRefLocation('规则 1'), null)
const hydrated = applySourceLocations({
  nodes: [
    { id: 'n1', data: { sourceRef: 'HR.Web.Repository/StaffInfoUnit.cs:12-14' } },
    { id: 'n2', data: { sourceRef: '规则 2', file: 'src/a.ts', line: 3, endLine: 3 } },
  ],
})
assert.deepEqual(hydrated.nodes[0].data, { sourceRef: 'HR.Web.Repository/StaffInfoUnit.cs:12-14', file: 'HR.Web.Repository/StaffInfoUnit.cs', line: 12, endLine: 14 })
assert.equal(hydrated.nodes[1].data.file, 'src/a.ts')
assert.deepEqual(sourceLocationOf({ data: { sourceRef: 'src/order.ts:7-9' } }), { file: 'src/order.ts', line: 7, endLine: 9 })
assert.deepEqual(
  sourceLocationOf({ data: { file: 'src/a.ts', line: 0, sourceRef: 'src/a.ts:19-22' } }),
  { file: 'src/a.ts', line: 19, endLine: 22 },
)
console.log('PASS a stored file without a line still resolves its sourceRef line')
assert.deepEqual(sourceRefLineForFile('A.cs:1-2 → B.cs:20-22', 'B.cs'), { file: 'B.cs', line: 20, endLine: 22 })
assert.deepEqual(
  sourceLocationOf({ data: { file: 'src/b.ts', line: 0, sourceRef: 'src/a.ts:5 → src/b.ts:20-22' } }),
  { file: 'src/b.ts', line: 20, endLine: 22 },
)
console.log('PASS multi-file sourceRefs pick the pair matching the node file')
assert.equal(nodePortInset('parallelogram'), 24)
assert.equal(nodePortInset('stadium'), 0)
const insetPath = edgePath({ x: 0, y: 0, right: 216 }, { x: 400, y: 0, left: 424 }, null)
assert.ok(insetPath.startsWith('M216,44'))
console.log('PASS edge ports use shape-aware anchors')

console.log('PASS quoted source lines resolve to a file and 1-based line')
console.log('PASS path:line source quotes hydrate existing nodes')
const shifted = resolveQuoteLine('using System;\n\n// inserted\n\nif (total > limit) {\n  return deny();\n}\n', 'if (total > limit) {', 1)
assert.deepEqual(shifted, { line: 5, endLine: 5, matched: true })
const duplicate = resolveQuoteLine('if (x) {\na\nif (x) {\nb\n', 'if (x) {', 3)
assert.equal(duplicate.line, 3)
const missing = resolveQuoteLine('a\nb\nc\n', 'not in file', 2)
assert.deepEqual(missing, { line: 2, endLine: 2, matched: false })
console.log('PASS quotes re-anchor a shifted line and fall back to the stored line')
const loopHandle = edgeHandlePoint({ x: 100, y: 100 }, { x: 0, y: 300 })
assert.deepEqual(loopHandle, { x: 170, y: 169 })
console.log('PASS loop-back edge labels sit on the drawn curve')
assert.ok(Object.values(TYPE_META).every((meta) => typeof meta.shape === 'string' && meta.shape.length > 0))
const diamondParts = nodeShapeParts('diamond', 240, 88)
const cylinderParts = nodeShapeParts('cylinder', 240, 88)
assert.equal(diamondParts[0].tag, 'polygon')
assert.ok(cylinderParts.some((part) => part.tag === 'ellipse'))
assert.ok(cylinderParts.some((part) => part.tag === 'path'))
console.log('PASS every node type declares a non-empty dsh-flow shape')
