// The top bar's telemetry: the sessions counted by state, the hub's answer time, and how many worked over ten minutes.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { stateCounts, countsParts, pingText, createTrend, sparkPaths, TREND_SPAN_MS, TREND_BUCKETS } from '../renderer/telemetry.js'

const session = (sessionId, status, extra = {}) => ({ sessionId, status, ...extra })

test('the sessions are counted as working, waiting and in error, as Conversaciones reads their states', () => {
  const counts = stateCounts([
    session('a', 'working'),
    session('b', 'working'),
    session('c', 'waiting'),
    session('d', 'idle', { report: 'needs-decision' }),
    session('e', 'error'),
    session('f', 'done'),
    session('g', 'idle'),
  ])
  assert.deepEqual(counts, { working: 2, waiting: 2, error: 1 })
})

test('no sessions count as zero of each', () => {
  assert.deepEqual(stateCounts([]), { working: 0, waiting: 0, error: 0 })
})

test('each count is worded in Spanish, error in the singular only for one', () => {
  assert.deepEqual(countsParts({ working: 2, waiting: 1, error: 0 }), [
    { state: 'working', count: 2, text: '2 trabajando' },
    { state: 'waiting', count: 1, text: '1 esperando' },
    { state: 'error', count: 0, text: '0 errores' },
  ])
  assert.equal(countsParts({ working: 0, waiting: 0, error: 1 })[2].text, '1 error')
})

test('the answer time reads in milliseconds, under one as <1 ms, from a second in seconds', () => {
  assert.equal(pingText(18.4), '18 ms')
  assert.equal(pingText(0.3), '<1 ms')
  assert.equal(pingText(999.4), '999 ms')
  assert.equal(pingText(1240), '1,2 s')
})

test('the trend keeps the most sessions working in each slice of the last ten minutes, oldest first', () => {
  const trend = createTrend()
  const slice = TREND_SPAN_MS / TREND_BUCKETS
  const now = 1_000_000
  trend.add(now - slice * 2.5, 1)
  trend.add(now - slice * 2.2, 3)
  trend.add(now - 10, 2)
  const points = trend.points(now)
  assert.equal(points.length, TREND_BUCKETS)
  assert.equal(points.at(-1), 2)
  assert.equal(points.at(-3), 3)
  assert.equal(points.at(-2), 0)
  assert.equal(points[0], null)
})

test('a sample older than ten minutes leaves the trend, and with none the trend is empty', () => {
  const trend = createTrend()
  const now = 5_000_000
  trend.add(now - TREND_SPAN_MS - 1, 4)
  assert.ok(trend.points(now).every(point => point === null))
})

test('the spark line spans the width, its highest point at the top and zero at the bottom, its area closed under it', () => {
  assert.deepEqual(sparkPaths([0, 2, 1], { width: 100, height: 20 }), { line: 'M0 19L50 1L100 10', area: 'M0 19L50 1L100 10L100 20L0 20Z' })
})

test('the spark line starts at the first sample, and a flat trend of zeros lies along the bottom', () => {
  assert.deepEqual(sparkPaths([null, 0, 0], { width: 10, height: 10 }), { line: 'M5 9L10 9', area: 'M5 9L10 9L10 10L5 10Z' })
})

test('with no sample there is nothing to draw', () => {
  assert.deepEqual(sparkPaths([null, null], { width: 10, height: 10 }), { line: '', area: '' })
})
