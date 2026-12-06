// Whether you are at the computer: away after 15 minutes without use, a lock or a suspend; back on your next use.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import presenceModule from '../presence.cjs'

const { followPresence } = presenceModule

function fakeMonitor() {
  const monitor = new EventEmitter()
  monitor.idle = 0
  monitor.getSystemIdleTime = () => monitor.idle
  return monitor
}

function follow(monitor, now = () => 1_000_000) {
  const said = []
  const timers = []
  const stop = followPresence(monitor, {
    now,
    every: (ms, fn) => timers.push({ ms, fn }) && timers.length,
    clear: id => (timers[id - 1].cleared = true),
    onAway: leftAt => said.push(['away', leftAt]),
    onBack: () => said.push(['back']),
  })
  return { said, check: () => timers[0].fn(), timers, stop }
}

test('15 minutes without use is away since the last use; any use after is back, each said once', () => {
  const monitor = fakeMonitor()
  const { said, check, timers } = follow(monitor)
  assert.equal(timers[0].ms, 30_000)
  monitor.idle = 899
  check()
  assert.deepEqual(said, [])
  monitor.idle = 900
  check()
  monitor.idle = 960
  check()
  assert.deepEqual(said, [['away', 1_000_000 - 900_000]])
  monitor.idle = 3
  check()
  check()
  assert.deepEqual(said, [['away', 100_000], ['back']])
})

test('a lock or a suspend is away at once; unlocking or resuming is back', () => {
  const monitor = fakeMonitor()
  const { said, check } = follow(monitor)
  monitor.emit('lock-screen')
  // Just locked, the computer is still barely idle: that is no coming back.
  check()
  monitor.emit('suspend')
  assert.deepEqual(said, [['away', 1_000_000]])
  monitor.emit('resume')
  monitor.emit('unlock-screen')
  assert.deepEqual(said, [['away', 1_000_000], ['back']])
})

test('resuming into a locked screen waits for the unlock', () => {
  const monitor = fakeMonitor()
  const { said } = follow(monitor)
  monitor.emit('lock-screen')
  monitor.emit('suspend')
  monitor.emit('resume')
  assert.deepEqual(said, [['away', 1_000_000]])
  monitor.emit('unlock-screen')
  assert.deepEqual(said, [['away', 1_000_000], ['back']])
})

test('stop clears the timer and stops listening', () => {
  const monitor = fakeMonitor()
  const { said, timers, stop } = follow(monitor)
  stop()
  assert.equal(timers[0].cleared, true)
  monitor.emit('lock-screen')
  assert.deepEqual(said, [])
})
