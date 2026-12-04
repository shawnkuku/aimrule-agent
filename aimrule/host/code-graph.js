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
