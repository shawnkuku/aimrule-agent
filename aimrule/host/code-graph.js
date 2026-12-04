/* Source-grounded repairs for code graphs: parent scope and module labels. */

function normalizeFile(file) {
  return String(file || '').trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
}

function rangeOf(node) {
  const data = (node && node.data) || {}
  let file = normalizeFile(data.file)
  let line = Number(data.line) || 0
  let endLine = Number(data.endLine) || 0
  if ((!file || line <= 0) && data.sourceRef) {
    const match = String(data.sourceRef).match(
      /([A-Za-z0-9_@.\-\/\\]+\.(?:js|mjs|cjs|jsx|ts|tsx|mts|cts|py|go|java|kt|kts|cs|rb|php|rs|swift|scala|lua|sh|bash|zsh|sql)):([0-9]+)(?:[-–~]([0-9]+))?/,
    )
    if (match) {
      file = file || normalizeFile(match[1])
      line = line > 0 ? line : Number(match[2])
      endLine = endLine > line ? endLine : Number(match[3]) || line
    }
  }
  if (!file || line <= 0) return null
  return { file, line, endLine: endLine > line ? endLine : line }
}

function sameFile(left, right) {
  const a = normalizeFile(left)
  const b = normalizeFile(right)
  if (!a || !b) return false
  return a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`) || a.split('/').pop() === b.split('/').pop()
}

/**
 * Report nodes whose source is outside their parent module's method range.
 * A called method in another file is a module and is allowed to nest; ordinary
 * steps inside a module must come from that module's own method.
 *
 * @returns human-readable issues for the repair loop.
 */
export function sourceParentIssues(nodes) {
  const list = Array.isArray(nodes) ? nodes : []
  const modules = new Map(list.filter((node) => node && node.type === 'module').map((node) => [node.id, node]))
  const issues = []
  for (const node of list) {
    if (!node || !node.parentId || node.type === 'module') continue
    const parent = modules.get(node.parentId)
    if (!parent) continue
    const parentRange = rangeOf(parent)
    const source = rangeOf(node)
    if (!parentRange || !source) continue
    const insideFile = sameFile(source.file, parentRange.file)
    const insideRange = source.line >= parentRange.line - 20 && source.line <= parentRange.endLine + 5
    if (insideFile && insideRange) continue
    issues.push(
      `节点 ${node.id}（${(node.data && node.data.label) || ''}）的源码 ${source.file}:${source.line} 不属于父模块 ${parent.id}（${parentRange.file}:${parentRange.line}-${parentRange.endLine}）；请把它放进对应方法的 module 或顶层，跨方法调用用同层 module→module 边`,
    )
    if (issues.length >= 6) break
  }
  return issues
}

function methodNameAt(lineText) {
  const line = String(lineText || '')
  const patterns = [
    /(?:^|\s)(?:public|private|protected|internal|static|virtual|override|async|sealed|partial|extern|unsafe|new|\s)+[\w<>\[\],.?]+\s+([A-Za-z_$][\w$]*)\s*\(/,
    /\b(?:function|def|fn)\s+([A-Za-z_$][\w$]*)\s*\(/,
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(/,
    /\b(?:public|private|protected)?\s*[\w<>\[\],.?]+\s+([A-Za-z_$][\w$]*)\s*\(/,
  ]
  for (const pattern of patterns) {
    const match = line.match(pattern)
    if (match && match[1]) return match[1]
  }
  return ''
}

/**
 * Rewrite module labels to the exact method name found at the module's source
 * line. Business prose invented by the model is not a reliable node name.
 *
 * @returns the number of labels changed.
 */
export function groundModuleLabels(nodes, codeFiles) {
  const files = (Array.isArray(codeFiles) ? codeFiles : []).map((file) => ({
    path: normalizeFile(file.path || file.file || ''),
    text: String(file.text || ''),
    startLine: Number(file.startLine) > 0 ? Number(file.startLine) : 1,
    labelPath: String(file.labelPath || file.path || ''),
  }))
  let changed = 0
  for (const node of Array.isArray(nodes) ? nodes : []) {
    if (!node || node.type !== 'module') continue
    const range = rangeOf(node)
    if (!range) continue
    const file = files.find((item) => item.path === range.file || item.path.endsWith(`/${range.file}`) || range.file.endsWith(`/${item.path}`))
    if (!file) continue
    const lineText = file.text.split('\n')[range.line - file.startLine]
    let name = methodNameAt(lineText)
    if (!name) {
      const pathName = file.labelPath.split('::').pop() || ''
      const tail = pathName.trim().split('.').pop()
      if (tail && /^[A-Za-z_$][\w$]*$/.test(tail)) name = tail
    }
    if (!name) continue
    const current = String((node.data && node.data.label) || '').trim()
    if (current === name) continue
    node.data = { ...(node.data || {}), label: name }
    changed += 1
  }
  return changed
}

function posNumber(node) {
  const pos = node && node.pos
  return { x: Number(pos && pos.x) || 0, y: Number(pos && pos.y) || 0 }
}

function cloneNode(node) {
  return { ...node, data: { ...(node.data || {}) }, pos: node.pos ? { ...node.pos } : node.pos }
}

function keyOf(file, line) {
  return `${normalizeFile(file)}:${Number(line) || 0}`
}

function parentOfId(id, map) {
  const node = map.get(id)
  return node ? node.parentId || null : null
}

function chainOf(id, map) {
  const chain = []
  let cursor = id
  const seen = new Set()
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor)
    chain.push(cursor)
    cursor = parentOfId(cursor, map)
  }
  return chain
}

function childOnPath(fromId, ancestorId, map) {
  let cursor = fromId
  const seen = new Set()
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor)
    const parent = parentOfId(cursor, map)
    if (parent === ancestorId) return cursor
    cursor = parent
  }
  return null
}

/**
 * Build one module per method from the collected call tree and nest callees
 * under their caller. This is what makes a parse reach the bottom of the call
 * chain instead of leaving every method at the top level.
 */
export function ensureMethodModules(nodes, edges, methodTree) {
  const methods = Array.isArray(methodTree) ? methodTree.filter((item) => item && item.file && item.line > 0) : []
  if (methods.length === 0) return { nodes, edges, added: 0, reparented: 0 }
  const list = (Array.isArray(nodes) ? nodes : []).map(cloneNode)
  const byId = new Map(list.map((node) => [node.id, node]))
  const modules = () => list.filter((node) => node.type === 'module')
  const methodByPath = new Map(methods.map((method) => [method.path, method]))
  const moduleByMethod = new Map()
  const technicalName = /^(?:debug|log|trace|writelog|tostring|equals|gethashcode|dispose|finalize|ctor)$/i
  let serial = 0
  const ensure = (method) => {
    if (moduleByMethod.has(method.path)) return moduleByMethod.get(method.path)
    const candidates = modules().filter((node) => {
      const data = node.data || {}
      if (!sameFile(data.file, method.file)) return false
      const line = Number(data.line) || 0
      if (!line) return false
      return Math.abs(line - method.line) <= 5 || (line <= method.line && Number(data.endLine) >= method.line)
    })
    let module = candidates.find((node) => node.id === method.moduleId) || candidates[0]
    if (!module) {
      const action = list.find((node) => {
        if (node.type === 'module' || node.parentId) return false
        const data = node.data || {}
        return sameFile(data.file, method.file) && Math.abs((Number(data.line) || 0) - method.line) <= 3
      })
      if (action) {
        action.type = 'module'
        action.data = {
          ...(action.data || {}),
          label: method.name || action.data.label,
          file: method.file,
          line: method.line,
          endLine: method.endLine || method.line,
          sourceRef: `${method.file}:${method.line}-${method.endLine || method.line}`,
        }
        module = action
      }
    }
    if (!module) {
      // Do not invent empty plumbing modules for loggers or constructors.
      if (technicalName.test(method.name || '') || (method.className && method.name === method.className)) {
        return null
      }
      module = {
        id: `auto_m_${Date.now().toString(36)}_${serial++}`,
        type: 'module',
        parentId: null,
        pos: { x: 0, y: 0 },
        data: {
          label: method.name || method.path,
          condition: '',
          action: '',
          expr: '',
          sourceRef: `${method.file}:${method.line}-${method.endLine || method.line}`,
          file: method.file,
          line: method.line,
          endLine: method.endLine || method.line,
          notes: '',
          inputs: [],
          outputs: [],
        },
      }
      list.push(module)
      byId.set(module.id, module)
    }
    if (method.name) module.data.label = method.name
    if (method.caller) {
      const caller = methodByPath.get(method.caller)
      const callerModule = caller ? moduleByMethod.get(caller.path) : null
      if (callerModule && callerModule.id !== module.id) {
        const chain = chainOf(callerModule.id, byId)
        if (!chain.includes(module.id)) module.parentId = callerModule.id
      }
    } else {
      module.parentId = null
    }
    moduleByMethod.set(method.path, module)
    return module
  }
  for (const method of [...methods].sort((a, b) => (Number(a.depth) || 0) - (Number(b.depth) || 0))) ensure(method)
  // Re-home ordinary nodes into the method module that actually contains their
  // source line, unless their current module already contains it.
  const methodModules = [...moduleByMethod.values()]
  let reparented = 0
  for (const node of list) {
    if (node.type === 'module' || !node.parentId) continue
    const range = rangeOf(node)
    if (!range) continue
    const current = byId.get(node.parentId)
    const currentRange = current ? rangeOf(current) : null
    if (currentRange && sameFile(currentRange.file, range.file) && range.line >= currentRange.line - 20 && range.line <= currentRange.endLine + 5) continue
    const candidates = methodModules
      .map((module) => ({ module, range: rangeOf(module) }))
      .filter(({ range: candidate }) => candidate && sameFile(candidate.file, range.file) && range.line >= candidate.line - 20 && range.line <= candidate.endLine + 5)
      .sort((a, b) => (a.range.endLine - a.range.line) - (b.range.endLine - b.range.line))
    if (candidates.length > 0 && candidates[0].module.id !== node.parentId) {
      node.parentId = candidates[0].module.id
      reparented += 1
    }
  }
  // Every method module gets a connected start/end pair. If a duplicated end
  // sits on the signature line, reuse it as the start instead of adding a
  // second entry.
  let workEdges = Array.isArray(edges) ? [...edges] : []
  let edgeSerial = 0
  const addEdge = (source, target, label = '') => {
    if (!source || !target || source === target) return
    if (workEdges.some((edge) => edge.source === source && edge.target === target && (edge.label || '') === label)) return
    workEdges.push({ id: `auto_e_${Date.now().toString(36)}_${edgeSerial++}`, source, target, label })
  }
  for (const [path, module] of moduleByMethod) {
    const method = methodByPath.get(path)
    if (!method) continue
    const direct = list.filter((node) => node.parentId === module.id)
    let start = direct.find((node) => node.type === 'start')
    let end = direct.find((node) => node.type === 'end')
    const startRange = rangeOf(start)
    const misplacedEnd = direct.find((node) => {
      if (node.type !== 'end') return false
      const range = rangeOf(node)
      return range && range.line <= method.line + 5
    })
    if (!start && misplacedEnd) {
      misplacedEnd.type = 'start'
      misplacedEnd.data = { ...(misplacedEnd.data || {}), label: '开始' }
      start = misplacedEnd
      if (end === misplacedEnd) end = undefined
    }
    const middles = direct
      .filter((node) => node.id !== start?.id && node.id !== end?.id)
      .sort((a, b) => (posNumber(a).y - posNumber(b).y) || (posNumber(a).x - posNumber(b).x))
    if (!start) {
      start = {
        id: `auto_s_${Date.now().toString(36)}_${serial++}`,
        type: 'start',
        parentId: module.id,
        pos: { x: posNumber(middles[0] || module).x, y: posNumber(middles[0] || module).y - 130 },
        data: { label: '开始', condition: '', action: '', expr: '', sourceRef: `${method.file}:${method.line}`, file: method.file, line: method.line, endLine: method.line, notes: '', inputs: [], outputs: [] },
      }
      list.push(start)
      byId.set(start.id, start)
    }
    if (!end) {
      const last = middles[middles.length - 1] || module
      end = {
        id: `auto_e_end_${Date.now().toString(36)}_${serial++}`,
        type: 'end',
        parentId: module.id,
        pos: { x: posNumber(last).x, y: posNumber(last).y + 130 },
        data: { label: '结束', condition: '', action: '', expr: '', sourceRef: `${method.file}:${method.line}-${method.endLine || method.line}`, file: method.file, line: method.endLine || method.line, endLine: method.endLine || method.line, notes: '', inputs: [], outputs: [] },
      }
      list.push(end)
      byId.set(end.id, end)
    }
    // A start has no incoming edge and an end has no outgoing edge. This also
    // repairs a former end that was reused as the start.
    workEdges = workEdges.filter((edge) => edge.target !== start.id && edge.source !== end.id)
    if (middles.length === 0) {
      addEdge(start.id, end.id)
    } else {
      addEdge(start.id, middles[0].id)
      addEdge(middles[middles.length - 1].id, end.id)
    }
    void startRange
  }
  // Terminals stay terminal across the whole graph.
  const endIds = new Set(list.filter((node) => node.type === 'end').map((node) => node.id))
  const startIds = new Set(list.filter((node) => node.type === 'start').map((node) => node.id))
  workEdges = workEdges.filter((edge) => !endIds.has(edge.source) && !startIds.has(edge.target))
  // Re-point cross-scope edges to the nearest modules at their common scope.
  const scopeEdges = []
  const seen = new Set()
  for (const edge of workEdges) {
    const source = byId.get(edge.source)
    const target = byId.get(edge.target)
    if (!source || !target) continue
    const sourceChain = chainOf(source.id, byId)
    const targetChain = chainOf(target.id, byId)
    if (sourceChain.includes(target.id) || targetChain.includes(source.id)) continue
    const lca = sourceChain.find((id) => targetChain.includes(id)) || null
    let sourceId = source.id
    let targetId = target.id
    if (lca === null) {
      // Different roots: connect at the root scope, not from a nested module.
      sourceId = sourceChain[sourceChain.length - 1] || source.id
      targetId = targetChain[targetChain.length - 1] || target.id
    } else if (lca !== source.id && lca !== target.id) {
      sourceId = childOnPath(source.id, lca, byId) || source.id
      targetId = childOnPath(target.id, lca, byId) || target.id
    }
    if (sourceId === targetId) continue
    const key = `${sourceId}\u0000${targetId}\u0000${edge.label || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    scopeEdges.push({ ...edge, source: sourceId, target: targetId })
  }
  return { nodes: list, edges: scopeEdges, added: list.length - (Array.isArray(nodes) ? nodes.length : 0), reparented }
}
