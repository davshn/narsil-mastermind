// The chat's copy buttons: text the page hands to the system clipboard.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import copy from '../copy.cjs'

const { COPY_MAX, copyText } = copy

function fakeClipboard() {
  const written = []
  return { written, writeText: text => written.push(text) }
}

test('a message or a code block goes to the clipboard as written', () => {
  const clipboard = fakeClipboard()
  assert.equal(copyText(clipboard, '## Done\n\n- `npm test` passes\n'), true)
  assert.equal(copyText(clipboard, '  const x = 1\n'), true)
  assert.deepEqual(clipboard.written, ['## Done\n\n- `npm test` passes\n', '  const x = 1\n'])
})

test('nothing, blank text, what is not text or more than the limit leaves the clipboard alone', () => {
  const clipboard = fakeClipboard()
  for (const text of [undefined, null, '', '   \n', 42, { text: 'hi' }, 'x'.repeat(COPY_MAX + 1)]) {
    assert.equal(copyText(clipboard, text), false)
  }
  assert.deepEqual(clipboard.written, [])
  assert.equal(copyText(clipboard, 'x'.repeat(COPY_MAX)), true)
})

test('a clipboard that fails answers false', () => {
  assert.equal(copyText({ writeText: () => { throw new Error('busy') } }, 'hola'), false)
})
