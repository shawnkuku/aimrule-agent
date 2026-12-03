/* Remove commented-out code before it reaches the extraction model.
 * Offsets and newlines are preserved so sourceRef line numbers stay valid. */

const C_LIKE = new Set([
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'mts', 'cts',
  'cs', 'java', 'kt', 'kts', 'go', 'rs', 'swift', 'scala', 'php', 'c', 'h', 'cpp', 'hpp', 'm', 'mm',
])
const HASH_LIKE = new Set(['py', 'rb', 'sh', 'bash', 'zsh', 'pl', 'r', 'yaml', 'yml', 'toml'])
const DASH_LIKE = new Set(['sql', 'lua'])
const HTML_LIKE = new Set(['html', 'htm', 'xml', 'xaml', 'vue', 'svelte'])

function extensionOf(file) {
  const name = String(file || '').toLowerCase().split('/').pop() || ''
  const dot = name.lastIndexOf('.')
  return dot === -1 ? '' : name.slice(dot + 1)
}

function blank(text) {
  return String(text || '').replace(/[^\n]/g, ' ')
}

/** Strip // and block comments while keeping strings and newlines intact. */
export function stripCLikeComments(text) {
  const body = String(text || '')
  let out = ''
  let index = 0
  let quote = ''
  let verbatim = false
  while (index < body.length) {
    const char = body[index]
    const next = body[index + 1]
    if (quote) {
      out += char
      if (verbatim) {
        if (char === '"' && next === '"') {
          out += next
          index += 2
          continue
        }
        if (char === '"') {
          quote = ''
          verbatim = false
        }
        index += 1
        continue
      }
      if (char === '\\') {
        out += next || ''
        index += 2
        continue
      }
      if (char === quote) quote = ''
      index += 1
      continue
    }
    if (char === '@' && next === '"') {
      quote = '"'
      verbatim = true
      out += '@"'
      index += 2
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char
      out += char
      index += 1
      continue
    }
    if (char === '/' && next === '/') {
      while (index < body.length && body[index] !== '\n') {
        out += ' '
        index += 1
      }
      continue
    }
    if (char === '/' && next === '*') {
      out += '  '
      index += 2
      while (index < body.length) {
        if (body[index] === '*' && body[index + 1] === '/') {
          out += '  '
          index += 2
          break
        }
        out += body[index] === '\n' ? '\n' : ' '
        index += 1
      }
      continue
    }
    out += char
    index += 1
  }
  return out
}

/** Blank literal `#if false` / `#if 0` branches, keeping the else branch. */
export function stripDisabledBlocks(text) {
  const lines = String(text || '').split('\n')
  const stack = []
  const out = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (/^#if\s+(?:false|0)\b/.test(trimmed)) {
      stack.push({ disabled: true })
      out.push(blank(line))
      continue
    }
    if (/^#if\b/.test(trimmed)) {
      if (stack.length > 0) stack.push({ disabled: false })
      out.push(stack.some((entry) => entry.disabled) ? blank(line) : line)
      continue
    }
    if (/^#else\b/.test(trimmed)) {
      if (stack.length > 0) {
        const top = stack[stack.length - 1]
        top.disabled = !top.disabled
      }
      out.push(blank(line))
      continue
    }
    if (/^#endif\b/.test(trimmed)) {
      if (stack.length > 0) stack.pop()
      out.push(blank(line))
      continue
    }
    out.push(stack.some((entry) => entry.disabled) ? blank(line) : line)
  }
  return out.join('\n')
}

/** Strip # comments for Python, shell, Ruby, etc. */
export function stripHashComments(text) {
  const body = String(text || '')
  let out = ''
  let index = 0
  let quote = ''
  let triple = false
  while (index < body.length) {
    const char = body[index]
    if (quote) {
      if (char === '\\' && !triple) {
        out += char + (body[index + 1] || '')
        index += 2
        continue
      }
      if (char === quote) {
        if (triple && body.slice(index, index + 3) === quote.repeat(3)) {
          out += quote.repeat(3)
          index += 3
          quote = ''
          triple = false
          continue
        }
        if (!triple) quote = ''
      }
      out += char
      index += 1
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      triple = body.slice(index, index + 3) === char.repeat(3)
      out += triple ? char.repeat(3) : char
      index += triple ? 3 : 1
      continue
    }
    if (char === '#') {
      while (index < body.length && body[index] !== '\n') {
        out += ' '
        index += 1
      }
      continue
    }
    out += char
    index += 1
  }
  return out
}

/** Strip -- and block comments for SQL and Lua, respecting quoted strings. */
export function stripDashComments(text) {
  const body = String(text || '')
  let out = ''
  let index = 0
  let quote = ''
  while (index < body.length) {
    const char = body[index]
    const next = body[index + 1]
    if (quote) {
      out += char
      if (char === '\\') {
        out += next || ''
        index += 2
        continue
      }
      if (char === quote) quote = ''
      index += 1
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      out += char
      index += 1
      continue
    }
    if (char === '-' && next === '-') {
      while (index < body.length && body[index] !== '\n') {
        out += ' '
        index += 1
      }
      continue
    }
    if (char === '/' && next === '*') {
      out += '  '
      index += 2
      while (index < body.length) {
        if (body[index] === '*' && body[index + 1] === '/') {
          out += '  '
          index += 2
          break
        }
        out += body[index] === '\n' ? '\n' : ' '
        index += 1
      }
      continue
    }
    out += char
    index += 1
  }
  return out
}

/** Strip HTML/XML comments. */
export function stripHtmlComments(text) {
  return String(text || '').replace(/<!--[\s\S]*?-->/g, (match) => blank(match))
}

/**
 * Strip comments for one source file, preserving line count and line lengths.
 * @param text - source text.
 * @param file - path or extension used to choose the syntax.
 * @returns source text with comments blanked out.
 */
export function stripCodeComments(text, file = '') {
  const ext = extensionOf(file)
  if (C_LIKE.has(ext)) {
    const stripped = stripCLikeComments(text)
    return ext === 'cs' ? stripDisabledBlocks(stripped) : stripped
  }
  if (HASH_LIKE.has(ext)) return stripHashComments(text)
  if (DASH_LIKE.has(ext)) return stripDashComments(text)
  if (HTML_LIKE.has(ext)) return stripHtmlComments(text)
  return stripCLikeComments(text)
}
