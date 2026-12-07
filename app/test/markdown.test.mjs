// Claude's answers in the chat: Markdown read into plain nodes, built without innerHTML.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MARKDOWN_MAX, inline, markdownElements, parseMarkdown } from '../renderer/markdown.js'

test('headings, paragraphs and rules are blocks; a paragraph keeps its line breaks', () => {
  assert.deepEqual(parseMarkdown('# Title\n\nSTATUS: done\nDECISION: none\n\n---\n### Small'), [
    { tag: 'h1', children: ['Title'] },
    { tag: 'p', children: ['STATUS: done', { tag: 'br' }, 'DECISION: none'] },
    { tag: 'hr' },
    { tag: 'h3', children: ['Small'] },
  ])
})

test('bold, italic, strikethrough and inline code, nested where they nest', () => {
  assert.deepEqual(inline('**bold *and italic*** then _em_, ~~gone~~ and `a **b**`'), [
    { tag: 'strong', children: ['bold ', { tag: 'em', children: ['and italic'] }] },
    ' then ',
    { tag: 'em', children: ['em'] },
    ', ',
    { tag: 'del', children: ['gone'] },
    ' and ',
    { tag: 'code', children: ['a **b**'] },
  ])
})

test('underscores inside a word and lone marks stay as written', () => {
  assert.deepEqual(inline('snake_case_name, 2 * 3 * 4 and a stray ** mark'), ['snake_case_name, 2 * 3 * 4 and a stray ** mark'])
  assert.deepEqual(inline('\\*not italic\\*'), ['*not italic*'])
})

test('links show their text with the address as a title; bare and angle addresses are links too', () => {
  assert.deepEqual(inline('See [the PR](https://github.com/a/b/pull/37), <https://x.dev> or https://y.dev/path.'), [
    'See ',
    { tag: 'a', children: ['the PR'], title: 'https://github.com/a/b/pull/37' },
    ', ',
    { tag: 'a', children: ['https://x.dev'], title: 'https://x.dev' },
    ' or ',
    { tag: 'a', children: ['https://y.dev/path'], title: 'https://y.dev/path' },
    '.',
  ])
  assert.deepEqual(inline('[app/main.cjs](app/main.cjs:42)'), [{ tag: 'a', children: ['app/main.cjs'], title: 'app/main.cjs:42' }])
})

test('a fenced code block keeps its text whole, Markdown and markup included', () => {
  assert.deepEqual(parseMarkdown('```powershell\nGet-Item **x**\n<script>alert(1)</script>\n```\nafter'), [
    { tag: 'pre', children: [{ tag: 'code', children: ['Get-Item **x**\n<script>alert(1)</script>'] }] },
    { tag: 'p', children: ['after'] },
  ])
  assert.deepEqual(parseMarkdown('~~~\nopen to the end'), [{ tag: 'pre', children: [{ tag: 'code', children: ['open to the end'] }] }])
})

test('lists, bulleted and numbered, nest by indent and carry their content', () => {
  assert.deepEqual(parseMarkdown('- **Mod:** reports\n  - nested `x`\n- second\n\n3. three\n4. four'), [
    {
      tag: 'ul',
      children: [
        {
          tag: 'li',
          children: [
            { tag: 'p', children: [{ tag: 'strong', children: ['Mod:'] }, ' reports'] },
            { tag: 'ul', children: [{ tag: 'li', children: [{ tag: 'p', children: ['nested ', { tag: 'code', children: ['x'] }] }] }] },
          ],
        },
        { tag: 'li', children: [{ tag: 'p', children: ['second'] }] },
      ],
    },
    {
      tag: 'ol',
      start: 3,
      children: [
        { tag: 'li', children: [{ tag: 'p', children: ['three'] }] },
        { tag: 'li', children: [{ tag: 'p', children: ['four'] }] },
      ],
    },
  ])
})

test('a list item goes on over a blank line when the next line is indented', () => {
  const [list] = parseMarkdown('1. first\n\n   more of it\n2. second')
  assert.equal(list.tag, 'ol')
  assert.equal(list.children.length, 2)
  assert.deepEqual(list.children[0].children, [
    { tag: 'p', children: ['first'] },
    { tag: 'p', children: ['more of it'] },
  ])
})

test('quotes hold blocks of their own', () => {
  assert.deepEqual(parseMarkdown('> **Note**\n> - one'), [
    {
      tag: 'blockquote',
      children: [
        { tag: 'p', children: [{ tag: 'strong', children: ['Note'] }] },
        { tag: 'ul', children: [{ tag: 'li', children: [{ tag: 'p', children: ['one'] }] }] },
      ],
    },
  ])
})

test('tables have a head, a body and the alignment of their columns', () => {
  assert.deepEqual(parseMarkdown('| Check | Result |\n| :--- | ---: |\n| mod | **101** pass |\n| a \\| b | |\nafter'), [
    {
      tag: 'table',
      children: [
        {
          tag: 'thead',
          children: [{ tag: 'tr', children: [{ tag: 'th', children: ['Check'], align: 'left' }, { tag: 'th', children: ['Result'], align: 'right' }] }],
        },
        {
          tag: 'tbody',
          children: [
            { tag: 'tr', children: [{ tag: 'td', children: ['mod'], align: 'left' }, { tag: 'td', children: [{ tag: 'strong', children: ['101'] }, ' pass'], align: 'right' }] },
            { tag: 'tr', children: [{ tag: 'td', children: ['a | b'], align: 'left' }, { tag: 'td', children: [], align: 'right' }] },
          ],
        },
      ],
    },
    { tag: 'p', children: ['after'] },
  ])
})

test('a line with a pipe but no rule under it is a paragraph', () => {
  assert.deepEqual(parseMarkdown('a | b'), [{ tag: 'p', children: ['a | b'] }])
})

// Just enough of a document to build elements and read them back.
function fakeDocument() {
  const element = tag => {
    const node = { tag, children: [], style: {}, append: child => node.children.push(child) }
    return node
  }
  return { createElement: element, createTextNode: text => ({ text }) }
}

test('elements are built only from known tags, with text as text nodes: markup in an answer stays text', () => {
  const [p] = markdownElements(fakeDocument(), '<img src=x onerror=alert(1)> **ok**')
  assert.equal(p.tag, 'p')
  assert.deepEqual(p.children, [{ text: '<img src=x onerror=alert(1)> ' }, { tag: 'strong', children: [{ text: 'ok' }], style: {}, append: p.children[1].append }])
})

test('a link is built with its address as a title and no href; a cell carries its alignment', () => {
  const [p] = markdownElements(fakeDocument(), '[x](javascript:alert(1))')
  const a = p.children[0]
  assert.equal(a.tag, 'a')
  assert.equal(a.title, 'javascript:alert(1')
  assert.equal(a.href, undefined)
  const [table] = markdownElements(fakeDocument(), '| a |\n| :-: |')
  assert.equal(table.children[0].children[0].children[0].style.textAlign, 'center')
})

test('an answer longer than MARKDOWN_MAX is shown as its text, unread', () => {
  const long = `**${'x'.repeat(MARKDOWN_MAX)}**`
  assert.deepEqual(markdownElements(fakeDocument(), long), [{ text: long }])
})
