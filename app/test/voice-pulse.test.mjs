// How loud Narsil's voice is, for the pulse at the map's core while she speaks.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BANDS, createLevelPulse, createVoicePulse, peakBands, peakLevel, voiceBands, voiceLevel } from '../renderer/voice-pulse.js'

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

// A frame of byte frequencies (0 to 255 per bin) as an AnalyserNode with fftSize 1024 gives them at 48 kHz.
const RATE = 48_000
const spectrum = (peaks = {}) => {
  const bins = new Uint8Array(512)
  for (const [hz, value] of Object.entries(peaks)) bins[Math.floor(Number(hz) / (RATE / 2 / 512))] = value
  return bins
}

test('a voice at one pitch lifts the band that holds it and leaves the far bands still', () => {
  const bands = voiceBands(spectrum({ 1000: 230 }), RATE)
  assert.equal(bands.length, BANDS)
  const lifted = bands.findIndex(level => level > 0)
  assert.ok(lifted > 0 && lifted < BANDS - 1)
  assert.ok(bands[lifted] > 0.3)
  assert.equal(bands[0], 0)
  assert.equal(bands[BANDS - 1], 0)
  assert.ok(bands.filter(level => level > 0).length <= 2)
})

test('bands rise fast, fall back slowly, settle at zero in silence and never pass 1', () => {
  const loud = voiceBands(new Uint8Array(512).fill(255), RATE)
  assert.ok(loud.every(level => level > 0.5 && level <= 1))
  let bands = loud
  for (let k = 0; k < 20; k++) bands = voiceBands(new Uint8Array(512).fill(255), RATE, bands)
  assert.ok(bands.every(level => level <= 1))
  const after = voiceBands(spectrum(), RATE, bands)
  assert.ok(after.every((level, k) => level < bands[k] && level > bands[k] / 2))
  for (let k = 0; k < 80; k++) bands = voiceBands(spectrum(), RATE, bands)
  assert.deepEqual(bands, Array(BANDS).fill(0))
})

test('the pulse sets a level and the bands each frame while it runs, and zeros once stopped', () => {
  const set = []
  let pending
  let cancelled = 0
  const pulse = createVoicePulse({
    read: () => ({ samples: tone(0.02), frequencies: spectrum({ 1000: 230 }), sampleRate: RATE }),
    frame: run => (pending = run, 7),
    cancel: id => (assert.equal(id, 7), cancelled++),
    set: (level, bands) => set.push({ level, bands }),
  })
  pulse.start()
  pulse.start()
  pending()
  pending()
  assert.equal(set.length, 2)
  assert.ok(set[1].level > set[0].level && set[0].level > 0)
  assert.equal(set[1].bands.length, BANDS)
  assert.ok(Math.max(...set[1].bands) > Math.max(...set[0].bands))
  pulse.stop()
  assert.equal(cancelled, 1)
  assert.deepEqual(set.at(-1), { level: 0, bands: Array(BANDS).fill(0) })
  pulse.stop()
  assert.equal(cancelled, 1)
})

test('a peak another app reports moves the level as a voice does: up fast, down slowly, never past 1, nothing in silence', () => {
  assert.equal(peakLevel(0, 0), 0)
  const first = peakLevel(0.4, 0)
  assert.ok(first > 0.3 && first <= 1)
  assert.ok(peakLevel(1, 1) <= 1)
  const after = peakLevel(0, first)
  assert.ok(after > 0 && after < first)
})

test('bands made from a level alone stay in range, move with time, grow with the level, and rest in silence', () => {
  const settle = (level, phase) => {
    let bands = []
    for (let k = 0; k < 30; k++) bands = peakBands(level, phase, bands)
    return bands
  }
  const quiet = settle(0, 0)
  assert.equal(quiet.length, BANDS)
  assert.ok(quiet.every(band => band === 0))
  const loud = settle(0.8, 0)
  assert.ok(loud.every(band => band >= 0 && band <= 1))
  assert.ok(loud.some(band => band > 0.2))
  assert.notDeepEqual(settle(0.8, 3), loud)
  const sum = bands => bands.reduce((total, band) => total + band, 0)
  assert.ok(sum(settle(0.3, 0)) < sum(loud))
})

test('the level pulse sets the level and bands for each peak fed, and zeros once stopped', () => {
  const sets = []
  const pulse = createLevelPulse({ set: (level, bands) => sets.push({ level, bands }) })
  pulse.feed(0.5)
  pulse.feed(0.5)
  assert.equal(sets.length, 2)
  assert.ok(sets[1].level > 0)
  assert.equal(sets[1].bands.length, BANDS)
  pulse.stop()
  assert.equal(sets.at(-1).level, 0)
  assert.ok(sets.at(-1).bands.every(band => band === 0))
})
