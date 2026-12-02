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
