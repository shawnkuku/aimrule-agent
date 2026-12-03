/* Module call-graph guards: modules may nest, but must not reference each other in a cycle. */

/**
 * Remove module→module back edges that close a directed cycle. Non-module
 * edges, and business loops that do not consist of module-to-module calls, are
 * left untouched.
 *
 * @param nodes - normalized canvas nodes.
 * @param edges - normalized canvas edges.
 * @returns the surviving edges plus the removed back edges.
 */
export function breakModuleCycles(nodes, edges) {
  const list = Array.isArray(edges) ? edges : []
  const modules = new Set((Array.isArray(nodes) ? nodes : []).filter((node) => node && node.type === 'module').map((node) => node.id))
  const outgoing = new Map()
  for (const edge of list) {
    if (!edge || !modules.has(edge.source) || !modules.has(edge.target)) continue
    if (!outgoing.has(edge.source)) outgoing.set(edge.source, [])
    outgoing.get(edge.source).push(edge)
  }
  const state = new Map()
  const removed = new Set()
  const visit = (id) => {
    state.set(id, 1)
    for (const edge of outgoing.get(id) || []) {
      if (removed.has(edge.id)) continue
      const target = edge.target
      if (state.get(target) === 1) {
        removed.add(edge.id)
        continue
      }
      if ((state.get(target) || 0) === 0) visit(target)
    }
    state.set(id, 2)
  }
  for (const id of modules) {
    if ((state.get(id) || 0) === 0) visit(id)
  }
  return {
    edges: list.filter((edge) => !removed.has(edge.id)),
    removed: list.filter((edge) => removed.has(edge.id)),
  }
}

function normalizeFile(file) {
  return String(file || '').trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
}

function sourceLineOf(node) {
  const data = (node && node.data) || {}
  const line = Number(data.line) || 0
  if (line > 0) return line
  const match = String(data.sourceRef || '').match(/:([0-9]+)(?:\s*[-–~]\s*[0-9]+)?/)
  return match ? Number(match[1]) : 0
}

/** The stable identity of a method module, or '' when it has no source anchor. */
export function moduleIdentity(node) {
  if (!node || node.type !== 'module') return ''
  const data = node.data || {}
  const file = normalizeFile(data.file)
  if (!file) return ''
  const line = sourceLineOf(node)
  if (line > 0) return `loc:${file}:${line}`
  const label = String(data.label || '').trim()
  return label ? `file:${file}:${label}` : ''
}

function descendantsOf(id, children) {
  const out = []
  const queue = [...(children.get(id) || [])]
  while (queue.length > 0) {
    const next = queue.shift()
    if (out.includes(next)) continue
    out.push(next)
    queue.push(...(children.get(next) || []))
  }
  return out
}

/**
 * Merge module duplicates that point at the same source method. Repeated
 * callers must share one module rather than copying its whole subtree.
 *
 * @returns deduplicated nodes/edges plus the labels that were merged.
 */
export function dedupeModules(nodes, edges) {
  let currentNodes = Array.isArray(nodes) ? [...nodes] : []
  let currentEdges = Array.isArray(edges) ? [...edges] : []
  const merged = []
  for (let pass = 0; pass < 10; pass += 1) {
    const children = new Map()
    for (const node of currentNodes) {
      if (!node.parentId) continue
      if (!children.has(node.parentId)) children.set(node.parentId, [])
      children.get(node.parentId).push(node.id)
    }
    const groups = new Map()
    for (const node of currentNodes) {
      const key = moduleIdentity(node)
      if (!key) continue
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(node)
    }
    const duplicate = new Map()
    for (const group of groups.values()) {
      if (group.length < 2) continue
      const ranked = [...group].sort((a, b) => {
        const childrenDiff = (children.get(b.id) || []).length - (children.get(a.id) || []).length
        if (childrenDiff !== 0) return childrenDiff
        const levelDiff = (a.parentId ? 1 : 0) - (b.parentId ? 1 : 0)
        if (levelDiff !== 0) return levelDiff
        return String(a.id).localeCompare(String(b.id))
      })
      const canonical = ranked[0]
      for (const node of ranked.slice(1)) duplicate.set(node.id, canonical.id)
    }
    if (duplicate.size === 0) break
    const replacements = new Map()
    for (const [from, to] of duplicate) {
      let target = to
      while (duplicate.has(target)) target = duplicate.get(target)
      replacements.set(from, target)
    }
    const dropped = new Set()
    for (const [from, to] of replacements) {
      const fromChildren = descendantsOf(from, children)
      const canonicalHasChildren = (children.get(to) || []).length > 0
      if (canonicalHasChildren) {
        for (const id of fromChildren) dropped.add(id)
      } else {
        const direct = children.get(from) || []
        for (const child of direct) {
          const node = currentNodes.find((item) => item.id === child)
          if (node) node.parentId = to
        }
      }
      const fromNode = currentNodes.find((item) => item.id === from)
      const toNode = currentNodes.find((item) => item.id === to)
      merged.push({
        from: fromNode && fromNode.data ? fromNode.data.label : from,
        to: toNode && toNode.data ? toNode.data.label : to,
      })
    }
    currentNodes = currentNodes.filter((node) => !replacements.has(node.id) && !dropped.has(node.id))
    const seenEdges = new Set()
    currentEdges = currentEdges
      .map((edge) => {
        const source = replacements.get(edge.source) || edge.source
        const target = replacements.get(edge.target) || edge.target
        return { ...edge, source, target }
      })
      .filter((edge) => !dropped.has(edge.source) && !dropped.has(edge.target))
      .filter((edge) => {
        const key = `${edge.source}\u0000${edge.target}\u0000${edge.label || ''}`
        if (seenEdges.has(key)) return false
        seenEdges.add(key)
        return true
      })
  }
  return { nodes: currentNodes, edges: currentEdges, merged }
}

/**
 * Reuse existing modules in merge mode. An incoming module with the same
 * source identity as an existing complete module is replaced by that module;
 * its duplicate subtree is not imported. Placeholder existing modules adopt
 * the incoming children.
 *
 * @returns incoming nodes/edges with references to existing module ids.
 */
export function reuseModules(nodes, edges, previousNodes) {
  const incoming = Array.isArray(nodes) ? nodes : []
  const previous = Array.isArray(previousNodes) ? previousNodes : []
  const previousByKey = new Map()
  const previousChildren = new Map()
  for (const node of previous) {
    if (node.parentId) {
      if (!previousChildren.has(node.parentId)) previousChildren.set(node.parentId, [])
      previousChildren.get(node.parentId).push(node.id)
    }
    const key = moduleIdentity(node)
    if (key && !previousByKey.has(key)) previousByKey.set(key, node)
  }
  const replacements = new Map()
  const dropped = new Set()
  const incomingChildren = new Map()
  for (const node of incoming) {
    if (node.parentId) {
      if (!incomingChildren.has(node.parentId)) incomingChildren.set(node.parentId, [])
      incomingChildren.get(node.parentId).push(node.id)
    }
  }
  for (const node of incoming) {
    const key = moduleIdentity(node)
    if (!key) continue
    const existing = previousByKey.get(key)
    if (!existing) continue
    replacements.set(node.id, existing.id)
    if ((previousChildren.get(existing.id) || []).length > 0) {
      for (const id of descendantsOf(node.id, incomingChildren)) dropped.add(id)
    } else {
      for (const child of incomingChildren.get(node.id) || []) {
        const childNode = incoming.find((item) => item.id === child)
        if (childNode) childNode.parentId = existing.id
      }
    }
  }
  if (replacements.size === 0) return { nodes: incoming, edges: Array.isArray(edges) ? edges : [], reused: [] }
  const kept = incoming
    .filter((node) => !replacements.has(node.id) && !dropped.has(node.id))
    .map((node) => (node.parentId && replacements.has(node.parentId) ? { ...node, parentId: replacements.get(node.parentId) } : node))
  const keptIds = new Set(kept.map((node) => node.id))
  const validIds = new Set([...keptIds, ...previous.map((node) => node.id)])
  const nextEdges = (Array.isArray(edges) ? edges : [])
    .map((edge) => ({
      ...edge,
      source: replacements.get(edge.source) || edge.source,
      target: replacements.get(edge.target) || edge.target,
    }))
    .filter((edge) => !dropped.has(edge.source) && !dropped.has(edge.target))
    .filter((edge) => validIds.has(edge.source) && validIds.has(edge.target))
  return { nodes: kept, edges: nextEdges, reused: [...replacements.entries()] }
}
