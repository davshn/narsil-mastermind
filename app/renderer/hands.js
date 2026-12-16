// What the camera reads from MediaPipe's gesture recognizer, kept free of the page so the tests run it: the
// gesture that holds, when it acts and what it does, the pinch, the frame rate and the CPU line of the camera's panel.

/** The gestures MediaPipe's model knows, by the names its results give. */
export const GESTURES = ['None', 'Closed_Fist', 'Open_Palm', 'Pointing_Up', 'Thumb_Down', 'Thumb_Up', 'Victory', 'ILoveYou']

const LABELS = {
  None: 'Ninguno',
  Closed_Fist: 'Puño',
  Open_Palm: 'Palma abierta',
  Pointing_Up: 'Índice arriba',
  Thumb_Down: 'Pulgar abajo',
  Thumb_Up: 'Pulgar arriba',
  Victory: 'Victoria',
  ILoveYou: 'Te quiero',
}

export const gestureLabel = name => LABELS[name] ?? LABELS.None

/**
 * A gesture counts once it is seen `frames` frames in a row, each at least `minScore` sure: one stray frame
 * never acts. `see(name, score)` gives the gesture that holds now, 'None' while none does.
 */
export function createSteady({ frames = 3, minScore = 0.6 } = {}) {
  let last = 'None'
  let run = 0

  return {
    see(name, score) {
      const seen = GESTURES.includes(name) && name !== 'None' && score >= minScore ? name : 'None'
      run = seen === last ? run + 1 : 1
      last = seen
      return run >= frames ? seen : 'None'
    },
    reset() {
      last = 'None'
      run = 0
    },
  }
}

/**
 * When a held gesture acts: `see(held, now)` takes what createSteady gives each frame and returns the gesture on the
 * frame it starts holding, null on every other. A palm kept up acts once; it acts again only after the hand let it
 * go (no gesture, or another one, in between). A gesture in `repeats` acts again every `everyMs` while it holds.
 */
export function createTrigger({ repeats = [], everyMs = 400 } = {}) {
  const repeating = new Set(repeats)
  let last = 'None'
  let actedAt = 0
  return {
    see(held, now = 0) {
      const starts = held !== 'None' && held !== last
      const again = !starts && repeating.has(held) && now - actedAt >= everyMs
      last = held
      if (!starts && !again) return null
      actedAt = now
      return held
    },
    reset() {
      last = 'None'
    },
  }
}

const DICTATING = new Set(['connecting', 'listening'])

// The gestures that act again while they hold: each acts as one of the Magnifier's steps.
export const REPEATING = ['Thumb_Up', 'Thumb_Down']

/**
 * What a gesture that acts does, given the dictation's phase: 'stop' the reading aloud (an open palm), 'dictate' (the
 * index pointing up opens a dictation, as "Narsil" does; never while one goes on, where it would end and send it),
 * 'zoom-in' and 'zoom-out' (a thumb up or down: one of the Magnifier's steps), 'unzoom' (a closed fist sets the
 * Magnifier back), or null. No gesture answers a permission or a question.
 */
export function gestureAction(gesture, { dictation } = {}) {
  if (gesture === 'Open_Palm') return 'stop'
  if (gesture === 'Pointing_Up') return DICTATING.has(dictation) ? null : 'dictate'
  if (gesture === 'Thumb_Up') return 'zoom-in'
  if (gesture === 'Thumb_Down') return 'zoom-out'
  if (gesture === 'Closed_Fist') return 'unzoom'
  return null
}

const WRIST = 0
const THUMB_TIP = 4
const INDEX_TIP = 8
const MIDDLE_BASE = 9
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * How open the pinch is: the gap from the thumb's tip to the index's over the hand's size (wrist to the middle
 * finger's base), so it reads the same near the camera and far from it. Null without a whole hand.
 */
export function pinchOf(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length < 21) return null
  const size = gap(landmarks[WRIST], landmarks[MIDDLE_BASE])
  if (!(size > 0)) return null
  return Math.round((gap(landmarks[THUMB_TIP], landmarks[INDEX_TIP]) / size) * 1000) / 1000
}

/** How long to wait for the next frame, so frames start every `periodMs` whatever one takes: none when it took longer. */
export const nextFrameIn = (periodMs, startedAt, now) => Math.max(0, periodMs - (now - startedAt))

/** Frames per second: `tick(at)` marks one, `perSecond(at)` counts those of the last second. */
export function createMeter({ windowMs = 1000 } = {}) {
  let ticks = []
  return {
    tick(at) {
      ticks.push(at)
    },
    perSecond(at) {
      ticks = ticks.filter(t => t > at - windowMs)
      return ticks.length
    },
  }
}

export const cpuText = percent => (Number.isFinite(percent) ? `CPU ${Math.round(percent)} %` : 'CPU —')
