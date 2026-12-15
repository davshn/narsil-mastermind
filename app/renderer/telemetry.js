// The top bar's telemetry: the sessions counted by state, how long the hub took to answer, and a trend of how many
// sessions worked over the last ten minutes. No DOM: app.js draws them.
import { stateOf } from './conversations.js'

export const TREND_SPAN_MS = 10 * 60_000
export const TREND_BUCKETS = 60

const COUNTED = ['working', 'waiting', 'error']
const WORDS = {
  working: () => 'trabajando',
  waiting: () => 'esperando',
  error: count => (count === 1 ? 'error' : 'errores'),
}

/** How many sessions are working, waiting on you and in error, with the states Conversaciones shows. */
export function stateCounts(sessions) {
  const counts = Object.fromEntries(COUNTED.map(state => [state, 0]))
  for (const session of sessions) {
    const state = stateOf(session)
    if (state in counts) counts[state] += 1
  }
  return counts
}

/** «2 trabajando», «1 esperando», «0 errores», each with its state for its color. */
export function countsParts(counts) {
  return COUNTED.map(state => ({ state, count: counts[state], text: `${counts[state]} ${WORDS[state](counts[state])}` }))
}

/** «18 ms», «<1 ms», «1,2 s». */
export function pingText(ms) {
  if (ms < 1) return '<1 ms'
  if (ms < 999.5) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(1).replace('.', ',')} s`
}

/**
 * The working sessions sampled at each poll, read back as the most in each slice of the last ten minutes; the slices
 * before the first sample are null, as nothing was seen then.
 */
export function createTrend({ span = TREND_SPAN_MS, buckets = TREND_BUCKETS } = {}) {
  let samples = []
  const slice = span / buckets
  return {
    add(at, working) {
      samples.push({ at, working })
      samples = samples.filter(sample => sample.at >= at - span)
    },
    points(now) {
      const start = now - span
      const points = new Array(buckets).fill(null)
      let first = buckets
      for (const { at, working } of samples) {
        if (at < start || at > now) continue
        const index = Math.min(buckets - 1, Math.floor((at - start) / slice))
        points[index] = Math.max(points[index] ?? 0, working)
        first = Math.min(first, index)
      }
      return points.map((point, index) => (index >= first ? (point ?? 0) : null))
    },
  }
}

/**
 * The SVG paths of the trend across the width, from its first sample: the line, its highest point a pixel under the
 * top and zero a pixel over the bottom, and the area closed under it.
 */
export function sparkPaths(points, { width, height }) {
  const top = Math.max(1, ...points.filter(point => point !== null))
  const step = points.length > 1 ? width / (points.length - 1) : 0
  const xs = []
  const line = points
    .map((point, i) => {
      if (point === null) return ''
      const x = Number((i * step).toFixed(1))
      const y = Number((height - 1 - (point / top) * (height - 2)).toFixed(1))
      xs.push(x)
      return `${xs.length === 1 ? 'M' : 'L'}${x} ${y}`
    })
    .join('')
  if (!line) return { line: '', area: '' }
  return { line, area: `${line}L${xs.at(-1)} ${height}L${xs[0]} ${height}Z` }
}
