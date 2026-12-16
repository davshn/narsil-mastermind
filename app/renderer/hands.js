// What the camera reads from MediaPipe's gesture recognizer, kept free of the page so the tests run it: the
// gesture that holds, when it acts and what it does, the pinch pose and the zoom it sets, the pinch, the frame rate and the CPU line of the camera's panel.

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
 * When a held gesture acts: `see(held)` takes what createSteady gives each frame and returns the gesture on the
 * frame it starts holding, null on every other. A palm kept up acts once; it acts again only after the hand let it
 * go (no gesture, or another one, in between).
 */
export function createTrigger() {
  let last = 'None'
  return {
    see(held) {
      const acts = held !== 'None' && held !== last ? held : null
      last = held
      return acts
    },
    reset() {
      last = 'None'
    },
  }
}

const DICTATING = new Set(['connecting', 'listening'])

/**
 * What a gesture that acts does, given the dictation's phase and whether the hand pinches: 'stop' the reading aloud
 * (an open palm), 'dictate' (the index pointing up opens a dictation, as "Narsil" does; never while one goes on,
 * where it would end and send it), 'unzoom' (a closed fist sets the magnifier back), or null. While the hand pinches,
 * the index and the fist are the pinch misread, and do nothing. No gesture answers a permission or a question.
 */
export function gestureAction(gesture, { dictation, isPinching = false } = {}) {
  if (gesture === 'Open_Palm') return 'stop'
  if (isPinching) return null
  if (gesture === 'Pointing_Up') return DICTATING.has(dictation) ? null : 'dictate'
  if (gesture === 'Closed_Fist') return 'unzoom'
  return null
}

const WRIST = 0
const THUMB_TIP = 4
const INDEX_TIP = 8
const MIDDLE_BASE = 9
// Each finger's middle joint and tip: index, middle, ring and little finger.
const FINGERS = { index: [6, 8], middle: [10, 12], ring: [14, 16], little: [18, 20] }
// How far the thumb's tip keeps from the middle finger's base, over the hand's size, when it is out of the fist.
const THUMB_OUT = 0.45

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * Whether the hand holds a pinch: thumb and index out (open or meeting), the other three fingers folded. A finger is
 * folded when its tip is nearer the wrist than its middle joint; the thumb is out when its tip keeps from the palm,
 * not tucked over the fingers as when the index points up or the hand is a fist.
 */
export function isPinchPose(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length < 21) return false
  const wrist = landmarks[WRIST]
  const size = gap(wrist, landmarks[MIDDLE_BASE])
  if (!(size > 0)) return false
  const isFolded = ([joint, tip]) => gap(wrist, landmarks[tip]) < gap(wrist, landmarks[joint])
  if (isFolded(FINGERS.index) || !isFolded(FINGERS.middle) || !isFolded(FINGERS.ring) || !isFolded(FINGERS.little)) return false
  return gap(landmarks[THUMB_TIP], landmarks[MIDDLE_BASE]) / size > THUMB_OUT
}

// How far from its step the pinch must go before the zoom moves: a flutter of the fingers moves nothing.
const STEP_SLACK = 0.75

/**
 * The magnifier's zoom from the pinch, in steps above none (each one of the magnifier's increments). `see(isPose,
 * pinch)` takes each frame: once the pose holds `frames` frames, the zoom goes on from where it was, one step per
 * `perStep` the fingers open or close from where they started, between 0 and `maxSteps`; it gives the zoom while
 * the pose holds, null otherwise. The zoom stays when the hand goes; `reset()` sets it back to none.
 */
export function createPinchZoom({ frames = 3, perStep = 0.07, maxSteps = 20 } = {}) {
  let current = 0
  let run = 0
  let start

  return {
    see(isPose, pinch) {
      if (!isPose || pinch === null || pinch === undefined) {
        run = 0
        start = undefined
        return null
      }
      run++
      if (run < frames) return null
      if (start === undefined) start = { pinch, level: current }
      const wanted = Math.min(maxSteps, Math.max(0, start.level + (pinch - start.pinch) / perStep))
      if (Math.abs(wanted - current) >= STEP_SLACK) current = Math.round(wanted)
      return current
    },
    level: () => current,
    reset() {
      current = 0
      run = 0
      start = undefined
    },
  }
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
