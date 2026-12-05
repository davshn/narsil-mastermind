// The plan's limits shown at the top of the window: the 5-hour one and the weekly one.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { planLimits } from '../renderer/limits.js'

const formatTime = (iso, kind) => `${kind}@${iso.slice(11, 16)}`
const s = (limits, at = 0) => ({ sessionId: `local_${at}`, status: 'idle', cwd: '', title: '', at, ...(limits ? { limits } : {}) })
const five = (percentUsed, resetsAt = '2026-12-05T07:10:00.000Z') => ({ kind: 'five_hour', percentUsed, resetsAt })
const week = (percentUsed, resetsAt = '2026-12-08T04:00:00.000Z') => ({ kind: 'seven_day', percentUsed, resetsAt })

test('the 5-hour limit, then the weekly one, each with its use and when it resets', () => {
  assert.deepEqual(planLimits([s([week(56), five(19)])], { formatTime }), [
    { kind: 'five_hour', text: '5 h: 19 % · se reinicia five_hour@07:10', percent: 19, isHigh: false },
    { kind: 'seven_day', text: 'Semanal: 56 % · se reinicia seven_day@04:00', percent: 56, isHigh: false },
  ])
})

test('sessions read the limits a little apart: the highest of the current period stands', () => {
  const shown = planLimits([s([five(18), week(56)], 2), s([five(19), week(55)], 1)], { formatTime })
  assert.deepEqual(shown.map(limit => limit.percent), [19, 56])
  // A reading from before the reset (an older resetsAt) is of a period that ended, however high.
  const reset = planLimits([s([five(97, '2026-12-05T02:10:00.000Z')], 1), s([five(3, '2026-12-05T07:10:00.000Z')], 2)], { formatTime })
  assert.deepEqual(reset.map(limit => [limit.percent, limit.text]), [[3, '5 h: 3 % · se reinicia five_hour@07:10']])
})

test('at the spending brake (80 %) a limit is marked high', () => {
  assert.deepEqual(planLimits([s([five(80), week(79)])], { formatTime }).map(limit => limit.isHigh), [true, false])
})

test('no session with limits shows none; a limit without a reset time, or of another kind, still shows', () => {
  assert.deepEqual(planLimits([], { formatTime }), [])
  assert.deepEqual(planLimits([s(undefined)], { formatTime }), [])
  assert.deepEqual(planLimits([s([{ kind: 'five_hour', percentUsed: 4 }, { kind: 'opus_week', percentUsed: 10 }])], { formatTime }).map(limit => limit.text), [
    '5 h: 4 %',
    'opus_week: 10 %',
  ])
})
