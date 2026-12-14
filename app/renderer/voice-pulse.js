// How loud Narsil's voice is right now, from 0 to 1, and how loud each band of its pitch is, for the pulse and the
// radial equalizer at the map's core while she speaks.

// The voice's RMS times this reaches the top for Fish Audio's voice at its loudest; it rises most of the way in a
// frame and falls slowly.
const GAIN = 18
const RISE = 0.6
const FALL = 0.12
const FLOOR = 0.002
/** The equalizer's bands, spaced evenly in pitch over the range a voice fills. */
export const BANDS = 24
const LOW_HZ = 80
const HIGH_HZ = 5000
// A bin quieter than this share of the analyser's range counts as silence; above it the band climbs to 1.
const BAND_FLOOR = 0.5

const smooth = (previous, loud) => {
  const next = previous + (loud - previous) * (loud > previous ? RISE : FALL)
  return next < FLOOR ? 0 : next
}

/** The next level from one frame of samples (-1 to 1) and the last level. */
export function voiceLevel(samples, previous = 0) {
  let sum = 0
  for (const value of samples) sum += value * value
  const loud = samples.length === 0 ? 0 : Math.min(1, Math.sqrt(sum / samples.length) * GAIN)
  return smooth(previous, loud)
}

/** The bands' next levels from one frame of byte frequencies (0 to 255 per bin), the sample rate and the last levels. */
export function voiceBands(frequencies, sampleRate, previous = []) {
  const binHz = sampleRate / 2 / Math.max(1, frequencies.length)
  const edge = k => LOW_HZ * (HIGH_HZ / LOW_HZ) ** (k / BANDS)
  return Array.from({ length: BANDS }, (_, k) => {
    const first = Math.floor(edge(k) / binHz)
    const last = Math.max(first, Math.ceil(edge(k + 1) / binHz) - 1)
    let peak = 0
    for (let bin = first; bin <= last && bin < frequencies.length; bin++) peak = Math.max(peak, frequencies[bin])
    const loud = Math.min(1, Math.max(0, (peak / 255 - BAND_FLOOR) / (1 - BAND_FLOOR)))
    return smooth(previous[k] ?? 0, loud)
  })
}

/**
 * Reads the voice once a frame while it runs and hands each level and the bands to set; stop() sets zeros. read gives
 * the frame's { samples, frequencies, sampleRate }; frame and cancel are requestAnimationFrame and cancelAnimationFrame.
 */
export function createVoicePulse({ read, frame, cancel, set }) {
  const silent = () => Array(BANDS).fill(0)
  let level = 0
  let bands = silent()
  let pending
  const tick = () => {
    const { samples = [], frequencies = [], sampleRate = 48_000 } = read() ?? {}
    level = voiceLevel(samples, level)
    bands = voiceBands(frequencies, sampleRate, bands)
    set(level, bands)
    pending = frame(tick)
  }
  return {
    start() {
      if (pending === undefined) pending = frame(tick)
    },
    stop() {
      if (pending === undefined) return
      cancel(pending)
      pending = undefined
      level = 0
      bands = silent()
      set(0, silent())
    },
  }
}
