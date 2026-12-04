/* Pure flow-model helpers and constants shared by the canvas UI. */

export const NODE_W = 240
export const NODE_H = 88
export const MIN_K = 0.25
export const MAX_K = 2.4

export const TYPE_META = {
  start: { label: '开始', glyph: '▶', color: 'var(--aimrule-start)', hint: '输入与入口', shape: 'stadium' },
  judge: { label: '判断', glyph: '◆', color: 'var(--aimrule-judge)', hint: 'IF 条件分支', shape: 'diamond' },
  calc: { label: '计算', glyph: '∑', color: 'var(--aimrule-calc)', hint: '公式与查表', shape: 'rectangle' },
  action: { label: '动作', glyph: '⚡', color: 'var(--aimrule-action)', hint: '执行与副作用', shape: 'rounded' },
  end: { label: '结束', glyph: '■', color: 'var(--aimrule-end)', hint: '输出与结果', shape: 'doubleCircle' },
  module: { label: '模块', glyph: '▣', color: 'var(--aimrule-module)', hint: '可嵌套黑盒', shape: 'subroutine' },
  database: {
    label: '数据库',
    glyph: '▤',
    color: 'var(--aimrule-database)',
    hint: '数据存储与读写',
    shape: 'cylinder',
    optional: true,
    desc: '数据库、缓存或存储表的读写节点，对应 dsh-flow 的圆柱形状。',
  },
  input: {
    label: '输入',
    glyph: '↘',
    color: 'var(--aimrule-input)',
    hint: '外部数据进入',
    shape: 'parallelogram',
    optional: true,
    desc: '外部数据或参数进入流程的节点，对应 dsh-flow 的平行四边形。',
  },
  output: {
    label: '输出',
    glyph: '↗',
    color: 'var(--aimrule-output)',
    hint: '结果产出',
    shape: 'asymmetric',
    optional: true,
    desc: '文件、结果或外部动作的输出节点，对应 dsh-flow 的旗形/反向平行四边形。',
  },
  manual: {
    label: '人工',
    glyph: '☝',
    color: 'var(--aimrule-manual)',
    hint: '人工操作/介入',
    shape: 'trapezoid',
    optional: true,
    desc: '需要人工处理、复核或录入的节点，对应 dsh-flow 的梯形。',
  },
  manualOutput: {
    label: '人工输出',
    glyph: '☝',
    color: 'var(--aimrule-manual)',
    hint: '人工产出的结果',
    shape: 'trapezoidAlt',
    optional: true,
    desc: '人工填写、审核后产出的结果节点，对应 dsh-flow 的反向梯形。',
  },
  preparation: {
    label: '准备',
    glyph: '⬡',
    color: 'var(--aimrule-preparation)',
    hint: '流程准备/汇合',
    shape: 'hexagon',
    optional: true,
    desc: '准备动作或多路汇合节点，对应 dsh-flow 的六边形。',
  },
  document: {
    label: '文档',
    glyph: '▥',
    color: 'var(--aimrule-document)',
    hint: '文档/报表',
    shape: 'document',
    optional: true,
    desc: '生成或读取文档、报表、凭证的节点。',
  },
  delay: {
    label: '延迟',
    glyph: '◷',
    color: 'var(--aimrule-delay)',
    hint: '等待/定时',
    shape: 'delay',
    optional: true,
    desc: '等待、定时或超时节点；测试执行时按普通步骤通过。',
  },
  connector: {
    label: '连接点',
    glyph: '○',
    color: 'var(--aimrule-connector)',
    hint: '跨区域连接',
    shape: 'circle',
    optional: true,
    desc: '跨区域或跨页的连线锚点，对应 dsh-flow 的圆形。',
  },
  note: {
    label: '注释',
    glyph: '✎',
    color: 'var(--aimrule-note)',
    hint: '说明与备注',
    shape: 'note',
    optional: true,
    desc: '不参与执行的说明节点，用来标注口径、风险或待确认事项。',
  },
}

/** Types every canvas offers; optional types are opt-in. */
export const CORE_TYPE_ORDER = ['start', 'judge', 'calc', 'action', 'end', 'module']
/** Extra types a reader can enable from the node-type manager. */
export const OPTIONAL_TYPE_ORDER = ['database', 'input', 'output', 'manual', 'manualOutput', 'preparation', 'document', 'delay', 'connector', 'note']
export const TYPE_ORDER = [...CORE_TYPE_ORDER, ...OPTIONAL_TYPE_ORDER]

export function uid(prefix) {
  return prefix + Math.random().toString(36).slice(2, 8)
}

export function posOf(node) {
  return node && node.pos ? node.pos : { x: 0, y: 0 }
}

export function scopeOf(node) {
  return node.parentId || null
}

export function scopeNodes(doc, scope) {
  return doc.nodes.filter((node) => scopeOf(node) === (scope || null))
}

export function scopeEdges(doc, scope) {
  const ids = new Set(scopeNodes(doc, scope).map((node) => node.id))
  return doc.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target))
}

export function computeLayout(nodes, edges, direction) {
  const indeg = new Map(nodes.map((node) => [node.id, 0]))
  for (const edge of edges) {
    if (indeg.has(edge.target)) indeg.set(edge.target, indeg.get(edge.target) + 1)
  }
  let roots = nodes.filter((node) => indeg.get(node.id) === 0)
  if (roots.length === 0) roots = nodes.slice(0, 1)
  const layer = new Map()
  const queue = roots.map((node) => ({ id: node.id, level: 0 }))
  let guard = 0
  while (queue.length > 0 && guard < 4000) {
    guard += 1
    const { id, level } = queue.shift()
    const known = layer.get(id)
    if (known !== undefined) continue
    layer.set(id, level)
    for (const edge of edges) if (edge.source === id) queue.push({ id: edge.target, level: level + 1 })
  }
  for (const node of nodes) if (!layer.has(node.id)) layer.set(node.id, 0)
  const columns = new Map()
  for (const node of nodes) {
    const level = layer.get(node.id)
    if (!columns.has(level)) columns.set(level, [])
    columns.get(level).push(node)
  }
  const vertical = direction !== 'horizontal'
  const result = new Map()
  for (const [level, list] of [...columns.entries()].sort((a, b) => a[0] - b[0])) {
    list.forEach((node, index) => {
      // Vertical (default) flows top-to-bottom and spreads siblings across the
      // row; horizontal keeps the classic left-to-right flow.
      result.set(
        node.id,
        vertical
          ? { x: 80 + index * 300, y: 70 + level * 150 }
          : { x: 80 + level * 320, y: 70 + index * 132 },
      )
    })
  }
  return result
}

export function layoutState(doc, direction = 'vertical') {
  const nodes = doc.nodes.map((node) => ({ ...node }))
  const scopes = [null, ...nodes.filter((node) => node.type === 'module').map((node) => node.id)]
  for (const scope of scopes) {
    const inScope = nodes.filter((node) => scopeOf(node) === scope)
    if (inScope.length === 0) continue
    const ids = new Set(inScope.map((node) => node.id))
    const edges = doc.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target))
    const positions = computeLayout(inScope, edges, direction)
    for (const node of inScope) {
      const position = positions.get(node.id)
      if (position) node.pos = position
    }
  }
  return { ...doc, nodes }
}

export function hasMissingPositions(doc) {
  if (doc.nodes.length === 0) return false
  return doc.nodes.some((node) => !node.pos || !Number.isFinite(node.pos.x) || !Number.isFinite(node.pos.y))
}

export function pathOf(doc, id) {
  const map = new Map(doc.nodes.map((node) => [node.id, node]))
  const result = []
  let cursor = id
  let guard = 0
  while (cursor && guard < 32) {
    guard += 1
    const node = map.get(cursor)
    if (!node) break
    result.unshift(node)
    cursor = node.parentId || null
  }
  return result
}

/** Cubic control points for one edge, including its optional bend offset. */
export function edgeCurve(a, b, bend) {
  const ax = Number.isFinite(a.right) ? a.right : a.x + NODE_W
  const ay = a.y + NODE_H / 2
  const bx = Number.isFinite(b.left) ? b.left : b.x
  const by = b.y + NODE_H / 2
  const offsetX = Number(bend && bend.x) || 0
  const offsetY = Number(bend && bend.y) || 0
  const distance = Math.abs(bx - ax)
  const curve = Math.max(48, Math.min(180, distance * 0.5))
  if (bx >= ax) {
    return {
      ax,
      ay,
      c1x: ax + curve + offsetX,
      c1y: ay + offsetY,
      c2x: bx - curve + offsetX,
      c2y: by + offsetY,
      bx,
      by,
    }
  }
  const lift = 60 + Math.min(120, Math.abs(by - ay) * 0.2)
  return {
    ax,
    ay,
    c1x: ax + lift + offsetX,
    c1y: ay - lift + offsetY,
    c2x: bx - lift + offsetX,
    c2y: by - lift + offsetY,
    bx,
    by,
  }
}

/** Left/right inset for shapes whose mid-height edge is not at the box edge. */
export function nodePortInset(type) {
  return type === 'parallelogram' || type === 'trapezoid' || type === 'trapezoidAlt' ? NODE_W * 0.1 : 0
}

export function edgePath(a, b, bend) {
  const curve = edgeCurve(a, b, bend)
  return `M${curve.ax},${curve.ay} C${curve.c1x},${curve.c1y} ${curve.c2x},${curve.c2y} ${curve.bx},${curve.by}`
}

/** A point on the actual cubic at t=0.5, used by the label and drag handle. */
export function edgeHandlePoint(a, b, bend) {
  const curve = edgeCurve(a, b, bend)
  return {
    x: 0.125 * curve.ax + 0.375 * curve.c1x + 0.375 * curve.c2x + 0.125 * curve.bx,
    y: 0.125 * curve.ay + 0.375 * curve.c1y + 0.375 * curve.c2y + 0.125 * curve.by,
  }
}

export function defaultData(type) {
  return {
    label: TYPE_META[type] ? TYPE_META[type].label : '节点',
    condition: type === 'judge' ? '条件待补充' : '',
    action: '',
    expr: '',
    sourceRef: '',
    file: '',
    line: 0,
    endLine: 0,
    notes: '',
  }
}

export function demoDoc() {
  const nodes = [
    { id: 'n_start', type: 'start', data: { label: '流程入口', sourceRef: '规则 1' } },
    { id: 'n_calc', type: 'calc', data: { label: '计算指标', expr: '指标 = 基数 * 系数', sourceRef: '规则 2' } },
    { id: 'n_judge', type: 'judge', data: { label: '是否命中例外', condition: '状态 == "例外"', sourceRef: '规则 3' } },
    { id: 'n_action', type: 'action', data: { label: '转人工复核', action: 'ESCALATE', sourceRef: '规则 3' } },
    { id: 'n_module', type: 'module', data: { label: '自动处理', sourceRef: '规则 4' }, pos: { x: 80, y: 470 } },
    { id: 'n_mod_start', type: 'start', parentId: 'n_module', data: { label: '进入自动处理' }, pos: { x: 80, y: 80 } },
    { id: 'n_mod_calc', type: 'calc', parentId: 'n_module', data: { label: '给出结论', expr: '结论 = "通过"', sourceRef: '规则 4' }, pos: { x: 400, y: 80 } },
    { id: 'n_mod_end', type: 'end', parentId: 'n_module', data: { label: '自动处理结束' }, pos: { x: 720, y: 80 } },
    { id: 'n_end', type: 'end', data: { label: '流程结束' } },
  ]
  const edges = [
    { id: 'e1', source: 'n_start', target: 'n_calc', label: '' },
    { id: 'e2', source: 'n_calc', target: 'n_judge', label: '' },
    { id: 'e3', source: 'n_judge', target: 'n_action', label: '是' },
    { id: 'e4', source: 'n_judge', target: 'n_module', label: '否' },
    { id: 'e5', source: 'n_action', target: 'n_end', label: '' },
    { id: 'e6', source: 'n_module', target: 'n_end', label: '' },
    { id: 'e7', source: 'n_mod_start', target: 'n_mod_calc', label: '' },
    { id: 'e8', source: 'n_mod_calc', target: 'n_mod_end', label: '' },
  ]
  return layoutState({
    version: 1,
    project: { name: '示例：通用审批规则', description: '示例：条件分支、计算与可嵌套子流程' },
    nodes,
    edges,
    templates: [],
    sources: [{ id: 'src_demo', title: '示例：规则节选', kind: 'text', text: '当状态为“例外”时转人工复核；否则进入自动处理。' }],
    updatedAt: new Date().toISOString(),
  })
}

const CODE_FILE_RE = /\.(?:js|mjs|cjs|jsx|ts|tsx|mts|cts|py|go|java|kt|kts|cs|rb|php|rs|swift|scala|lua|sh|bash|zsh|sql)$/i

/** Whether a workspace path or upload name looks like source code. */
export function isCodeFilePath(path) {
  return CODE_FILE_RE.test(String(path || ''))
}

export function formatBytes(bytes) {
  const value = Number(bytes) || 0
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(1)} MB`
}


export function buildWorkspaceTree(entries) {
  const root = { children: new Map() }
  for (const entry of Array.isArray(entries) ? entries : []) {
    const parts = String(entry.path || '').split('/').filter(Boolean)
    if (parts.length === 0) continue
    let cursor = root
    for (let index = 0; index < parts.length; index += 1) {
      const name = parts[index]
      const path = parts.slice(0, index + 1).join('/')
      if (!cursor.children.has(name)) cursor.children.set(name, { name, path, type: 'dir', children: new Map() })
      cursor = cursor.children.get(name)
      if (index === parts.length - 1) {
        cursor.type = entry.type === 'dir' ? 'dir' : 'file'
        cursor.size = entry.size
      }
    }
  }
  const convert = (node) => {
    const children = [...node.children.values()]
      .map(convert)
      .sort((a, b) => (a.type === b.type ? 0 : a.type === 'dir' ? -1 : 1) || a.name.localeCompare(b.name))
    return { name: node.name, path: node.path, type: node.type, size: node.size, children }
  }
  return [...root.children.values()]
    .map(convert)
    .sort((a, b) => (a.type === b.type ? 0 : a.type === 'dir' ? -1 : 1) || a.name.localeCompare(b.name))
}

export function filterWorkspaceTree(nodes, query) {
  const needle = String(query || '').trim().toLowerCase()
  if (!needle) return nodes
  const walk = (node) => {
    const children = node.children.map(walk).filter(Boolean)
    if (node.path.toLowerCase().includes(needle)) return { ...node, children: node.type === 'dir' ? node.children : [] }
    if (children.length > 0) return { ...node, children }
    return null
  }
  return nodes.map(walk).filter(Boolean)
}

export function countTreeFiles(node) {
  if (!node) return 0
  if (node.type !== 'dir') return 1
  return node.children.reduce((sum, child) => sum + countTreeFiles(child), 0)
}

/** Flatten a workspace tree into the depth-first rows the native tree draws. */
export function flattenWorkspaceTree(nodes) {
  const flat = []
  const walk = (list) => {
    for (const node of Array.isArray(list) ? list : []) {
      flat.push(node)
      if (node.type === 'dir') walk(node.children)
    }
  }
  walk(nodes)
  return flat
}

/** Every directory path of a workspace tree, for expand-all and default expansion. */
export function workspaceTreeDirectoryPaths(nodes) {
  return flattenWorkspaceTree(nodes)
    .filter((node) => node.type === 'dir')
    .map((node) => node.path)
}

/** File totals by directory path, shown beside each folder row. */
export function workspaceTreeFileCounts(nodes) {
  const counts = new Map()
  const walk = (node) => {
    if (!node) return 0
    if (node.type !== 'dir') return 1
    let total = 0
    for (const child of node.children || []) total += walk(child)
    counts.set(node.path, total)
    return total
  }
  for (const node of Array.isArray(nodes) ? nodes : []) walk(node)
  return counts
}

export function nodeContextText(doc, ids) {
  if (!doc) return ''
  const map = new Map(doc.nodes.map((node) => [node.id, node]))
  const lines = []
  for (const id of ids) {
    const node = map.get(id)
    if (!node) continue
    const data = node.data || {}
    const parts = [`[${node.type}] ${data.label || id}（${node.id}）`]
    if (data.condition) parts.push(`条件：${data.condition}`)
    if (data.action) parts.push(`动作：${data.action}`)
    if (data.expr) parts.push(`公式：${data.expr}`)
    if (data.sourceRef) parts.push(`来源：${data.sourceRef}`)
    if (data.file) parts.push(`位置：${data.file}${Number(data.line) > 0 ? `:${Number(data.line)}` : ''}`)
    if (data.notes) parts.push(`备注：${data.notes}`)
    if (node.type === 'module') {
      const children = doc.nodes.filter((item) => item.parentId === node.id)
      if (children.length > 0) parts.push(`包含 ${children.length} 个子节点：${children.map((item) => (item.data && item.data.label) || item.id).join('、')}`)
    }
    lines.push(`- ${parts.join('；')}`)
  }
  return lines.join('\n')
}


export function baseName(path) {
  return String(path || '').split('/').filter(Boolean).pop() || '项目'
}


const SOURCE_REF_FILE_RE =
  /^([A-Za-z0-9_@.\-\/\\]+\.(?:js|mjs|cjs|jsx|ts|tsx|mts|cts|py|go|java|kt|kts|cs|rb|php|rs|swift|scala|lua|sh|bash|zsh|sql)):([0-9]+)(?:\s*[-–~]\s*([0-9]+))?/

/**
 * Read a `path:line` / `path:start-end` prefix out of a node's source quote.
 * Many flows were generated from code before source locations were stored, so
 * this recovers the tab target from the quote itself.
 */
export function parseSourceRefLocation(text) {
  const raw = String(text || '').trim().replace(/^[`'"]+|[`'"]+$/g, '')
  const match = raw.match(SOURCE_REF_FILE_RE)
  if (!match) return null
  const file = match[1].replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
  const line = Number(match[2])
  const endLine = Number(match[3])
  if (!file || !Number.isFinite(line) || line <= 0) return null
  return { file, line, endLine: Number.isFinite(endLine) && endLine > line ? endLine : line }
}

/**
 * Pick the path:line inside a sourceRef that belongs to the node's file. A
 * multi-file reference can start with another file (for example a module that
 * also cites a helper); using the first pair would jump to the wrong file.
 */
export function sourceRefLineForFile(text, file = '') {
  const raw = String(text || '')
  const wanted = String(file || '').trim() ? baseName(String(file || '').trim()) : ''
  const pattern = /([A-Za-z0-9_@.\-\/\\]+\.(?:js|mjs|cjs|jsx|ts|tsx|mts|cts|py|go|java|kt|kts|cs|rb|php|rs|swift|scala|lua|sh|bash|zsh|sql)):([0-9]+)(?:\s*[-–~]\s*([0-9]+))?/g
  let first = null
  let match
  while ((match = pattern.exec(raw)) !== null) {
    const refFile = match[1].replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
    const line = Number(match[2])
    const endLine = Number(match[3])
    if (!refFile || !Number.isFinite(line) || line <= 0) continue
    const parsed = { file: refFile, line, endLine: Number.isFinite(endLine) && endLine > line ? endLine : line }
    if (first === null) first = parsed
    if (!wanted || baseName(refFile) === wanted || refFile === String(file || '').replace(/\\/g, '/')) return parsed
  }
  return wanted ? null : first
}

/** Fill missing node file/line fields from a `path:line` source quote. */
export function applySourceLocations(doc) {
  if (!doc || !Array.isArray(doc.nodes)) return doc
  let changed = false
  const nodes = doc.nodes.map((node) => {
    const data = node && node.data
    if (!data || data.file || !data.sourceRef) return node
    const parsed = parseSourceRefLocation(data.sourceRef)
    if (!parsed) return node
    changed = true
    return { ...node, data: { ...data, ...parsed } }
  })
  return changed ? { ...doc, nodes } : doc
}

/** A node's code/doc location when one is recorded. */
export function sourceLocationOf(node) {
  const data = (node && node.data) || {}
  let file = String(data.file || '').trim()
  let line = Number(data.line) > 0 ? Math.floor(Number(data.line)) : 0
  let endLine = Number(data.endLine) > line ? Math.floor(Number(data.endLine)) : line
  // A node can carry a file without a hydrated line. In that case the
  // sourceRef still has the authoritative path:line pair.
  if ((!file || line <= 0) && data.sourceRef) {
    const parsed = sourceRefLineForFile(data.sourceRef, file)
    if (parsed) {
      file = file || parsed.file
      line = line > 0 ? line : parsed.line
      endLine = endLine > line ? endLine : parsed.endLine
    }
  }
  if (!file) return null
  return { file, line, endLine }
}

/**
 * The `dsh-resource://file/...` address for a workspace-relative path, encoded
 * segment by segment like the Harness file tree does.
 */
export function workspaceFileAddress(sessionId, path) {
  const encode = (segment) => encodeURIComponent(segment).replace(/%3A/gi, ':')
  const normalized = String(path || '').replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
  const segments = normalized.split('/').map(encode).join('/')
  return `dsh-resource://file/session/${encode(String(sessionId || ''))}/${segments}`
}
