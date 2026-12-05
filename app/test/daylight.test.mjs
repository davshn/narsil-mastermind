// The window's colors follow the hour, like every Narsil: light from 6:00 to 18:00 by this computer's clock, dark
// the rest of the day (narsil-skin's isDay), checked again every minute.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import daylightModule from '../daylight.cjs'

const { isDay, schemeAt, followDaylight } = daylightModule

const at = hour => new Date(2026, 11, 5, hour, 30)

test('light from 6:00 until 18:00, dark the rest of the day', () => {
  assert.deepEqual(
    [0, 5, 6, 12, 17, 18, 23].map(isDay),
    [false, false, true, true, true, false, false],
  )
  assert.equal(schemeAt(at(5)), 'dark')
  assert.equal(schemeAt(at(6)), 'light')
  assert.equal(schemeAt(at(17)), 'light')
  assert.equal(schemeAt(at(18)), 'dark')
})

function fakeClock(hour) {
  const timers = []
  return {
    set hour(h) {
      hour = h
    },
    now: () => at(hour),
    every: (ms, fn) => {
      const timer = { ms, fn, isCleared: false }
      timers.push(timer)
      return timer
    },
    clear: timer => {
      timer.isCleared = true
    },
    tick: () => timers.filter(t => !t.isCleared).forEach(t => t.fn()),
    timers,
  }
}

test('sets the scheme at once and again when the hour crosses 6:00 or 18:00', () => {
  const theme = { themeSource: 'system' }
  const clock = fakeClock(17)
  const seen = []
  followDaylight(theme, { ...clock, onChange: scheme => seen.push(scheme) })
  assert.equal(theme.themeSource, 'light')
  assert.equal(clock.timers[0].ms, 60_000)

  clock.tick()
  assert.equal(theme.themeSource, 'light')
  clock.hour = 18
  clock.tick()
  assert.equal(theme.themeSource, 'dark')
  clock.hour = 6
  clock.tick()
  assert.equal(theme.themeSource, 'light')
  assert.deepEqual(seen, ['light', 'dark', 'light'])
})

test('a fixed scheme (MASTERMIND_THEME) wins over the hour and starts no timer', () => {
  const theme = { themeSource: 'system' }
  const clock = fakeClock(12)
  followDaylight(theme, { ...clock, fixed: 'dark' })
  assert.equal(theme.themeSource, 'dark')
  assert.equal(clock.timers.length, 0)
})

test('an unknown fixed scheme is ignored and the hour decides', () => {
  const theme = { themeSource: 'system' }
  followDaylight(theme, { ...fakeClock(12), fixed: 'purple' })
  assert.equal(theme.themeSource, 'light')
})

test('stopping clears the minute timer', () => {
  const clock = fakeClock(12)
  const stop = followDaylight({ themeSource: 'system' }, clock)
  stop()
  assert.equal(clock.timers[0].isCleared, true)
})
