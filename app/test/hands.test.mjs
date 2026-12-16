// What the camera's test mode reads from MediaPipe's results: a gesture counts once it holds for a few frames,
// the pinch is measured against the hand's own size, and the rate and CPU read as the panel shows them.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  GESTURES,
  createMeter,
  createPinchZoom,
  createSteady,
  createTrigger,
  cpuText,
  gestureAction,
  gestureLabel,
  isPinchPose,
  nextFrameIn,
  pinchOf,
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

test('an open palm stops the reading, whatever the dictation does', () => {
  for (const dictation of [undefined, 'idle', 'connecting', 'listening', 'sending']) {
    assert.equal(gestureAction('Open_Palm', { dictation }), 'stop', String(dictation))
  }
})

test('the index pointing up opens a dictation, but never ends one going on', () => {
  for (const dictation of [undefined, 'idle', 'sending', 'error']) assert.equal(gestureAction('Pointing_Up', { dictation }), 'dictate', String(dictation))
  for (const dictation of ['connecting', 'listening']) assert.equal(gestureAction('Pointing_Up', { dictation }), null, dictation)
})

test('a closed fist sets the zoom back', () => {
  assert.equal(gestureAction('Closed_Fist', { dictation: 'idle' }), 'unzoom')
})

test('while the hand pinches, neither the index nor a fist acts: they would be the pinch misread', () => {
  assert.equal(gestureAction('Pointing_Up', { dictation: 'idle', isPinching: true }), null)
  assert.equal(gestureAction('Closed_Fist', { dictation: 'idle', isPinching: true }), null)
  assert.equal(gestureAction('Open_Palm', { dictation: 'idle', isPinching: true }), 'stop')
})

test('every other gesture does nothing yet', () => {
  for (const gesture of ['None', 'Thumb_Down', 'Thumb_Up', 'Victory', 'ILoveYou', 'Wave']) {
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

// Hands in a hand-sized frame: the wrist low, the middle finger's base 0.4 above it.
const WRIST_AT = { x: 0.5, y: 0.8 }
const BASES = { 5: { x: 0.42, y: 0.42 }, 9: { x: 0.5, y: 0.4 }, 13: { x: 0.57, y: 0.42 }, 17: { x: 0.63, y: 0.46 } }
// A finger folded: its tip comes back toward the wrist, nearer than its middle joint.
const folded = (pip, tip, x) => ({ [pip]: { x, y: 0.36 }, [tip]: { x, y: 0.55 } })
const straight = (pip, tip, x) => ({ [pip]: { x, y: 0.3 }, [tip]: { x, y: 0.15 } })
const pinchHand = thumbTip =>
  hand({
    0: WRIST_AT,
    ...BASES,
    ...{ 6: { x: 0.38, y: 0.3 }, 8: { x: 0.34, y: 0.15 } },
    ...folded(10, 12, 0.5),
    ...folded(14, 16, 0.57),
    ...folded(18, 20, 0.63),
    4: thumbTip,
  })

test('a pinch pose is thumb and index out, the other three fingers folded', () => {
  assert.equal(isPinchPose(pinchHand({ x: 0.15, y: 0.35 })), true)
  // Closed: the thumb's tip meets the index's, still away from the palm.
  assert.equal(isPinchPose(pinchHand({ x: 0.33, y: 0.17 })), true)
})

test('the index alone, a fist, an open hand or no hand is no pinch pose', () => {
  // The thumb tucked over the folded fingers, as when the index points up or the hand is a fist.
  assert.equal(isPinchPose(pinchHand({ x: 0.5, y: 0.45 })), false)
  const open = hand({ 0: WRIST_AT, ...BASES, 4: { x: 0.15, y: 0.35 }, 6: { x: 0.38, y: 0.3 }, 8: { x: 0.34, y: 0.15 }, ...straight(10, 12, 0.5), ...straight(14, 16, 0.57), ...straight(18, 20, 0.63) })
  assert.equal(isPinchPose(open), false)
  // A thumb up: the thumb out, but the index folded with the rest.
  const thumbUp = hand({ 0: WRIST_AT, ...BASES, 4: { x: 0.3, y: 0.15 }, ...folded(6, 8, 0.42), ...folded(10, 12, 0.5), ...folded(14, 16, 0.57), ...folded(18, 20, 0.63) })
  assert.equal(isPinchPose(thumbUp), false)
  assert.equal(isPinchPose(undefined), false)
  assert.equal(isPinchPose([]), false)
})

test('the pinch zoom starts where the hand opened it and moves one step per stretch of the fingers', () => {
  const zoom = createPinchZoom({ frames: 2, perStep: 0.1, maxSteps: 20 })
  assert.equal(zoom.see(true, 0.3), null)
  // Held: the pose starts from where the fingers are, at the zoom it had.
  assert.equal(zoom.see(true, 0.3), 0)
  assert.equal(zoom.see(true, 0.5), 2)
  assert.equal(zoom.see(true, 0.8), 5)
  assert.equal(zoom.see(true, 0.6), 3)
  // The hand gone, the zoom stays; a new pinch goes on from it, wherever the fingers start.
  assert.equal(zoom.see(false, null), null)
  assert.equal(zoom.level(), 3)
  zoom.see(true, 0.2)
  assert.equal(zoom.see(true, 0.2), 3)
  assert.equal(zoom.see(true, 0.4), 5)
})

test('the pinch zoom stays between none and its most, and a flutter of the fingers moves no step', () => {
  const zoom = createPinchZoom({ frames: 1, perStep: 0.1, maxSteps: 4 })
  assert.equal(zoom.see(true, 0.5), 0)
  assert.equal(zoom.see(true, 0.1), 0)
  assert.equal(zoom.see(true, 1.5), 4)
  const steady = createPinchZoom({ frames: 1, perStep: 0.1, maxSteps: 20 })
  steady.see(true, 0.5)
  assert.equal(steady.see(true, 0.56), 0)
  assert.equal(steady.see(true, 0.44), 0)
  assert.equal(steady.see(true, 0.58), 1)
  assert.equal(steady.see(true, 0.53), 1)
})

test('setting the zoom back starts it again from none', () => {
  const zoom = createPinchZoom({ frames: 1, perStep: 0.1 })
  zoom.see(true, 0.2)
  zoom.see(true, 0.6)
  assert.equal(zoom.level(), 4)
  zoom.reset()
  assert.equal(zoom.level(), 0)
  assert.equal(zoom.see(true, 0.9), 0)
})

test('a hand missing points, or with no size, has no pinch', () => {
  assert.equal(pinchOf(undefined), null)
  assert.equal(pinchOf([]), null)
  assert.equal(pinchOf(hand({})), null)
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
