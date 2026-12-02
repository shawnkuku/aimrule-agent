/* Resolve the code line each canvas node quotes into a navigable file location. */

/**
 * 1-based line number of a character offset.
 * @param text - the source text.
 * @param index - character offset into `text`.
 * @returns the line number, at least 1.
 */
export function lineAt(text, index) {
  const body = String(text || '')
  const offset = Math.max(0, Math.min(Number(index) || 0, body.length))
  let line = 1
  for (let i = 0; i < offset; i += 1) if (body.charCodeAt(i) === 10) line += 1
  return line
}

/** Whitespace-collapsed text plus, for every collapsed character, its offset in the original. */
function normalizedWithMap(text) {
  const body = String(text || '')
  const chars = []
  const offsets = []
  let pendingSpace = false
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i]
    if (/\s/.test(ch)) {
      pendingSpace = chars.length > 0
      continue
    }
    if (pendingSpace) {
      chars.push(' ')
      offsets.push(i)
      pendingSpace = false
    }
    chars.push(ch)
    offsets.push(i)
  }
  return { text: chars.join(''), offsets }
}

function quoteCandidates(quote) {
  const raw = String(quote || '').trim()
  if (!raw) return []
  const list = [raw]
  // A quoted code line often carries a trailing comment or ellipsis; strip
  // decorations before falling back to the first distinctive token.
  const cleaned = raw.replace(/^[…\.\s]+|[…\.\s]+$/g, '').trim()
  if (cleaned && cleaned !== raw) list.push(cleaned)
  if (cleaned.length > 24) list.push(cleaned.slice(0, 24))
  if (cleaned.length > 12) list.push(cleaned.slice(0, 12))
  return [...new Set(list)]
}

function matchInText(text, quote) {
  if (String(quote || '').trim().length < 4) return null
  const body = String(text || '')
  for (const candidate of quoteCandidates(quote)) {
    const exact = body.indexOf(candidate)
    if (exact >= 0) return { index: exact, length: candidate.length, exact: true }
  }
  const haystack = normalizedWithMap(body)
  for (const candidate of quoteCandidates(quote)) {
    const needle = normalizedWithMap(candidate).text
    if (needle.length < 4) continue
    const found = haystack.text.indexOf(needle)
    if (found >= 0) {
      const start = haystack.offsets[found] ?? 0
      const end = haystack.offsets[found + needle.length - 1] ?? start
      return { index: start, length: Math.max(1, end - start + 1), exact: false }
    }
  }
  return null
}

/** Path normalized for comparison: forward slashes, no leading `./` or `/`. */
export function normalizeSourcePath(path) {
  return String(path || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '')
}

/** Whether a node already carries a usable file and positive line. */
export function hasSourceLocation(node) {
  const data = (node && node.data) || {}
  return Boolean(data.file) && Number(data.line) > 0
}

/**
 * Attach `data.file` and `data.line` to nodes whose `sourceRef` quotes a source
 * line. The model is asked for the file but its line numbers are unreliable, so
 * the line is recovered from the quote inside the collected excerpts.
 *
 * @param nodes - normalized canvas nodes (mutated in place).
 * @param files - `{ path, text, startLine? }` excerpts the model was given.
 * @returns the number of nodes that received a line.
 */
export function locateNodeSources(nodes, files) {
  const list = (Array.isArray(nodes) ? nodes : []).map((node) => ({ node, data: node && node.data })).filter((item) => item.data)
  const sources = (Array.isArray(files) ? files : [])
    .filter((file) => file && typeof file.text === 'string' && file.path)
    .map((file) => ({
      path: normalizeSourcePath(file.path),
      text: file.text,
      startLine: Math.max(1, Number(file.startLine) || 1),
    }))
  if (sources.length === 0) return 0
  let located = 0
  for (const { data } of list) {
    const quote = String(data.sourceRef || '').trim()
    const currentFile = normalizeSourcePath(data.file)
    if (!quote && !currentFile) continue
    if (Number(data.line) > 0) {
      // A line the author entered survives; only fill a missing file name.
      if (!data.file && sources.length === 1) data.file = sources[0].path
      located += 1
      continue
    }
    // `path:42` in sourceRef is already a location.
    const explicit = quote.match(/^(.+?):(\d+)(?:-\d+)?$/)
    if (explicit) {
      const wanted = normalizeSourcePath(explicit[1])
      const hit = sources.find((file) => file.path === wanted || file.path.endsWith(`/${wanted}`))
      if (hit) {
        data.file = hit.path
        data.line = Number(explicit[2])
        data.endLine = data.line
        located += 1
        continue
      }
    }
    const preferred = currentFile
      ? sources.filter((file) => file.path === currentFile || file.path.endsWith(`/${currentFile}`))
      : []
    const ordered = [...preferred, ...sources.filter((file) => !preferred.includes(file))]
    let best = null
    for (const file of ordered) {
      const match = matchInText(file.text, quote)
      if (!match) continue
      const candidate = {
        file: file.path,
        line: file.startLine + lineAt(file.text, match.index) - 1,
        length: match.length,
        exact: match.exact,
      }
      if (
        !best ||
        (candidate.length > best.length) ||
        (candidate.length === best.length && candidate.exact && !best.exact)
      ) {
        best = candidate
      }
    }
    if (best) {
      data.file = best.file
      data.line = best.line
      data.endLine = best.line
      located += 1
    } else if (currentFile) {
      // Keep the model's file name even when the quote could not be found.
      data.file = currentFile
      data.line = 0
    }
  }
  return located
}


/**
 * Re-anchor a stored line after the file has changed. The quote (sourceRef) is
 * the stable anchor; the stored line is only a hint for choosing between
 * repeated occurrences.
 *
 * @param text - the current file text.
 * @param quote - the verbatim source quote stored on the node.
 * @param nearLine - the previously stored 1-based line.
 * @returns `{ line, endLine, matched }` with a clamped line.
 */
export function resolveQuoteLine(text, quote, nearLine = 0) {
  const body = String(text || '')
  const lines = body.split(/\r?\n/)
  const total = Math.max(1, lines.length)
  const near = Math.max(1, Math.min(total, Math.floor(Number(nearLine) || 1)))
  const quoteLines = String(quote || '')
    .trim()
    .replace(/^[`'"]+|[`'"]+$/g, '')
    .split(/\r?\n/)
    .map((line) => normalizedWithMap(line).text)
    .filter((line) => line.length >= 4)
  if (quoteLines.length === 0) return { line: near, endLine: near, matched: false }
  let best = null
  for (let index = 0; index < lines.length; index += 1) {
    const flat = normalizedWithMap(lines[index]).text
    if (!flat) continue
    let score = 0
    for (const needle of quoteLines) {
      if (flat.includes(needle)) score += needle.length
    }
    if (score <= 0) continue
    const distance = Math.abs(index + 1 - near)
    if (!best || score > best.score || (score === best.score && distance < best.distance)) {
      best = { line: index + 1, score, distance }
    }
  }
  if (best) return { line: best.line, endLine: best.line + quoteLines.length - 1, matched: true }
  // A multi-line quote can still match the joined body even when no single
  // line carries all of it.
  const match = matchInText(body, quote)
  if (match) {
    const line = lineAt(body, match.index)
    return { line, endLine: line + quoteLines.length - 1, matched: true }
  }
  return { line: near, endLine: near, matched: false }
}
