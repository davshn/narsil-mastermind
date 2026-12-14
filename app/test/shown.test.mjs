// When the page may start its start-up: once the window it is in is shown.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import shown from '../shown.cjs'

const { whenShown } = shown

const fakeWindow = isVisible => Object.assign(new EventEmitter(), { isVisible: () => isVisible })

test('a window already shown answers at once', async () => {
  assert.equal(await whenShown(fakeWindow(true)), true)
})

test('a hidden window answers once it is shown, and not before', async () => {
  const window = fakeWindow(false)
  let isAnswered = false
  const answer = whenShown(window).then(value => ((isAnswered = true), value))
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(isAnswered, false)
  window.emit('show')
  assert.equal(await answer, true)
})

test('a window that will never be shown, as for a screenshot, answers at once', async () => {
  assert.equal(await whenShown(fakeWindow(false), { isNeverShown: true }), true)
})

test('a window closed before it was shown answers false', async () => {
  const window = fakeWindow(false)
  const answer = whenShown(window)
  window.emit('closed')
  assert.equal(await answer, false)
})
