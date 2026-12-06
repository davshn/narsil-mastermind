// Answering the question a session's wrap_up left you: its reply buttons, said aloud or touched.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { replyFor } from '../renderer/nextstep.js'

const replies = ['Sí, hazlo', 'Cambiar algo']

test('a dictation that says a reply, in any case, accent or punctuation, sends that reply', () => {
  assert.equal(replyFor('sí, hazlo', replies), 'Sí, hazlo')
  assert.equal(replyFor('Si hazlo.', replies), 'Sí, hazlo')
  assert.equal(replyFor('  CAMBIAR ALGO ', replies), 'Cambiar algo')
})

test('the first or the second reply by its place', () => {
  for (const said of ['la primera', 'Primera.', 'opción uno', 'la uno', '1', 'la opción 1']) assert.equal(replyFor(said, replies), 'Sí, hazlo', said)
  for (const said of ['la segunda', 'opción dos', 'la 2', 'Dos']) assert.equal(replyFor(said, replies), 'Cambiar algo', said)
  assert.equal(replyFor('la segunda', ['Sí']), undefined)
})

test('anything else goes as you said it', () => {
  assert.equal(replyFor('sí, pero primero corre los tests', replies), undefined)
  assert.equal(replyFor('hazlo', replies), undefined)
  assert.equal(replyFor('sí, hazlo', []), undefined)
})
