// Whether you are in front of the camera: away once nobody showed for a while, back once someone shows again; and the
// window away while the camera or the computer's own idleness says so.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { createAwayJoin, createCameraPresence } from '../renderer/presence.js'

const OPTIONS = { awayMs: 30_000, backChecks: 2 }

// One check a second from `from`: what the presence gave on each.
const checks = (presence, seen, from = 0) => seen.map((isSomeone, at) => presence.see(isSomeone, from + at * 1000))

test('nobody seen for 30 seconds is away, from when someone was last seen', () => {
  const presence = createCameraPresence(OPTIONS)
  assert.equal(presence.see(true, 0), null)
  assert.equal(presence.see(true, 5000), null)
  assert.equal(presence.see(false, 6000), null)
  assert.equal(presence.see(false, 34_000), null)
  assert.deepEqual(presence.see(false, 35_000), { type: 'away', leftAt: 5000 })
  assert.equal(presence.see(false, 36_000), null)
  assert.equal(presence.isAway(), true)
})

test('someone seen a moment within the 30 seconds keeps you here', () => {
  const presence = createCameraPresence(OPTIONS)
  const seen = Array.from({ length: 50 }, (_, second) => second === 25)
  assert.ok(checks(presence, seen).every(event => event === null))
  assert.equal(presence.isAway(), false)
})

test('away, someone seen two checks in a row is back; a single one is not', () => {
  const presence = createCameraPresence(OPTIONS)
  presence.see(false, 0)
  assert.equal(presence.see(false, 30_000)?.type, 'away')
  assert.deepEqual(checks(presence, [true, false, true], 31_000), [null, null, null])
  assert.deepEqual(presence.see(true, 34_000), { type: 'back' })
  assert.equal(presence.isAway(), false)
})

test('the camera turned off while away says you are back; while here, it says nothing', () => {
  const away = createCameraPresence(OPTIONS)
  away.see(false, 0)
  away.see(false, 30_000)
  assert.deepEqual(away.stop(), { type: 'back' })
  assert.equal(away.isAway(), false)
  const here = createCameraPresence(OPTIONS)
  here.see(true, 0)
  assert.equal(here.stop(), null)
})

test('after the camera turned off, the 30 seconds count again from its next check', () => {
  const presence = createCameraPresence(OPTIONS)
  presence.see(true, 0)
  presence.stop()
  assert.equal(presence.see(false, 100_000), null)
  assert.equal(presence.see(false, 129_000), null)
  assert.deepEqual(presence.see(false, 130_000), { type: 'away', leftAt: 100_000 })
})

test('the window is away from the first source that says so, and back only once every one says so', () => {
  const join = createAwayJoin()
  assert.deepEqual(join.update('camera', { type: 'away', leftAt: 100 }), { type: 'away', leftAt: 100 })
  assert.equal(join.update('computer', { type: 'away', leftAt: 50 }), null)
  assert.equal(join.update('camera', { type: 'back' }), null)
  assert.deepEqual(join.update('computer', { type: 'back' }), { type: 'back' })
})

test('a back with nothing away is still a back, as the computer always said one; with another source away, none', () => {
  const join = createAwayJoin()
  assert.deepEqual(join.update('computer', { type: 'back' }), { type: 'back' })
  join.update('camera', { type: 'away', leftAt: 3 })
  assert.equal(join.update('computer', { type: 'back' }), null)
})

test('a source away twice changes nothing the second time', () => {
  const join = createAwayJoin()
  assert.deepEqual(join.update('computer', { type: 'away', leftAt: 7 }), { type: 'away', leftAt: 7 })
  assert.equal(join.update('computer', { type: 'away', leftAt: 9 }), null)
  assert.deepEqual(join.update('computer', { type: 'back' }), { type: 'back' })
})
