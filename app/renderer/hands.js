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
// shorter one, made in passing, does nothing.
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

// Gaps come rounded to thousandths: a stretch of exactly `perStep` must count despite the floating point.
const EPSILON = 1e-9

/**
 * Two hands stretching the zoom: `see(distance, now)` takes each frame's gap between the hands (handGap, null unless
 * both make an L). Two Ls seen `frames` frames in a row engage the zoom, whether they move or not; then it gives 'in'
 * each time the gap grew `perStep` from where it last stepped, 'out' each time it shrank as much, null otherwise. Once
 * engaged, an L lost for up to `graceMs` changes nothing; longer, the zoom lets go and engages again as the Ls come
 * back. `phase()` says 'idle', 'arming' or 'engaged'.
 */
export function createStretch({ frames = 2, perStep = 0.25, graceMs = 400 } = {}) {
  let phase = 'idle'
  let run = 0
  let anchor
  let lostAt
  return {
    see(distance, now) {
      if (distance === null || distance === undefined) {
        if (phase === 'arming') phase = 'idle'
        lostAt ??= now
        if (phase === 'engaged' && now - lostAt > graceMs) phase = 'idle'
        return null
      }
      lostAt = undefined
      if (phase !== 'engaged') {
        run = phase === 'arming' ? run + 1 : 1
        phase = run >= frames ? 'engaged' : 'arming'
        anchor = distance
        return null
      }
      if (distance - anchor >= perStep - EPSILON) {
        anchor = distance
        return 'in'
      }
      if (anchor - distance >= perStep - EPSILON) {
        anchor = distance
        return 'out'
      }
      return null
    },
    phase: () => phase,
  }
}

/**
 * A hand swiped to a side: `see(landmarks, now)` takes each frame's one hand (null without one). When the palm crossed
 * `reach` hand sizes within `windowMs`, mostly sideways (its rise at most `maxSlant` of its crossing), it gives
 * 'next' for the user's right and 'previous' for their left (the camera sees the hand mirrored), then nothing for
 * `restMs`, so the hand coming back is no swipe.
 */
export function createSwipe({ reach = 1.5, windowMs = 400, maxSlant = 0.5, restMs = 1000 } = {}) {
  let path = []
  let restUntil = -Infinity
  return {
    see(landmarks, now) {
      const size = Array.isArray(landmarks) && landmarks.length >= 21 ? gap(landmarks[WRIST], landmarks[MIDDLE_BASE]) : 0
      if (!(size > 0) || now < restUntil) {
        path = []
        return null
      }
      const palm = landmarks[MIDDLE_BASE]
      path = [...path.filter(point => point.at >= now - windowMs), { x: palm.x, y: palm.y, size, at: now }]
      const [first] = path
      const across = palm.x - first.x
      const rise = Math.abs(palm.y - first.y)
      const mean = (first.size + size) / 2
      if (Math.abs(across) / mean < reach - EPSILON || rise > maxSlant * Math.abs(across)) return null
      path = []
      restUntil = now + restMs
      return across < 0 ? 'next' : 'previous'
    },
  }
}

const WRIST = 0
const THUMB_TIP = 4
const INDEX_BASE = 5
const INDEX_TIP = 8
const MIDDLE_BASE = 9
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

// Each finger's middle joint and tip: the index, then the three that fold for an L.
const INDEX = [6, 8]
const FOLDING = [
  [10, 12],
  [14, 16],
  [18, 20],
]
// A finger is stretched when its tip reaches this much farther from the wrist than its middle joint, and folded when
// it reaches less far; the thumb is out when its tip is this many hand sizes from the index's base.
const STRETCHED = 1.15
const THUMB_OUT = 0.55

/**
 * Whether a hand makes an L: the index and the thumb stretched out, the middle, ring and little fingers folded. Each
 * finger is read by distances from the wrist, so the hand may be turned any way; false without a whole hand.
 */
export function isLShape(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length < 21) return false
  const wrist = landmarks[WRIST]
  const size = gap(wrist, landmarks[MIDDLE_BASE])
  if (!(size > 0)) return false
  const reach = ([joint, tip]) => gap(wrist, landmarks[tip]) / gap(wrist, landmarks[joint])
  return (
    reach(INDEX) > STRETCHED &&
    FOLDING.every(finger => reach(finger) < 1) &&
    gap(landmarks[THUMB_TIP], landmarks[INDEX_BASE]) / size > THUMB_OUT
  )
}

/**
 * After the zoom lets go, keeps the hand left from acting: an L left up reads as the index pointing up, which would
 * open a dictation. `arm()` as the zoom lets go; `allows(held, hands)` each frame says whether the gesture held may
 * act: not the first one the hand holds after the zoom, only another, or any once no hand shows.
 */
export function createZoomGuard() {
  let isGuarding = false
  let blocked
  return {
    arm() {
      isGuarding = true
      blocked = undefined
    },
    allows(held, hands) {
      if (!isGuarding) return true
      if (hands === 0 || (blocked !== undefined && held !== 'None' && held !== blocked)) {
        isGuarding = false
        return true
      }
      if (held !== 'None') blocked ??= held
      return false
    },
  }
}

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
