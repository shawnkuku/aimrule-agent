/* Cross-file method expansion for brace-language source files (C#, Java, Go, …). */

import { readdir, readFile, stat } from 'node:fs/promises'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { lineAt } from './source-locate.js'
import { stripCodeComments } from './code-comments.js'

const METHOD_EXTENSIONS = new Set([
  '.cs', '.java', '.kt', '.kts', '.scala', '.swift', '.go', '.rs', '.php', '.dart',
])

const MODEL_EXTENSIONS = new Set(['.cs', '.java', '.kt', '.kts', '.scala', '.swift', '.go', '.rs', '.php', '.dart'])

const SKIP_DIRS = new Set([
  'node_modules', '.git', '.aimrule', '.svn', '.hg', 'bin', 'obj', 'packages',
  'dist', 'build', 'out', 'target', 'TestResults', 'wwwroot', 'coverage',
])

const MODIFIERS = '(?:public|private|protected|internal|static|virtual|override|async|sealed|partial|extern|unsafe|new|abstract|synchronized|final|native|default|readonly|const|volatile)'

const NON_DECLARATIONS = new Set([
  'if', 'for', 'foreach', 'while', 'switch', 'catch', 'using', 'lock', 'return',
  'throw', 'new', 'else', 'case', 'await', 'yield', 'do', 'try', 'finally', 'when',
  'sizeof', 'typeof', 'nameof', 'default', 'checked', 'unchecked', 'fixed',
])

/** Framework/library calls that never carry business rules. */
const NOISE = new Set([
  'ToString', 'GetType', 'Equals', 'GetHashCode', 'ReferenceEquals',
  'GetRequiredService', 'GetService', 'GetValue', 'SetValue', 'GetSection',
  'AddDays', 'AddMonths', 'AddYears', 'AddHours', 'AddMinutes', 'AddSeconds', 'AddMilliseconds',
  'Format', 'Parse', 'TryParse', 'Contains', 'StartsWith', 'EndsWith', 'Replace', 'Split', 'Trim',
  'Substring', 'IndexOf', 'LastIndexOf', 'Join', 'Any', 'All', 'Count', 'Select', 'Where',
  'First', 'FirstOrDefault', 'Last', 'LastOrDefault', 'Single', 'SingleOrDefault', 'ToList',
  'ToArray', 'ToDictionary', 'ForEach', 'Clear', 'Add', 'Remove', 'RemoveAt', 'Insert', 'Sort',
  'OrderBy', 'ThenBy', 'GroupBy', 'Sum', 'Max', 'Min', 'Average', 'Distinct', 'Concat', 'Skip', 'Take',
  'LogInfo', 'LogError', 'LogWarn', 'LogDebug', 'WriteLine', 'Write', 'Print', 'Console', 'Sleep',
  'Wait', 'Dispose', 'Close', 'Open', 'Read', 'ReadLine', 'GetEnumerator', 'MoveNext',
  'StringBuilder', 'DateTime', 'Guid', 'Convert', 'Math', 'string', 'decimal', 'double', 'int',
])

/**
 * Calls made in one source excerpt: `{ name, receiver }`, receiver being the
 * identifier before the dot when the call is a member access.
 */
export function calledMethods(text) {
  const code = String(text || '')
  const found = []
  const seen = new Set()
  for (const match of code.matchAll(/(?:(\.)\s*)?\b([A-Za-z_]\w*)\s*\(/g)) {
    const receiver = match[1] ? (code.slice(0, match.index).match(/([A-Za-z_]\w*)\s*$/) || [])[1] || null : null
    const name = match[2]
    if (!name || NON_DECLARATIONS.has(name) || NOISE.has(name)) continue
    const key = `${receiver || ''}.${name}`
    if (seen.has(key)) continue
    seen.add(key)
    found.push({ name, receiver })
  }
  return found
}

/** Variable name → declared type, for choosing the right same-named method. */
export function variableTypes(text) {
  const types = new Map()
  const code = String(text || '')
  for (const match of code.matchAll(/\b([A-Z][A-Za-z0-9_]*)\s+([a-z_]\w*)\s*(?:=|;|,|\))/g)) {
    if (!types.has(match[2])) types.set(match[2], match[1])
  }
  for (const match of code.matchAll(/\b([a-z_]\w*)\s*=\s*new\s+([A-Z][A-Za-z0-9_]*)\s*\(/g)) {
    if (!types.has(match[1])) types.set(match[1], match[2])
  }
  return types
}

/** Index of `{`, `}` while ignoring comments and string/char literals. */
function findMatchingBrace(text, open) {
  let depth = 0
  let i = open
  while (i < text.length) {
    const ch = text[i]
    if (ch === '/' && text[i + 1] === '/') {
      i = text.indexOf('\n', i)
      if (i < 0) return -1
      continue
    }
    if (ch === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2)
      if (i < 0) return -1
      i += 2
      continue
    }
    if (ch === '@' && text[i + 1] === '"') {
      i += 2
      while (i < text.length) {
        if (text[i] === '"' && text[i + 1] === '"') {
          i += 2
          continue
        }
        if (text[i] === '"') {
          i += 1
          break
        }
        i += 1
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      const quote = ch
      i += 1
      while (i < text.length) {
        if (text[i] === '\\') {
          i += 2
          continue
        }
        if (text[i] === quote) {
          i += 1
          break
        }
        i += 1
      }
      continue
    }
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return i
    }
    i += 1
  }
  return -1
}

/** Every method with a brace or expression body in one file. */
export function extractMethods(text) {
  const code = String(text || '')
  const classes = []
  for (const match of code.matchAll(/\b(?:class|record|struct|interface)\s+([A-Za-z_]\w*)/g)) {
    classes.push({ name: match[1], index: match.index })
  }
  const classNameAt = (index) => {
    let name = ''
    for (const entry of classes) {
      if (entry.index > index) break
      name = entry.name
    }
    return name
  }
  const pattern = new RegExp(`^[ \\t]*(?:${MODIFIERS}\\s+)*([\\w<>\\[\\],\\.\\?]+)\\s+([A-Za-z_]\\w*)\\s*\\([^;{}]*\\)\\s*`, 'gm')
  const methods = []
  let match
  while ((match = pattern.exec(code)) !== null) {
    const type = match[1]
    const name = match[2]
    if (NON_DECLARATIONS.has(type) || NON_DECLARATIONS.has(name)) continue
    let cursor = pattern.lastIndex
    while (/\s/.test(code[cursor] || '')) cursor += 1
    if (code.startsWith('throws', cursor)) {
      const open = code.indexOf('{', cursor)
      const semi = code.indexOf(';', cursor)
      if (open < 0 || (semi >= 0 && semi < open)) continue
      cursor = open
    }
    if (code.startsWith('where', cursor)) {
      const open = code.indexOf('{', cursor)
      const semi = code.indexOf(';', cursor)
      if (open < 0 || (semi >= 0 && semi < open)) continue
      cursor = open
    }
    if (code[cursor] === '{') {
      const end = findMatchingBrace(code, cursor)
      if (end < 0) continue
      methods.push({
        name,
        type,
        className: classNameAt(match.index),
        start: match.index,
        signature: code.slice(match.index, cursor),
        text: code.slice(match.index, end + 1),
      })
      pattern.lastIndex = end + 1
      continue
    }
    if (code.startsWith('=>', cursor)) {
      const semi = code.indexOf(';', cursor)
      if (semi < 0) continue
      methods.push({
        name,
        type,
        className: classNameAt(match.index),
        start: match.index,
        signature: code.slice(match.index, cursor),
        text: code.slice(match.index, semi + 1),
      })
      pattern.lastIndex = semi + 1
    }
  }
  return methods
}

/**
 * Pick the method a single-file parse should focus on: the requested one, else
 * the first public method with a branch (the usual business entry point).
 */
export function selectEntryMethod(text, wanted) {
  const methods = extractMethods(text).filter((method) => method.className && method.name !== method.className)
  if (methods.length === 0) return null
  if (wanted) {
    const needle = String(wanted).toLowerCase()
    const exact = methods.find((method) =>
      method.name.toLowerCase() === needle || `${method.className}.${method.name}`.toLowerCase() === needle,
    )
    if (exact) return exact
  }
  return methods.find((method) => /\b(?:if|switch|for|foreach|while)\s*\(/.test(method.text)) || methods[0]
}

async function listCodeFiles(root, limit) {
  const found = []
  const walk = async (directory) => {
    if (found.length >= limit) return
    let list = []
    try {
      list = await readdir(directory, { withFileTypes: true })
    } catch {
      return
    }
    list.sort((a, b) => a.name.localeCompare(b.name))
    for (const item of list) {
      if (found.length >= limit) return
      if (item.name.startsWith('.')) continue
      if (item.isDirectory()) {
        if (SKIP_DIRS.has(item.name)) continue
        await walk(join(directory, item.name))
      } else if (item.isFile() && METHOD_EXTENSIONS.has(extname(item.name).toLowerCase())) {
        found.push(join(directory, item.name))
      }
    }
  }
  await walk(root)
  return found
}

/**
 * Method bodies reachable from the entry excerpt, one excerpt per method.
 *
 * @param entryPath - the file the user named.
 * @param entryText - the entry excerpt whose calls are followed.
 * @param rootDir - workspace root.
 * @param options - `{ maxMethods, maxChars, maxScanFiles, maxDepth, maxPerMethod }`.
 * @returns `{ sections, truncated }`.
 */
export async function collectMethodSections(entryPath, entryText, rootDir, options = {}) {
  entryText = stripCodeComments(entryText, entryPath)
  if (!MODEL_EXTENSIONS.has(extname(entryPath).toLowerCase())) return { sections: [], truncated: false }
  const root = resolve(rootDir)
  const maxMethods = Number(options.maxMethods) > 0 ? Number(options.maxMethods) : 8
  const maxChars = Number(options.maxChars) > 0 ? Number(options.maxChars) : 26000
  const maxScanFiles = Number(options.maxScanFiles) > 0 ? Number(options.maxScanFiles) : 180
  const maxDepth = Number(options.maxDepth) > 0 ? Number(options.maxDepth) : 3
  const entryDir = dirname(entryPath)
  const types = variableTypes(entryText)
  const referencedTypes = new Set([...types.values()])
  for (const match of String(entryText).matchAll(/\bnew\s+([A-Z][A-Za-z0-9_]*)\s*\(/g)) referencedTypes.add(match[1])

  const cache = new Map()
  const read = async (file) => {
    if (!cache.has(file)) {
      const raw = await readFile(file, 'utf8').catch(() => null)
      cache.set(file, raw === null ? null : stripCodeComments(raw, file))
    }
    return cache.get(file)
  }

  const index = new Map()
  const addFileToIndex = async (file) => {
    const text = await read(file)
    if (text === null) return
    for (const method of extractMethods(text)) {
      if (!index.has(method.name)) index.set(method.name, [])
      index.get(method.name).push({ ...method, file, fullText: text })
    }
  }

  // Same directory first: most call targets live beside the entry file.
  let sameDir = []
  try {
    sameDir = await readdir(entryDir, { withFileTypes: true })
  } catch {
    sameDir = []
  }
  for (const item of sameDir) {
    if (!item.isFile()) continue
    const file = join(entryDir, item.name)
    if (file === resolve(entryPath)) continue
    if (MODEL_EXTENSIONS.has(extname(item.name).toLowerCase())) await addFileToIndex(file)
  }

  // Prefer files named after a type referenced by the entry, then any remaining
  // workspace file, bounded so a large solution cannot stall the request.
  const missing = () => calledMethods(entryText).filter((call) => !index.has(call.name))
  if (missing().length > 0) {
    const candidates = await listCodeFiles(root, maxScanFiles)
    candidates.sort((a, b) => {
      const aType = referencedTypes.has(a.slice(a.lastIndexOf(sep) + 1).replace(/\.[^.]+$/, '')) ? 0 : 1
      const bType = referencedTypes.has(b.slice(b.lastIndexOf(sep) + 1).replace(/\.[^.]+$/, '')) ? 0 : 1
      return aType - bType
    })
    for (const file of candidates) {
      if (file === resolve(entryPath)) continue
      if (extname(file).toLowerCase() === extname(entryPath).toLowerCase() && index.size > 0) {
        // Still scan: the def may be in a later file.
      }
      await addFileToIndex(file)
      if (missing().length === 0) break
    }
  }

  const sections = []
  const used = new Set()
  let chars = 0
  let truncated = false
  const primary = calledMethods(entryText).map((call) => ({ ...call, depth: 0, ownerClass: options.focusClass || '', caller: options.entryLabel || '' }))
  const secondary = []
  let primaryTaken = 0
  while (sections.length < maxMethods && chars < maxChars) {
    let call
    if (primaryTaken < 4 && primary.length > 0) call = primary.shift()
    else if (secondary.length > 0) call = secondary.shift()
    else if (primary.length > 0) call = primary.shift()
    else break
    const candidates = (index.get(call.name) || []).filter((method) => !String(entryText).includes(method.signature.trim()))
    if (candidates.length === 0) continue
    const preferred = (call.receiver && types.get(call.receiver)) || call.ownerClass
    const method =
      candidates.find((item) => preferred && item.className === preferred) ||
      candidates.find((item) => !preferred || referencedTypes.has(item.className)) ||
      candidates[0]
    if (!method) continue
    const methodKey = `${method.file}:${method.className || ''}:${method.name}`
    if (used.has(methodKey)) continue
    used.add(methodKey)
    if (call.depth === 0) primaryTaken += 1
    const room = Math.min(maxChars - chars, Number(options.maxPerMethod) > 0 ? Number(options.maxPerMethod) : 9000)
    if (room < 400) {
      truncated = true
      break
    }
    const text = method.text.length > room ? method.text.slice(0, room) : method.text
    if (text.length < method.text.length) truncated = true
    const relativeFile = relative(root, method.file).replace(/\\/g, '/')
    const sectionPath = `${relativeFile} :: ${method.className || '?'}.${method.name}`
    const startLine = lineAt(method.fullText, method.start)
    sections.push({
      kind: 'method',
      path: sectionPath,
      file: relativeFile,
      className: method.className || '',
      name: method.name,
      startLine,
      endLine: startLine + (text.match(/\n/g) || []).length,
      depth: call.depth,
      caller: call.caller || '',
      text,
    })
    chars += text.length
    if (call.depth < maxDepth) {
      for (const next of calledMethods(method.text)) secondary.push({ ...next, depth: call.depth + 1, ownerClass: method.className, caller: sectionPath })
    }
  }
  if (primary.length > 0 || secondary.length > 0) truncated = true
  return { sections, truncated }
}

/** Whether method expansion applies to a path. */
export function isMethodLanguage(path) {
  return MODEL_EXTENSIONS.has(extname(String(path || '')).toLowerCase())
}
