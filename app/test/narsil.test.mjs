// Narsil at the map's core: narsil-pet's sprite, acting out the mood of the session shown, at her stage.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { CORE_AT } from '../renderer/map/draw.js'
import { ANIMATED } from '../renderer/narsil/art.js'
import { sprite } from '../renderer/narsil/sprite.js'
import { moodOf, spriteBox } from '../renderer/pet.js'

const poseOf = svg => [...svg.matchAll(/href="(narsil\/[^"]+)"/g)].map(m => m[1])

test('each mood shows its pose, at her stage, light and dark', () => {
  const cases = [
    ['greeting', 1, 'hola'],
    ['idle', 1, 'parada'],
    ['searching', 2, 'trabajando'],
    ['talking', 3, 'trabajando'],
    ['asking', 4, 'necesita'],
    ['celebrating', 5, 'terminado'],
    ['failed', 3, 'error'],
    ['scared', 2, 'trabajando'],
  ]
  for (const [mood, stage, pose] of cases) {
    assert.deepEqual(poseOf(sprite(mood, stage)), [`narsil/etapa${stage}/${pose}-claro.webp`, `narsil/etapa${stage}/${pose}-oscuro.webp`], mood)
  }
})

test('every pose of every stage is there, as a file beside the page', () => {
  let count = 0
  for (const themes of Object.values(ANIMATED)) {
    for (const poses of Object.values(themes)) {
      for (const art of Object.values(poses)) {
        assert.ok(existsSync(fileURLToPath(new URL(`../renderer/${art.src}`, import.meta.url))), art.src)
        count++
      }
    }
  }
  assert.equal(count, 60)
})

test('a new level and a new stage are celebrated over her, as narsil-pet does', () => {
  assert.match(sprite('celebrating', 2, { kind: 'level', level: 7, stage: 2 }), /NIVEL 7/)
  const grew = sprite('celebrating', 3, { kind: 'grew', level: 10, stage: 3 })
  assert.match(grew, /¡ETAPA 3!/)
  assert.match(grew, /class="flash"/)
})

test('her colors reach the shadow root she is drawn in', () => {
  assert.match(sprite('idle', 1), /:host,:root\{--edge/)
})

test('she acts out the mood of the session shown; with none, or a mood she lacks, she floats idle', () => {
  assert.equal(moodOf({ mood: 'writing' }), 'writing')
  assert.equal(moodOf({}), 'idle')
  assert.equal(moodOf({ mood: 'dancing' }), 'idle')
  assert.equal(moodOf(undefined), 'idle')
})

test('her box stands her in the core: her middle on its center, as tall as she stood there before', () => {
  const box = spriteBox(CORE_AT)
  const scale = box.width / 150
  assert.ok(Math.abs(box.height - 134 * scale) < 0.01)
  assert.ok(Math.abs(box.x + 44 * scale - CORE_AT.x) < 0.01)
  assert.ok(Math.abs(box.y + 74 * scale - CORE_AT.y) < 0.01)
  assert.ok(Math.abs(116 * scale - 96) < 0.01)
})
