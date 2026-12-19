// What the camera's test mode reads from MediaPipe's results: a gesture counts once it holds for a few frames,
// the pinch and the gap between two hands are measured against the hands' own size, an L on each hand stretched
// apart or together zooms, and the rate and CPU read as the panel shows them.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  GESTURES,
  createDwell,
  createMeter,
  createSteady,
  createStretch,
  createTrigger,
  HOLD_MS,
  createSwipe,
  createZoomGuard,
  cpuText,
  gestureAction,
  gestureLabel,
  handGap,
  isLShape,
  nextFrameIn,
  pointerOf,
  pinchOf,
  zoomGap,
} from '../renderer/hands.js'

test('a gesture counts once it holds for the frames asked, and a sure enough one only', () => {
  const steady = createSteady({ frames: 3, minScore: 0.6 })
  assert.equal(steady.see('Open_Palm', 0.9), 'None')
  assert.equal(steady.see('Open_Palm', 0.9), 'None')
  assert.equal(steady.see('Open_Palm', 0.9), 'Open_Palm')
  assert.equal(steady.see('Open_Palm', 0.8), 'Open_Palm')
  // Another gesture starts counting again; until it holds, none counts.
  assert.equal(steady.see('Thumb_Up', 0.9), 'None')
  assert.equal(steady.see('Thumb_Up', 0.9), 'None')
  assert.equal(steady.see('Thumb_Up', 0.9), 'Thumb_Up')
  // A frame not sure enough breaks the run.
  assert.equal(steady.see('Thumb_Up', 0.3), 'None')
  assert.equal(steady.see('Thumb_Up', 0.9), 'None')
})

test('no hand, or an unknown name, is no gesture', () => {
  const steady = createSteady({ frames: 1, minScore: 0.5 })
  assert.equal(steady.see(undefined, 1), 'None')
  assert.equal(steady.see('Wave', 1), 'None')
  assert.equal(steady.see('Victory', 1), 'Victory')
  steady.reset()
  assert.equal(createSteady({ frames: 2 }).see('Victory', 1), 'None')
})

test('a gesture that holds acts once, and again only after the hand let it go', () => {
  const trigger = createTrigger()
  assert.equal(trigger.see('None'), null)
  assert.equal(trigger.see('Open_Palm'), 'Open_Palm')
  assert.equal(trigger.see('Open_Palm'), null)
  assert.equal(trigger.see('Open_Palm'), null)
  // Another gesture acts at once; the first acts again only once it starts holding anew.
  assert.equal(trigger.see('Thumb_Up'), 'Thumb_Up')
  assert.equal(trigger.see('Open_Palm'), 'Open_Palm')
  assert.equal(trigger.see('None'), null)
  assert.equal(trigger.see('Open_Palm'), 'Open_Palm')
  trigger.reset()
  assert.equal(trigger.see('Open_Palm'), 'Open_Palm')
})

test('a gesture that must be held acts once it held long enough, and only once while it holds', () => {
  const trigger = createTrigger({ holdMs: { Closed_Fist: 1000 } })
  assert.equal(trigger.see('Closed_Fist', 0), null)
  assert.equal(trigger.see('Closed_Fist', 999), null)
  assert.equal(trigger.see('Closed_Fist', 1000), 'Closed_Fist')
  assert.equal(trigger.see('Closed_Fist', 3000), null)
  // Let go before its time: nothing; held again, the time starts over.
  assert.equal(trigger.see('None', 3100), null)
  assert.equal(trigger.see('Closed_Fist', 3200), null)
  assert.equal(trigger.see('None', 3900), null)
  assert.equal(trigger.see('Closed_Fist', 4000), null)
  assert.equal(trigger.see('Closed_Fist', 5000), 'Closed_Fist')
  // A gesture with no time asked still acts as it starts.
  assert.equal(trigger.see('Open_Palm', 5100), 'Open_Palm')
})

test('an open palm stops the reading, whatever the dictation does', () => {
  for (const dictation of [undefined, 'idle', 'connecting', 'listening', 'sending']) {
    assert.equal(gestureAction('Open_Palm', { dictation }), 'stop', String(dictation))
  }
})

test('an open palm with a panel enlarged only sets it back, the reading going on; without one it stops the reading', () => {
  assert.equal(gestureAction('Open_Palm', { dictation: 'idle', isEnlarged: true }), 'shrink')
  assert.equal(gestureAction('Open_Palm', { dictation: 'idle', isEnlarged: false }), 'stop')
  assert.equal(gestureAction('Pointing_Up', { dictation: 'idle', isEnlarged: true }), 'dictate')
})

test('the index pointing up with the microphone muted turns it back on and opens a dictation', () => {
  assert.equal(gestureAction('Pointing_Up', { dictation: 'idle', isMicMuted: true }), 'unmute')
  assert.equal(gestureAction('Pointing_Up', { dictation: 'idle', isMicMuted: false }), 'dictate')
  assert.equal(gestureAction('Open_Palm', { dictation: 'idle', isMicMuted: true }), 'stop')
  assert.equal(gestureAction('Closed_Fist', { dictation: 'idle', isMicMuted: true }), 'unzoom')
})

test('the index pointing up opens a dictation, but never ends one going on', () => {
  for (const dictation of [undefined, 'idle', 'sending', 'error']) assert.equal(gestureAction('Pointing_Up', { dictation }), 'dictate', String(dictation))
  for (const dictation of ['connecting', 'listening']) assert.equal(gestureAction('Pointing_Up', { dictation }), null, dictation)
})

test('a closed fist sets the zoom back', () => {
  assert.equal(gestureAction('Closed_Fist', { dictation: 'idle' }), 'unzoom')
})

test('the index pointing up acts only once held a second, so one raised in passing opens no dictation', () => {
  const trigger = createTrigger({ holdMs: HOLD_MS })
  assert.equal(trigger.see('Pointing_Up', 0), null)
  assert.equal(trigger.see('Pointing_Up', 600), null)
  assert.equal(trigger.see('Pointing_Up', 1000), 'Pointing_Up')
  assert.equal(trigger.see('Pointing_Up', 1500), null)
})

test('a thumb up acts only once held a second, so one made in passing turns nothing on; a thumb down acts at once', () => {
  const trigger = createTrigger({ holdMs: HOLD_MS })
  assert.equal(trigger.see('Thumb_Up', 0), null)
  assert.equal(trigger.see('Thumb_Up', 600), null)
  assert.equal(trigger.see('Thumb_Up', 1000), 'Thumb_Up')
  assert.equal(trigger.see('Thumb_Up', 1500), null)
  assert.equal(trigger.see('Thumb_Down', 1600), 'Thumb_Down')
})

test('a thumb down mutes the microphone and the voice, a thumb up turns both back on, whatever the dictation does', () => {
  for (const dictation of ['idle', 'listening', 'sending']) {
    assert.equal(gestureAction('Thumb_Down', { dictation }), 'mute', dictation)
    assert.equal(gestureAction('Thumb_Up', { dictation }), 'unmute-all', dictation)
  }
})

test('every other gesture does nothing yet', () => {
  for (const gesture of ['None', 'Victory', 'ILoveYou', 'Wave']) {
    assert.equal(gestureAction(gesture, { dictation: 'idle' }), null, gesture)
  }
})

test('every gesture MediaPipe knows has a Spanish name', () => {
  assert.deepEqual(GESTURES, ['None', 'Closed_Fist', 'Open_Palm', 'Pointing_Up', 'Thumb_Down', 'Thumb_Up', 'Victory', 'ILoveYou'])
  assert.deepEqual(GESTURES.map(gestureLabel), ['Ninguno', 'Puño', 'Palma abierta', 'Índice arriba', 'Pulgar abajo', 'Pulgar arriba', 'Victoria', 'Te quiero'])
  assert.equal(gestureLabel('Wave'), 'Ninguno')
})

// A hand of 21 points, every one at the wrist but the ones given.
const hand = points => Array.from({ length: 21 }, (_, i) => points[i] ?? { x: 0.5, y: 0.8, z: 0 })

test('the pinch is the thumb to index gap over the hand size, whatever the distance to the camera', () => {
  const near = hand({ 0: { x: 0.5, y: 0.8 }, 9: { x: 0.5, y: 0.4 }, 4: { x: 0.4, y: 0.5 }, 8: { x: 0.6, y: 0.5 } })
  const far = hand({ 0: { x: 0.5, y: 0.6 }, 9: { x: 0.5, y: 0.4 }, 4: { x: 0.45, y: 0.5 }, 8: { x: 0.55, y: 0.5 } })
  assert.equal(pinchOf(near), 0.5)
  assert.equal(pinchOf(far), 0.5)
  assert.equal(pinchOf(hand({ 0: { x: 0.5, y: 0.8 }, 9: { x: 0.5, y: 0.4 }, 4: { x: 0.5, y: 0.5 }, 8: { x: 0.5, y: 0.5 } })), 0)
})

test('a hand missing points, or with no size, has no pinch', () => {
  assert.equal(pinchOf(undefined), null)
  assert.equal(pinchOf([]), null)
  assert.equal(pinchOf(hand({})), null)
})

// A hand whose wrist is at (x, 0.8) and its middle finger's base `size` above it.
const handAt = (x, size = 0.2) => hand({ 0: { x, y: 0.8 }, 9: { x, y: 0.8 - size } })

test('the gap between two hands is the distance of their palms over their mean size, whatever the distance to the camera', () => {
  assert.equal(handGap([handAt(0.2), handAt(0.6)]), 2)
  // Twice as far from the camera: the hands half as big and half as far apart.
  assert.equal(handGap([handAt(0.4, 0.1), handAt(0.6, 0.1)]), 2)
  assert.equal(handGap([handAt(0.6), handAt(0.2)]), 2)
})

test('one hand, no hand, or a hand with no size has no gap', () => {
  assert.equal(handGap([handAt(0.2)]), null)
  assert.equal(handGap([]), null)
  assert.equal(handGap(undefined), null)
  assert.equal(handGap([handAt(0.2), hand({})]), null)
})

const OPTIONS = { frames: 2, perStep: 0.25, graceMs: 300 }

// Two Ls seen at `gap` on two frames, 100 ms apart: the stretch they leave engaged.
function engagedAt(gap) {
  const stretch = createStretch(OPTIONS)
  assert.equal(stretch.see(gap, 0), null)
  assert.equal(stretch.see(gap, 100), null)
  return stretch
}

test('two Ls seen two frames in a row engage the zoom at once, moving or not, then each stretch of the gap by a share of it is one step', () => {
  const stretch = createStretch(OPTIONS)
  assert.equal(stretch.see(1.6, 0), null)
  assert.equal(stretch.phase(), 'arming')
  assert.equal(stretch.see(2, 66), null)
  assert.equal(stretch.phase(), 'engaged')
  // Engaged: the gap it engaged at is where the steps count from, each a quarter of the gap farther or nearer.
  assert.equal(stretch.see(2.4, 132), null)
  assert.equal(stretch.see(2.5, 200), 'in')
  assert.equal(stretch.see(3.2, 300), 'in')
  assert.equal(stretch.see(2.7, 400), null)
  assert.equal(stretch.see(2.56, 500), 'out')
  assert.equal(stretch.see(2, 600), 'out')
  assert.equal(stretch.see(2, 700), null)
})

test('with the hands near each other a shorter move is a step than with them far apart', () => {
  assert.equal(engagedAt(1.2).see(0.96, 200), 'out')
  assert.equal(engagedAt(4).see(3.6, 200), null)
  assert.equal(engagedAt(1.2).see(1.5, 200), 'in')
  assert.equal(engagedAt(4).see(4.5, 200), null)
})

test('two Ls on a frame alone do not engage the zoom', () => {
  const stretch = createStretch(OPTIONS)
  for (let at = 0; at <= 1000; at += 200) {
    assert.equal(stretch.see(2, at), null)
    assert.equal(stretch.see(null, at + 100), null)
    assert.equal(stretch.phase(), 'idle')
  }
})

test('an L lost for a moment keeps the zoom engaged and counting from where it was', () => {
  const stretch = engagedAt(2)
  assert.equal(stretch.see(null, 200), null)
  assert.equal(stretch.see(null, 400), null)
  assert.equal(stretch.phase(), 'engaged')
  assert.equal(stretch.see(2.6, 500), 'in')
})

test('the Ls gone longer than the grace let the zoom go, and it engages again as soon as they come back', () => {
  const stretch = engagedAt(2)
  stretch.see(null, 200)
  assert.equal(stretch.see(null, 600), null)
  assert.equal(stretch.phase(), 'idle')
  assert.equal(stretch.see(4, 700), null)
  assert.equal(stretch.see(5, 800), null)
  assert.equal(stretch.phase(), 'engaged')
  assert.equal(stretch.see(6.5, 900), 'in')
})

// An upright hand, its wrist at (0.5, 0.9) and its middle finger's base 0.2 above: each finger stretched or folded,
// the thumb out to the side or tucked against the index's base.
const MCP = { index: 5, middle: 9, ring: 13, pinky: 17 }
const BASE = { index: [0.44, 0.72], middle: [0.5, 0.7], ring: [0.55, 0.71], pinky: [0.6, 0.73] }
function shaped({ thumb = 'out', index = 'up', middle = 'down', ring = 'down', pinky = 'down' } = {}) {
  const points = { 0: { x: 0.5, y: 0.9 }, 1: { x: 0.42, y: 0.85 }, 2: { x: 0.37, y: 0.8 } }
  Object.assign(points, thumb === 'out' ? { 3: { x: 0.31, y: 0.76 }, 4: { x: 0.25, y: 0.74 } } : { 3: { x: 0.41, y: 0.76 }, 4: { x: 0.47, y: 0.75 } })
  for (const [name, state] of Object.entries({ index, middle, ring, pinky })) {
    const [x, y] = BASE[name]
    const rises = state === 'up' ? [-0.08, -0.13, -0.17] : [-0.06, -0.02, 0.03]
    points[MCP[name]] = { x, y }
    rises.forEach((rise, joint) => (points[MCP[name] + joint + 1] = { x, y: y + rise }))
  }
  return hand(points)
}
// The same hand turned a quarter around its wrist.
const turned = landmarks =>
  landmarks.map(({ x, y, z }) => ({ x: 0.5 - (y - 0.9), y: 0.9 + (x - 0.5), z }))

test('an L is the index and the thumb stretched out, the other fingers folded, however the hand is turned', () => {
  assert.equal(isLShape(shaped()), true)
  assert.equal(isLShape(turned(shaped())), true)
})

test('an open hand, a fist, the index alone or two fingers up are no L', () => {
  assert.equal(isLShape(shaped({ middle: 'up', ring: 'up', pinky: 'up' })), false)
  assert.equal(isLShape(shaped({ thumb: 'in', index: 'down' })), false)
  assert.equal(isLShape(shaped({ thumb: 'in' })), false)
  assert.equal(isLShape(shaped({ middle: 'up' })), false)
  assert.equal(isLShape(shaped({ index: 'down' })), false)
})

test('a hand missing points, or with no size, is no L', () => {
  assert.equal(isLShape(undefined), false)
  assert.equal(isLShape([]), false)
  assert.equal(isLShape(hand({})), false)
})

// The hand moved `dx` to a side.
const movedBy = (landmarks, dx) => landmarks.map(point => ({ ...point, x: point.x + dx }))
const OPEN = shaped({ middle: 'up', ring: 'up', pinky: 'up' })

test('the zoom engages only with an L on each hand, and once engaged one L keeps reading the gap', () => {
  assert.equal(zoomGap([shaped(), movedBy(shaped(), 0.4)], false), 2)
  assert.equal(zoomGap([shaped(), movedBy(OPEN, 0.4)], false), null)
  assert.equal(zoomGap([shaped(), movedBy(OPEN, 0.4)], true), 2)
  assert.equal(zoomGap([OPEN, movedBy(shaped(), 0.4)], true), 2)
  assert.equal(zoomGap([OPEN, movedBy(OPEN, 0.4)], true), null)
  assert.equal(zoomGap([shaped()], true), null)
  assert.equal(zoomGap(undefined, true), null)
})

test('after the zoom lets go, the hand left does nothing until it changes its gesture', () => {
  const guard = createZoomGuard()
  assert.equal(guard.allows('Pointing_Up', 1), true)
  guard.arm()
  assert.equal(guard.allows('None', 1), false)
  // The L left up reads as the index pointing up: it does not open a dictation.
  assert.equal(guard.allows('Pointing_Up', 1), false)
  assert.equal(guard.allows('Pointing_Up', 1), false)
  assert.equal(guard.allows('None', 1), false)
  assert.equal(guard.allows('Open_Palm', 1), true)
  assert.equal(guard.allows('Pointing_Up', 1), true)
})

test('after the zoom lets go, a hand that leaves the view acts again as it comes back', () => {
  const guard = createZoomGuard()
  guard.arm()
  assert.equal(guard.allows('Pointing_Up', 1), false)
  assert.equal(guard.allows('None', 0), true)
  assert.equal(guard.allows('Pointing_Up', 1), true)
})

test('the next frame keeps the pace: its wait is the period less what the last frame took', () => {
  assert.equal(nextFrameIn(66, 1000, 1000), 66)
  assert.equal(nextFrameIn(66, 1000, 1040), 26)
  assert.equal(nextFrameIn(66, 1000, 1066), 0)
  // A frame that took longer than the period is followed at once, never with a negative wait.
  assert.equal(nextFrameIn(66, 1000, 1200), 0)
})

test('the meter counts the frames of the last second', () => {
  const meter = createMeter()
  assert.equal(meter.perSecond(0), 0)
  for (const at of [0, 100, 200, 300, 400, 500, 600, 700, 800, 900]) meter.tick(at)
  assert.equal(meter.perSecond(900), 10)
  assert.equal(meter.perSecond(1450), 5)
  assert.equal(meter.perSecond(5000), 0)
})

test('the CPU reads as a whole percent, and nothing when unknown', () => {
  assert.equal(cpuText(12.34), 'CPU 12 %')
  assert.equal(cpuText(0), 'CPU 0 %')
  assert.equal(cpuText(undefined), 'CPU —')
  assert.equal(cpuText(Number.NaN), 'CPU —')
})

// A hand whose palm (the middle finger's base) is at (x, y), its wrist 0.2 below: as the camera sees it, not mirrored.
const palmAt = (x, y = 0.5) => hand({ 0: { x, y: y + 0.2 }, 9: { x, y } })

// The palm's path, one frame every 66 ms from `from` (null: a frame without the hand): what the swipe gave on each.
const swipePath = (swipe, path, from = 0) =>
  path.map((point, frame) => swipe.see(point ? palmAt(...point) : null, from + frame * 66))

// A swipe across 2 hand sizes, to the user's right (the camera sees it to the left) and to their left.
const RIGHT = [[0.7], [0.6], [0.5], [0.4], [0.3]]
const LEFT = [[0.3], [0.4], [0.5], [0.6], [0.7]]

test("a hand crossing 1.6 hand sizes to the user's right gives 'next', to the left 'previous': the camera sees it mirrored", () => {
  const swipe = createSwipe()
  assert.deepEqual(swipePath(swipe, RIGHT), [null, null, null, null, 'next'])
  const other = createSwipe()
  assert.deepEqual(swipePath(other, LEFT), [null, null, null, null, 'previous'])
})

test('a hand moving slowly, up or down, or a short way gives no swipe', () => {
  const slow = createSwipe()
  assert.ok(swipePath(slow, Array.from({ length: 30 }, (_, frame) => [0.7 - frame * 0.015])).every(step => step === null))
  const down = createSwipe()
  assert.ok(swipePath(down, [[0.7, 0.1], [0.6, 0.3], [0.5, 0.5], [0.4, 0.7], [0.3, 0.9]]).every(step => step === null))
  const short = createSwipe()
  assert.ok(swipePath(short, [[0.5], [0.45], [0.4], [0.4], [0.4]]).every(step => step === null))
})

test('a hand crossing 1.2 hand sizes gives no swipe', () => {
  const swipe = createSwipe()
  assert.ok(swipePath(swipe, [[0.7], [0.62], [0.54], [0.46], [0.46]]).every(step => step === null))
})

test('a hand rising 60 % of its crossing gives no swipe', () => {
  const swipe = createSwipe()
  assert.ok(swipePath(swipe, [[0.7, 0.5], [0.6, 0.56], [0.5, 0.62], [0.4, 0.68], [0.3, 0.74]]).every(step => step === null))
})

test('a swipe counts even when the moving hand is lost on some frames', () => {
  const swipe = createSwipe()
  assert.deepEqual(swipePath(swipe, [[0.7], null, [0.5], null, [0.35]]), [null, null, null, null, 'next'])
})

test('the same way counts again only 1.2 seconds after a swipe', () => {
  const soon = createSwipe()
  assert.equal(swipePath(soon, RIGHT).at(-1), 'next')
  assert.ok(swipePath(soon, [[0.8], [0.7], [0.6], [0.5], [0.4]], 600).every(step => step === null))
  const later = createSwipe()
  assert.equal(swipePath(later, RIGHT).at(-1), 'next')
  assert.equal(swipePath(later, [[0.8], [0.7], [0.6], [0.5], [0.4]], 1300).at(-1), 'next')
})

test('swiping right, bringing the hand back and swiping right again goes two conversations on', () => {
  const swipe = createSwipe()
  assert.equal(swipePath(swipe, RIGHT).at(-1), 'next')
  assert.ok(swipePath(swipe, [[0.3], [0.5], [0.7], [0.8]], 400).every(step => step === null))
  assert.equal(swipePath(swipe, [[0.8], [0.7], [0.6], [0.5], [0.4]], 1500).at(-1), 'next')
})

test('the other way counts once the hand was lowered a moment, or two seconds after', () => {
  const lowered = createSwipe()
  assert.equal(swipePath(lowered, RIGHT).at(-1), 'next')
  swipePath(lowered, Array(15).fill(null), 400)
  assert.equal(swipePath(lowered, LEFT, 1400).at(-1), 'previous')
  const waited = createSwipe()
  assert.equal(swipePath(waited, RIGHT).at(-1), 'next')
  assert.equal(swipePath(waited, LEFT, 2400).at(-1), 'previous')
})

test("the panel reads how far the hand went in hand sizes, to the user's right above none", () => {
  const swipe = createSwipe()
  assert.equal(swipe.travel(), 0)
  swipePath(swipe, [[0.7], [0.65]])
  assert.equal(swipe.travel(), 0.25)
  const other = createSwipe()
  swipePath(other, [[0.3], [0.33]])
  assert.equal(other.travel(), -0.15)
})

test('a frame without a whole hand counts as none', () => {
  const swipe = createSwipe()
  assert.equal(swipe.see(hand({}), 0), null)
  assert.equal(swipe.see(undefined, 66), null)
})

// A hand whose index fingertip is at (x, y), as the camera sees it: not mirrored.
const pointingAt = (x, y) => hand({ 8: { x, y } })

test("the pointer follows the index fingertip, mirrored, the middle of the camera's view spanning the whole window", () => {
  assert.deepEqual(pointerOf(pointingAt(0.5, 0.5)), { x: 0.5, y: 0.5 })
  assert.deepEqual(pointerOf(pointingAt(0.8, 0.2)), { x: 0, y: 0 })
  assert.deepEqual(pointerOf(pointingAt(0.2, 0.8)), { x: 1, y: 1 })
  assert.deepEqual(pointerOf(pointingAt(0.35, 0.65)), { x: 0.75, y: 0.75 })
})

test('past the middle of the view the pointer stays at the window\'s edge', () => {
  assert.deepEqual(pointerOf(pointingAt(0.95, 0.05)), { x: 0, y: 0 })
  assert.deepEqual(pointerOf(pointingAt(0.02, 0.99)), { x: 1, y: 1 })
})

test('a hand without its fingertip points nowhere', () => {
  assert.equal(pointerOf(null), undefined)
  assert.equal(pointerOf([]), undefined)
})

test('a panel pointed at for a second is chosen once', () => {
  const dwell = createDwell()
  assert.equal(dwell.see('plan', 0), null)
  assert.equal(dwell.see('plan', 600), null)
  assert.equal(dwell.see('plan', 1000), 'plan')
  assert.equal(dwell.see('plan', 1500), null)
  assert.equal(dwell.see('plan', 3000), null)
})

test('moving to another panel, or pointing at none, starts the second over', () => {
  const dwell = createDwell()
  dwell.see('plan', 0)
  assert.equal(dwell.see('ideas', 800), null)
  assert.equal(dwell.see('ideas', 1500), null)
  assert.equal(dwell.see('ideas', 1800), 'ideas')
  dwell.see(null, 2000)
  assert.equal(dwell.see('ideas', 2100), null)
  assert.equal(dwell.see('ideas', 3100), 'ideas')
})

test('how far along the second is, for the ring to fill', () => {
  const dwell = createDwell()
  assert.equal(dwell.progress(0), 0)
  dwell.see('plan', 0)
  assert.equal(dwell.progress(500), 0.5)
  assert.equal(dwell.progress(2000), 1)
  dwell.see(null, 2100)
  assert.equal(dwell.progress(2200), 0)
})

test('during a call with Claude the index pointing up opens nothing, and a thumb up still turns everything back on', () => {
  for (const isMicMuted of [true, false]) {
    assert.equal(gestureAction('Pointing_Up', { dictation: 'idle', isMicMuted, isInCall: true }), null, String(isMicMuted))
  }
  assert.equal(gestureAction('Thumb_Up', { dictation: 'idle', isMicMuted: true, isInCall: true }), 'unmute-all')
  assert.equal(gestureAction('Thumb_Down', { dictation: 'idle', isInCall: true }), 'mute')
  assert.equal(gestureAction('Pointing_Up', { dictation: 'idle', isMicMuted: true, isInCall: false }), 'unmute')
})
