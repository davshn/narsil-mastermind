// The chat's links opened in the browser: only web addresses.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import links from '../links.cjs'

const { webAddress } = links

test('a web address is opened as written', () => {
  assert.equal(webAddress('https://github.com/davshn/narsil-mastermind/pull/53'), 'https://github.com/davshn/narsil-mastermind/pull/53')
  assert.equal(webAddress('http://localhost:5173/a?b=c#d'), 'http://localhost:5173/a?b=c#d')
  assert.equal(webAddress(' HTTPS://Example.com '), 'https://example.com/')
})

test('anything but a plain web address opens nothing', () => {
  for (const said of [
    'javascript:alert(1)',
    'file:///C:/Windows/System32/calc.exe',
    'mailto:a@b.c',
    'ms-settings:privacy',
    'data:text/html,<b>x</b>',
    'https://user:pass@example.com/',
    'https://',
    'example.com',
    '/relative/path',
    '',
    `https://example.com/${'a'.repeat(2048)}`,
    undefined,
    42,
  ]) {
    assert.equal(webAddress(said), undefined, String(said))
  }
})
