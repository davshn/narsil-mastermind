// How loud Narsil's voice is, for the pulse at the map's core while she speaks.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createVoicePulse, voiceLevel } from '../renderer/voice-pulse.js'

const tone = (amplitude, length = 256) => Float32Array.from({ length }, (_, k) => amplitude * Math.sin(k / 3))

test('the level rises fast with the voice, falls back slowly in silence, and never passes 1', () => {
  const first = voiceLevel(tone(0.02), 0)
  assert.ok(first > 0.1 && first < 1)
  let level = first
  for (let k = 0; k < 10; k++) level = voiceLevel(tone(0.02), level)
  assert.ok(level > first)
  assert.ok(Math.abs(voiceLevel(tone(1), 0.99) - 0.996) < 1e-9)
  for (let k = 0; k < 50; k++) level = voiceLevel(tone(5), level)
  assert.ok(level <= 1)
  const after = voiceLevel(tone(0), level)
  assert.ok(after < level && after > level / 2)
})

test('silence settles at zero, and no samples count as silence', () => {
  let level = 0.5
  for (let k = 0; k < 80; k++) level = voiceLevel(new Float32Array(256), level)
  assert.equal(level, 0)
  assert.equal(voiceLevel([], 0), 0)
})

test('the pulse sets a level each frame while it runs, and zero once stopped', () => {
  const set = []
  let pending
  let cancelled = 0
  const pulse = createVoicePulse({
    read: () => tone(0.2),
    frame: run => (pending = run, 7),
    cancel: id => (assert.equal(id, 7), cancelled++),
    set: level => set.push(level),
  })
  pulse.start()
  pulse.start()
  pending()
  pending()
  assert.equal(set.length, 2)
  assert.ok(set[1] > set[0] && set[0] > 0)
  pulse.stop()
  assert.equal(cancelled, 1)
  assert.equal(set.at(-1), 0)
  pulse.stop()
  assert.equal(cancelled, 1)
})
