// The window follows the session that opened idea or orchestrator mode.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const { bringToFront, createFocusFollower } = require('../focus.cjs')

function follower(asks) {
  const applied = []
  let next = 0
  const it = createFocusFollower({ read: async () => asks[Math.min(next++, asks.length - 1)], apply: id => applied.push(id) })
  return { it, applied }
}

test('a fresh ask is applied once, and each new ask once more', async () => {
  const a = { sessionId: 'local_a', id: '1', ageMs: 200 }
  const b = { sessionId: 'local_b', id: '2', ageMs: 100 }
  const { it, applied } = follower([a, a, b, b])
  for (let i = 0; i < 4; i++) await it.check()
  assert.deepEqual(applied, ['local_a', 'local_b'])
})

test('an ask older than 30 s is not applied, so a window opened later stays where it opens', async () => {
  const { it, applied } = follower([{ sessionId: 'local_old', id: '1', ageMs: 45_000 }])
  await it.check()
  await it.check()
  assert.deepEqual(applied, [])
})

test('no ask, a hub that is down, or a malformed ask changes nothing', async () => {
  const { it, applied } = follower([null, undefined, { sessionId: 'local_a', ageMs: 0 }, { id: '3', ageMs: 0 }])
  for (let i = 0; i < 4; i++) await it.check()
  assert.deepEqual(applied, [])
})

test('the window comes to the front, restored if it was minimized', () => {
  const calls = []
  const window = {
    isMinimized: () => true,
    restore: () => calls.push('restore'),
    show: () => calls.push('show'),
    setAlwaysOnTop: on => calls.push(`top:${on}`),
    focus: () => calls.push('focus'),
  }
  bringToFront(window)
  assert.deepEqual(calls, ['restore', 'show', 'top:true', 'focus', 'top:false'])
})
