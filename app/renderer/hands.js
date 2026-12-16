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
 * go (no gesture, or another one, in between). A gesture in `holdMs` acts only once it held that long, still once.
 */
export function createTrigger({ holdMs = {} } = {}) {
  let last = 'None'
  let since = 0
  let hasActed = false
  return {
    see(held, now = 0) {
      if (held !== last) {
        last = held
        since = now
        hasActed = false
      }
      if (held === 'None' || hasActed || now - since < (holdMs[held] ?? 0)) return null
      hasActed = true
      return held
    },
    reset() {
      last = 'None'
      hasActed = false
    },
  }
}

const DICTATING = new Set(['connecting', 'listening'])

// The gestures of one hand that act only once held this long: a fist alone, held a second, sets the zoom back; a
// shorter one is the first of two fists coming up to zoom.
export const HOLD_MS = { Closed_Fist: 1000 }

/**
 * What a gesture of one hand that acts does, given the dictation's phase: 'stop' the reading aloud (an open palm),
 * 'dictate' (the index pointing up opens a dictation, as "Narsil" does; never while one goes on, where it would end
 * and send it), 'unzoom' (a closed fist sets the Magnifier back), or null. No gesture answers a permission or a
 * question.
 */
export function gestureAction(gesture, { dictation } = {}) {
  if (gesture === 'Open_Palm') return 'stop'
  if (gesture === 'Pointing_Up') return DICTATING.has(dictation) ? null : 'dictate'
  if (gesture === 'Closed_Fist') return 'unzoom'
  return null
}

// How sure the recognizer must be of each fist to count both.
const FIST_SCORE = 0.6

/** Whether two hands are both closed fists, each at least FIST_SCORE sure: MediaPipe's gestures, one list per hand. */
export function isBothFists(gestures) {
  if (!Array.isArray(gestures) || gestures.length < 2) return false
  return gestures.slice(0, 2).every(([top] = []) => top?.categoryName === 'Closed_Fist' && top.score >= FIST_SCORE)
}

/**
 * Two fists stretching the zoom: `see(isFists, gap)` takes each frame; once the fists hold `frames` frames, it gives
 * 'in' each time the gap between the hands (handGap) grew `perStep` from where it last stepped, 'out' each time it
 * shrank as much, null otherwise. The fists gone, it starts over from wherever they come back.
 */
export function createStretch({ frames = 3, perStep = 0.35 } = {}) {
  let run = 0
  let mark
  return {
    see(isFists, gap) {
      if (!isFists || gap === null || gap === undefined) {
        run = 0
        mark = undefined
        return null
      }
      run++
      if (run < frames) return null
      if (mark === undefined) {
        mark = gap
        return null
      }
      if (gap - mark >= perStep) {
        mark = gap
        return 'in'
      }
      if (mark - gap >= perStep) {
        mark = gap
        return 'out'
      }
      return null
    },
  }
}

const WRIST = 0
const THUMB_TIP = 4
const INDEX_TIP = 8
const MIDDLE_BASE = 9
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * How far apart two hands are: the distance between their palms (each middle finger's base) over their mean size
 * (wrist to that base), so near and far read the same; null without two whole hands of some size.
 */
export function handGap(hands) {
  if (!Array.isArray(hands) || hands.length < 2) return null
  const [a, b] = hands
  if (!Array.isArray(a) || !Array.isArray(b) || a.length < 21 || b.length < 21) return null
  const size = (gap(a[WRIST], a[MIDDLE_BASE]) + gap(b[WRIST], b[MIDDLE_BASE])) / 2
  if (!(size > 0) || !(gap(a[WRIST], a[MIDDLE_BASE]) > 0) || !(gap(b[WRIST], b[MIDDLE_BASE]) > 0)) return null
  return Math.round((gap(a[MIDDLE_BASE], b[MIDDLE_BASE]) / size) * 1000) / 1000
}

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
