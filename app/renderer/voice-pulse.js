// How loud Narsil's voice is right now, from 0 to 1, for the pulse at the map's core while she speaks.

// The voice's RMS times this reaches the top for Fish Audio's voice at its loudest; it rises most of the way in a frame and falls slowly.
const GAIN = 18
const RISE = 0.6
const FALL = 0.12
const FLOOR = 0.002

/** The next level from one frame of samples (-1 to 1) and the last level. */
export function voiceLevel(samples, previous = 0) {
  let sum = 0
  for (const value of samples) sum += value * value
  const loud = samples.length === 0 ? 0 : Math.min(1, Math.sqrt(sum / samples.length) * GAIN)
  const next = previous + (loud - previous) * (loud > previous ? RISE : FALL)
  return next < FLOOR ? 0 : next
}

/**
 * Reads the voice once a frame while it runs and hands each level to set; stop() sets zero. read gives the frame's
 * samples; frame and cancel are requestAnimationFrame and cancelAnimationFrame.
 */
export function createVoicePulse({ read, frame, cancel, set }) {
  let level = 0
  let pending
  const tick = () => {
    level = voiceLevel(read(), level)
    set(level)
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
      set(0)
    },
  }
}
