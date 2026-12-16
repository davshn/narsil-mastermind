// What the camera's test mode reads from MediaPipe's results: a gesture counts once it holds for a few frames,
// the pinch is measured against the hand's own size, and the rate and CPU read as the panel shows them.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  GESTURES,
  createMeter,
  createSteady,
  createTrigger,
  cpuText,
  gestureAction,
  gestureLabel,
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

test('a gesture that repeats acts again every so often while it holds, and stops as soon as the hand lets it go', () => {
  const trigger = createTrigger({ repeats: ['Thumb_Up', 'Thumb_Down'], everyMs: 400 })
  assert.equal(trigger.see('Thumb_Up', 0), 'Thumb_Up')
  assert.equal(trigger.see('Thumb_Up', 200), null)
  assert.equal(trigger.see('Thumb_Up', 399), null)
  assert.equal(trigger.see('Thumb_Up', 400), 'Thumb_Up')
  assert.equal(trigger.see('Thumb_Up', 790), null)
  assert.equal(trigger.see('Thumb_Up', 800), 'Thumb_Up')
  assert.equal(trigger.see('None', 900), null)
  assert.equal(trigger.see('None', 1300), null)
  // Turned around: the other thumb acts at once.
  assert.equal(trigger.see('Thumb_Up', 1400), 'Thumb_Up')
  assert.equal(trigger.see('Thumb_Down', 1450), 'Thumb_Down')
  // A gesture that does not repeat still acts once while it holds.
  assert.equal(trigger.see('Open_Palm', 1500), 'Open_Palm')
  assert.equal(trigger.see('Open_Palm', 3000), null)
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

test('a thumb up zooms in, a thumb down zooms out and a closed fist sets the zoom back', () => {
  assert.equal(gestureAction('Thumb_Up', { dictation: 'idle' }), 'zoom-in')
  assert.equal(gestureAction('Thumb_Down', { dictation: 'listening' }), 'zoom-out')
  assert.equal(gestureAction('Closed_Fist', { dictation: 'idle' }), 'unzoom')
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
