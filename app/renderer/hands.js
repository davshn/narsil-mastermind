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

// The gestures of one hand that act only once held this long: a fist alone, held a second, sets the zoom back, a thumb
// up turns the microphone and the voice back on, and the index pointing up opens a dictation; a shorter one, made in
// passing, does nothing.
export const HOLD_MS = { Closed_Fist: 1000, Thumb_Up: 1000, Pointing_Up: 1000 }

/**
 * What a gesture of one hand that acts does, given the dictation's phase, whether the microphone is muted and whether a
 * panel is enlarged: 'stop' the reading aloud (an open palm), 'shrink' (the same palm with a panel enlarged only sets
 * it back, the reading going on), 'dictate' (the index pointing up opens a dictation, as "Narsil" does; never while one
 * goes on, where it would end and send it), 'unmute' (the same with the microphone muted: it turns it back on, as its
 * button does, and opens the dictation), 'unzoom' (a closed fist sets the Magnifier back), 'mute' (a thumb down mutes
 * the microphone and the voice, as their buttons do), 'unmute-all' (a thumb up turns both back on), or null. No gesture
 * answers a permission or a question.
 */
export function gestureAction(gesture, { dictation, isMicMuted = false, isEnlarged = false, isInCall = false } = {}) {
  if (gesture === 'Open_Palm') return isEnlarged ? 'shrink' : 'stop'
  if (gesture === 'Pointing_Up') {
    // During a call with Claude, Mastermind's microphone stays off: only a thumb up turns it back on.
    if (isInCall || DICTATING.has(dictation)) return null
    return isMicMuted ? 'unmute' : 'dictate'
  }
  if (gesture === 'Closed_Fist') return 'unzoom'
  if (gesture === 'Thumb_Down') return 'mute'
  if (gesture === 'Thumb_Up') return 'unmute-all'
  return null
}

// Gaps come rounded to thousandths: a stretch of exactly `perStep` must count despite the floating point.
const EPSILON = 1e-9

/**
 * Two hands stretching the zoom: `see(distance, now)` takes each frame's gap between the hands (zoomGap). Two Ls seen
 * `frames` frames in a row engage the zoom, whether they move or not; then it gives 'in' each time the gap grew by
 * `perStep` of itself from where it last stepped, 'out' each time it shrank as much (to 1 / (1 + perStep) of it), null
 * otherwise: near each other, where the hands have little room left, a shorter move is a step. Once engaged, a gap
 * lost for up to `graceMs` changes nothing; longer, the zoom lets go and engages again as the Ls come back.
 * `phase()` says 'idle', 'arming' or 'engaged'.
 */
export function createStretch({ frames = 2, perStep = 0.1, graceMs = 400 } = {}) {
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
      if (distance / anchor >= 1 + perStep - EPSILON) {
        anchor = distance
        return 'in'
      }
      if (anchor / distance >= 1 + perStep - EPSILON) {
        anchor = distance
        return 'out'
      }
      return null
    },
    phase: () => phase,
  }
}

/**
 * A hand swiped to a side: `see(landmarks, now)` takes each frame's one hand (null without one). When the palm, from
 * the farthest it was on one side within `windowMs`, crossed `reach` hand sizes, mostly sideways (its rise at most
 * `maxSlant` of its crossing), it gives 'next' for the user's right and 'previous' for their left (the camera sees
 * the hand mirrored). A frame that lost the moving hand breaks nothing. After a swipe the same way counts again past
 * `againMs`; the other way, the hand coming back, only past `backMs`, or once no hand showed for `goneMs`.
 * `travel()` is how far the hand went, in hand sizes, to the user's right above none.
 */
export function createSwipe({ reach = 1.6, windowMs = 500, maxSlant = 0.5, againMs = 1200, backMs = 2000, goneMs = 800 } = {}) {
  let path = []
  let last
  let lostSince
  let went = { across: 0 }

  // The longest crossing from the farthest point to either side to the last one.
  function farthest() {
    const now = path.at(-1)
    let best = { across: 0, from: now }
    for (const point of path) {
      const across = now.x - point.x
      if (Math.abs(across) > Math.abs(best.across)) best = { across, from: point }
    }
    return best
  }

  return {
    see(landmarks, now) {
      path = path.filter(point => point.at >= now - windowMs)
      const size = Array.isArray(landmarks) && landmarks.length >= 21 ? gap(landmarks[WRIST], landmarks[MIDDLE_BASE]) : 0
      if (!(size > 0)) {
        lostSince ??= now
        if (now - lostSince >= goneMs) last = undefined
        if (path.length === 0) went = { across: 0 }
        return null
      }
      lostSince = undefined
      const palm = landmarks[MIDDLE_BASE]
      path.push({ x: palm.x, y: palm.y, size, at: now })
      const { across, from } = farthest()
      const mean = (from.size + size) / 2
      went = { across, mean }
      if (Math.abs(across) / mean < reach - EPSILON || Math.abs(palm.y - from.y) > maxSlant * Math.abs(across)) return null
      const direction = across < 0 ? 'next' : 'previous'
      if (last && now - last.at < (direction === last.direction ? againMs : backMs)) return null
      path = []
      last = { direction, at: now }
      return direction
    },
    travel: () => (went.across === 0 ? 0 : Math.round((-went.across / went.mean) * 100) / 100),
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
 * The gap the zoom reads (handGap): an L on each hand engages it, and once it is engaged one L is enough, since hands
 * near each other often blur one; null otherwise.
 */
export function zoomGap(hands, isEngaged) {
  if (!Array.isArray(hands) || hands.length < 2) return null
  const ls = hands.slice(0, 2).filter(isLShape).length
  return ls === 2 || (isEngaged && ls === 1) ? handGap(hands) : null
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

// The middle of the camera's view, from 20 % to 80 % each way, spans the whole window: the hand need not reach the
// view's edges to point at the window's.
const POINT_FROM = 0.2
const POINT_SPAN = 0.6
const toWindow = value => Math.round(Math.min(1, Math.max(0, (value - POINT_FROM) / POINT_SPAN)) * 1000) / 1000

/**
 * Where a hand points on the window, { x, y } from 0 to 1 from its top left: its index fingertip, mirrored as the user
 * sees themself, the middle of the camera's view spanning the whole window. Undefined for a hand without it.
 */
export function pointerOf(landmarks) {
  const tip = landmarks?.[INDEX_TIP]
  if (!tip) return undefined
  return { x: toWindow(1 - tip.x), y: toWindow(tip.y) }
}

/**
 * A panel pointed at long enough: `see(target, now)` takes each frame's panel under the pointer (null for none) and
 * gives it once it stayed the same for `holdMs`; another panel, or none, starts over. `progress(now)` is how far
 * along that wait is, from 0 to 1.
 */
export function createDwell({ holdMs = 1000 } = {}) {
  let target = null
  let since = 0
  let isChosen = false
  return {
    see(next, now) {
      if (next !== target) {
        target = next
        since = now
        isChosen = false
        return null
      }
      if (target === null || isChosen || now - since < holdMs) return null
      isChosen = true
      return target
    },
    progress(now) {
      if (target === null) return 0
      return Math.min(1, (now - since) / holdMs)
    },
  }
}
