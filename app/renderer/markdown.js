// Claude's answers as the chat shows them: Markdown read into a tree of plain
// nodes (a string is text; { tag, children } an element of TAGS), then built
// with createElement and text nodes, never innerHTML, so nothing in an answer
// becomes markup or script. Links show as text with their address on hover:
// the window never navigates.

const TAGS = new Set([
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'em', 'del', 'code', 'pre', 'ul', 'ol', 'li', 'blockquote', 'hr',
  'br', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
])
// Longer than this, an answer is shown as it is written: reading it would cost more than it shows.
export const MARKDOWN_MAX = 50_000

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const QUOTE = /^ {0,3}> ?(.*)$/
const ITEM = /^( *)([-*+]|\d{1,9}[.)])(?:[ \t]+(.*)|$)/
const TABLE_RULE = /^ *\|? *:?-+:? *(\| *:?-+:? *)*\|? *$/
const BLANK = /^\s*$/

const indentOf = line => line.match(/^ */)[0].length
const isBlank = line => BLANK.test(line)
const isTableStart = (lines, i) => lines[i].includes('|') && i + 1 < lines.length && lines[i + 1].includes('-') && TABLE_RULE.test(lines[i + 1])

function startsBlock(lines, i) {
  const line = lines[i]
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || ITEM.test(line) || isTableStart(lines, i)
}

function cellsOf(row) {
  const cells = []
  let cell = ''
  const body = row.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '')
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '\\' && body[i + 1] === '|') {
      cell += '|'
      i++
    } else if (body[i] === '|') {
      cells.push(cell.trim())
      cell = ''
    } else cell += body[i]
  }
  cells.push(cell.trim())
  return cells
}

function alignOf(cell) {
  const left = cell.startsWith(':')
  const right = cell.endsWith(':')
  return left && right ? 'center' : right ? 'right' : left ? 'left' : undefined
}

function table(lines, i) {
  const aligns = cellsOf(lines[i + 1]).map(alignOf)
  const row = (text, tag) => ({
    tag: 'tr',
    children: aligns.map((align, k) => ({ tag, children: inline(cellsOf(text)[k] ?? ''), ...(align ? { align } : {}) })),
  })
  const body = []
  let next = i + 2
  while (next < lines.length && !isBlank(lines[next]) && lines[next].includes('|')) body.push(row(lines[next++], 'td'))
  const node = { tag: 'table', children: [{ tag: 'thead', children: [row(lines[i], 'th')] }] }
  if (body.length > 0) node.children.push({ tag: 'tbody', children: body })
  return { node, next }
}

function list(lines, i) {
  const first = lines[i].match(ITEM)
  const base = first[1].length
  const isOrdered = /\d/.test(first[2])
  const items = []
  let next = i
  while (next < lines.length) {
    const marker = lines[next].match(ITEM)
    if (!marker || marker[1].length !== base || /\d/.test(marker[2]) !== isOrdered) break
    const contentIndent = base + marker[2].length + 1
    const content = [marker[3] ?? '']
    next++
    while (next < lines.length) {
      const line = lines[next]
      if (isBlank(line)) {
        let ahead = next + 1
        while (ahead < lines.length && isBlank(lines[ahead])) ahead++
        if (ahead < lines.length && indentOf(lines[ahead]) > base) {
          content.push(...lines.slice(next, ahead).map(() => ''))
          next = ahead
          continue
        }
        break
      }
      if (indentOf(line) > base) content.push(line.slice(Math.min(indentOf(line), contentIndent)))
      else if (!isBlank(content.at(-1)) && !startsBlock(lines, next)) content.push(line)
      else break
      next++
    }
    items.push({ tag: 'li', children: blocks(content) })
    let ahead = next
    while (ahead < lines.length && isBlank(lines[ahead])) ahead++
    const sibling = ahead < lines.length ? lines[ahead].match(ITEM) : undefined
    if (sibling && sibling[1].length === base && /\d/.test(sibling[2]) === isOrdered) next = ahead
    else break
  }
  const start = isOrdered ? Number.parseInt(first[2], 10) : 1
  return { node: { tag: isOrdered ? 'ol' : 'ul', children: items, ...(start !== 1 ? { start } : {}) }, next }
}

function blocks(lines) {
  const nodes = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (isBlank(line)) {
      i++
      continue
    }
    const fence = line.match(FENCE)
    if (fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
      const close = new RegExp(`^ {0,3}${fence[1][0] === '`' ? '`' : '~'}{${fence[1].length},}[ \\t]*$`)
      const code = []
      i++
      while (i < lines.length && !close.test(lines[i])) code.push(lines[i++])
      i++
      nodes.push({ tag: 'pre', children: [{ tag: 'code', children: [code.join('\n')] }] })
      continue
    }
    const heading = line.match(HEADING)
    if (heading) {
      nodes.push({ tag: `h${heading[1].length}`, children: inline(heading[2] ?? '') })
      i++
      continue
    }
    if (RULE.test(line)) {
      nodes.push({ tag: 'hr' })
      i++
      continue
    }
    if (QUOTE.test(line)) {
      const quoted = []
      while (i < lines.length && QUOTE.test(lines[i])) quoted.push(lines[i++].match(QUOTE)[1])
      nodes.push({ tag: 'blockquote', children: blocks(quoted) })
      continue
    }
    if (ITEM.test(line)) {
      const { node, next } = list(lines, i)
      nodes.push(node)
      i = next
      continue
    }
    if (isTableStart(lines, i)) {
      const { node, next } = table(lines, i)
      nodes.push(node)
      i = next
      continue
    }
    const paragraph = [line.trim()]
    i++
    while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines, i)) paragraph.push(lines[i++].trim())
    nodes.push({ tag: 'p', children: inline(paragraph.join('\n')) })
  }
  return nodes
}

const ESCAPABLE = /[\\`*_{}[\]()#+\-.!|~<>]/
const LINK = /^!?\[((?:[^[\]\n]|\[[^\]\n]*\])*)\]\(\s*<?([^\s)>]*)>?(?:\s+"[^"\n]*")?\s*\)/
const AUTOLINK = /^<(https?:\/\/[^\s>]+)>/
const BARE_URL = /^https?:\/\/[^\s<]*[^\s<.,;:!?)\]'"]/
const EMPHASIS = [
  [/^\*\*(?=\S)([^\n]*?\S)\*\*(?!\*)/, 'strong'],
  [/^__(?=\S)([^\n]*?\S)__(?!\w)/, 'strong', true],
  [/^~~(?=\S)([^\n]*?\S)~~/, 'del'],
  [/^\*(?=[^\s*])([^\n]*?[^\s*])\*(?!\*)/, 'em'],
  [/^_(?=[^\s_])([^\n]*?[^\s_])_(?!\w)/, 'em', true],
]

/** A line or paragraph of text as inline nodes: emphasis, code, links and line breaks. */
export function inline(text) {
  const nodes = []
  let plain = ''
  const flush = () => {
    if (plain) nodes.push(plain)
    plain = ''
  }
  const push = node => {
    flush()
    nodes.push(node)
  }
  let i = 0
  while (i < text.length) {
    const char = text[i]
    const rest = text.slice(i)
    const isWordBefore = i > 0 && /\w/.test(text[i - 1])
    if (char === '\\' && ESCAPABLE.test(text[i + 1] ?? '')) {
      plain += text[i + 1]
      i += 2
      continue
    }
    if (char === '\n') {
      push({ tag: 'br' })
      i++
      continue
    }
    if (char === '`') {
      const run = rest.match(/^`+/)[0]
      const end = text.indexOf(run, i + run.length)
      if (end !== -1 && text[end + run.length] !== '`') {
        let code = text.slice(i + run.length, end).replace(/\n/g, ' ')
        if (code.length > 2 && code.startsWith(' ') && code.endsWith(' ')) code = code.slice(1, -1)
        push({ tag: 'code', children: [code] })
        i = end + run.length
        continue
      }
      plain += run
      i += run.length
      continue
    }
    if (char === '[' || (char === '!' && text[i + 1] === '[')) {
      const link = rest.match(LINK)
      if (link) {
        const label = inline(link[1])
        push({ tag: 'a', children: label.length > 0 ? label : [link[2]], ...(link[2] ? { title: link[2] } : {}) })
        i += link[0].length
        continue
      }
    }
    if (char === '<') {
      const link = rest.match(AUTOLINK)
      if (link) {
        push({ tag: 'a', children: [link[1]], title: link[1] })
        i += link[0].length
        continue
      }
    }
    if (char === 'h' && !isWordBefore) {
      const link = rest.match(BARE_URL)
      if (link) {
        push({ tag: 'a', children: [link[0]], title: link[0] })
        i += link[0].length
        continue
      }
    }
    if (char === '*' || char === '_' || char === '~') {
      const found = EMPHASIS.find(([pattern, , isWordBound]) => !(isWordBound && isWordBefore) && pattern.test(rest))
      if (found) {
        const [pattern, tag] = found
        const match = rest.match(pattern)
        push({ tag, children: inline(match[1]) })
        i += match[0].length
        continue
      }
    }
    plain += char
    i++
  }
  flush()
  return nodes
}

/** An answer's Markdown as block nodes. */
export function parseMarkdown(markdown) {
  return blocks(String(markdown ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'))
}

function toElement(doc, node) {
  if (typeof node === 'string') return doc.createTextNode(node)
  const element = doc.createElement(TAGS.has(node.tag) ? node.tag : 'span')
  if (typeof node.title === 'string') element.title = node.title
  if (typeof node.start === 'number') element.start = node.start
  if (node.align === 'left' || node.align === 'center' || node.align === 'right') element.style.textAlign = node.align
  for (const child of node.children ?? []) element.append(toElement(doc, child))
  return element
}

/** An answer as the chat's elements; a very long one as its text, unread. */
export function markdownElements(doc, markdown) {
  const text = String(markdown ?? '')
  if (text.length > MARKDOWN_MAX) return [doc.createTextNode(text)]
  return parseMarkdown(text).map(node => toElement(doc, node))
}
