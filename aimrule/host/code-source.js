/* Source-file collection: the entry file plus its relative imports. */

import { readFile, stat } from 'node:fs/promises'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { collectMethodSections, isMethodLanguage, selectEntryMethod } from './code-methods.js'
import { lineAt } from './source-locate.js'
import { stripCodeComments } from './code-comments.js'

export const MAX_CODE_FILES = 16
export const MAX_CODE_CHARS = 90000

const CODE_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts',
  '.py', '.go', '.java', '.kt', '.kts', '.cs', '.rb', '.php', '.rs',
  '.swift', '.scala', '.lua', '.sh', '.bash', '.zsh', '.sql',
])

const DATA_EXTENSIONS = new Set(['.json', '.yaml', '.yml'])

/** Whether a path looks like source code the parser can read. */
export function isCodePath(path) {
  return CODE_EXTENSIONS.has(extname(String(path || '')).toLowerCase())
}

function isReadableSource(path) {
  return isCodePath(path) || DATA_EXTENSIONS.has(extname(String(path || '')).toLowerCase())
}

/**
 * Relative import specifiers of one source file. Only paths that start with a
 * dot are returned; package imports cannot be resolved from the workspace.
 */
export function codeImportSpecifiers(text) {
  const found = new Set()
  const body = String(text || '')
  for (const pattern of [
    /\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /^\s*from\s+(\.+[\w.]*)\s+import\b/gm,
    /^\s*import\s+(\.+[\w.]*)\s*$/gm,
  ]) {
    for (const match of body.matchAll(pattern)) {
      const spec = String(match[1] || '').trim()
      if (spec.startsWith('.') && !/^\.+$/.test(spec)) found.add(spec)
    }
  }
  // Python's `from . import service` names the module after the dots.
  for (const match of body.matchAll(/^\s*from\s+(\.+)\s+import\s+([^\n#]+)/gm)) {
    const dots = match[1]
    for (const raw of match[2].split(',')) {
      const name = raw.replace(/[()]/g, '').trim().split(/\s+as\s+/)[0].trim()
      if (name && name !== '*' && /^[A-Za-z_]\w*$/.test(name)) found.add(dots + name)
    }
  }
  return [...found]
}

/** Candidate files for a JS/TS-style relative specifier. */
function jsCandidates(fromDir, spec) {
  const base = resolve(fromDir, spec)
  const candidates = [base]
  if (!extname(base)) {
    for (const ext of ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts']) candidates.push(base + ext)
    for (const ext of ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts']) candidates.push(join(base, `index${ext}`))
  }
  return candidates
}

/** Candidate files for a Python relative module such as `.pricing` or `..pkg.mod`. */
function pythonCandidates(fromDir, spec) {
  const dots = (spec.match(/^\.+/) || [''])[0].length
  const rest = spec.slice(dots).replace(/\./g, '/')
  const base = resolve(fromDir, '../'.repeat(Math.max(0, dots - 1)), rest)
  return [base, `${base}.py`, join(base, '__init__.py')]
}

/**
 * Resolve one relative import within the workspace root.
 * @returns the absolute file path, or null when it is missing or outside the root.
 */
async function resolveImport(fromDir, spec, root) {
  const pythonStyle = /^\.+[A-Za-z_]/.test(spec)
  const candidates = pythonStyle ? pythonCandidates(fromDir, spec) : jsCandidates(fromDir, spec)
  for (const candidate of candidates) {
    const full = resolve(candidate)
    if (full !== root && !full.startsWith(root + sep)) continue
    const info = await stat(full).catch(() => null)
    if (info && info.isFile()) return full
  }
  return null
}

/**
 * Collect an entry source file and its relative imports, breadth first, bounded
 * by file count and total characters.
 *
 * @param entryPath - the file the user named.
 * @param rootDir - the workspace root imports must stay inside.
 * @returns `{ files: [{ path, text }], truncated, chars }`.
 */
export async function collectCodeSources(entryPath, rootDir, options = {}) {
  const root = resolve(rootDir)
  const entry = resolve(entryPath)
  if (entry !== root && !entry.startsWith(root + sep)) throw new Error('源码路径超出工作区')
  if (!isCodePath(entry)) throw new Error('只支持常见源码文件')
  const info = await stat(entry).catch(() => null)
  if (!info || !info.isFile()) throw new Error('源码文件不存在')

  const maxFiles = Number(options.maxFiles) > 0 ? Number(options.maxFiles) : MAX_CODE_FILES
  const maxChars = Number(options.maxChars) > 0 ? Number(options.maxChars) : MAX_CODE_CHARS
  const methodLanguage = isMethodLanguage(entry)

  // Class-based languages: focus on one entry method and the methods it calls.
  // Sending every method in a 300 KB file dilutes the prompt and makes the
  // model's JSON output time out.
  if (methodLanguage) {
    const rawText = await readFile(entry, 'utf8').catch(() => null)
    const fullText = rawText === null ? null : stripCodeComments(rawText, entry)
    const selected = fullText === null ? null : selectEntryMethod(fullText, options.method)
    if (fullText !== null && selected) {
      const headerStart = Math.max(0, selected.start - 4000)
      const header = fullText.slice(headerStart, selected.start)
      const excerpt = `${headerStart > 0 ? '// …\n' : ''}${header}${selected.text}`
      const excerptStart = headerStart > 0 ? Math.max(1, lineAt(fullText, headerStart) - 1) : 1
      const files = [{ path: relative(root, entry).replace(/\\/g, '/') || entry, text: excerpt, startLine: excerptStart }]
      let total = excerpt.length
      let truncated = false
      const related = await collectMethodSections(entry, selected.text, root, {
        maxChars: Math.max(0, maxChars - total),
        maxMethods: Number(options.maxMethods) > 0 ? Number(options.maxMethods) : 16,
        maxDepth: Number(options.maxDepth) > 0 ? Number(options.maxDepth) : 6,
        maxPerMethod: Number(options.maxPerMethod) > 0 ? Number(options.maxPerMethod) : 8000,
        focusClass: selected.className,
        entryLabel: `${relative(root, entry).replace(/\\/g, '/') || entry} :: ${selected.className || '?'}.${selected.name}`,
      })
      if (related.truncated) truncated = true
      for (const section of related.sections) {
        const room = maxChars - total
        if (room < 200) {
          truncated = true
          break
        }
        const text = section.text.length > room ? section.text.slice(0, room) : section.text
        files.push({ ...section, text })
        total += text.length
        if (text.length < section.text.length) truncated = true
      }
      const entryPath = relative(root, entry).replace(/\\/g, '/') || entry
      const entryLine = lineAt(fullText, selected.start)
      const methodTree = [
        {
          path: `${entryPath} :: ${selected.className || '?'}.${selected.name}`,
          file: entryPath,
          className: selected.className || '',
          name: selected.name,
          line: entryLine,
          endLine: entryLine + (selected.text.match(/\n/g) || []).length,
          caller: '',
          depth: -1,
          kind: 'entry',
        },
        ...related.sections.map((section) => ({
          path: section.path,
          file: section.file,
          className: section.className,
          name: section.name,
          line: section.startLine,
          endLine: section.endLine,
          caller: section.caller,
          depth: section.depth,
          kind: 'method',
        })),
      ]
      return { files, truncated, chars: total, focus: selected.name, methodTree }
    }
  }
  // Reserve room for called method bodies, which are the actual business logic
  // in class-based code; the entry file's declarations alone are only a map.
  const entryLimit = methodLanguage ? Math.min(maxChars, Number(options.entryMaxChars) || 30000) : maxChars
  const files = []
  const seen = new Set()
  const queue = [entry]
  let total = 0
  let truncated = false

  while (queue.length > 0 && files.length < maxFiles) {
    const file = queue.shift()
    if (seen.has(file)) continue
    seen.add(file)
    if (!isReadableSource(file)) continue
    const raw = await readFile(file, 'utf8').catch(() => null)
    const text = raw === null ? null : stripCodeComments(raw, file)
    if (text === null) continue
    const limit = file === entry ? entryLimit : maxChars
    const room = limit - total
    if (room <= 0) {
      truncated = true
      break
    }
    const clipped = text.length > room ? text.slice(0, room) : text
    if (clipped.length < text.length) truncated = true
    files.push({ path: relative(root, file).replace(/\\/g, '/') || file, text: clipped, startLine: 1 })
    total += clipped.length
    if (total >= limit) {
      truncated = true
      if (file === entry) break
      break
    }
    for (const spec of codeImportSpecifiers(text)) {
      const resolved = await resolveImport(dirname(file), spec, root)
      if (resolved && !seen.has(resolved) && !queue.includes(resolved)) queue.push(resolved)
    }
  }
  if (queue.length > 0) truncated = true

  let methodTree = []
  if (methodLanguage && files.length > 0) {
    const remaining = maxChars - total
    if (remaining > 400) {
      const related = await collectMethodSections(entry, files[0].text, root, {
        maxChars: remaining,
        maxMethods: Number(options.maxMethods) > 0 ? Number(options.maxMethods) : 20,
        maxDepth: Number(options.maxDepth) > 0 ? Number(options.maxDepth) : 6,
      })
      if (related.truncated) truncated = true
      methodTree = related.sections.map((section) => ({
        path: section.path,
        file: section.file,
        className: section.className,
        name: section.name,
        line: section.startLine,
        endLine: section.endLine,
        caller: section.caller,
        depth: section.depth,
        kind: 'method',
      }))
      for (const section of related.sections) {
        const room = maxChars - total
        if (room < 200) {
          truncated = true
          break
        }
        const text = section.text.length > room ? section.text.slice(0, room) : section.text
        files.push({ ...section, text })
        total += text.length
        if (text.length < section.text.length) truncated = true
      }
    }
  }
  return { files, truncated, chars: total, methodTree }
}
