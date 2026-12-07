// Narsil's level at the top of the window, her stage at the map's core, and the moment she levels up or grows.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { celebrationOf, levelText, narsilLevel } from '../renderer/level.js'
import { emptyBoard, apply } from '../renderer/map/board.js'
import { narsilFor } from '../renderer/map/narsil.js'

const xp = (total, level, into, needed, stage) => ({ total, level, into, needed, stage })
const s = (at, value) => ({ sessionId: `local_${at}`, status: 'idle', cwd: '', title: '', at, ...(value ? { xp: value } : {}) })

test('the level shown is the highest any session reports; with none, there is no level', () => {
  assert.equal(narsilLevel([]), undefined)
  assert.equal(narsilLevel([s(1)]), undefined)
  assert.deepEqual(narsilLevel([s(1, xp(110, 2, 10, 200, 1)), s(2), s(3, xp(120, 2, 20, 200, 1))]), xp(120, 2, 20, 200, 1))
})

test('the level reads as narsil-pet writes it', () => {
  assert.equal(levelText(xp(1100, 5, 100, 500, 2)), '⭐ Nivel 5 · 100/500 XP')
})

test('a new level is celebrated, a new stage as her growth; the first reading and the same level are not', () => {
  assert.equal(celebrationOf(undefined, xp(1100, 5, 100, 500, 2)), undefined)
  assert.equal(celebrationOf(xp(110, 2, 10, 200, 1), xp(120, 2, 20, 200, 1)), undefined)
  assert.deepEqual(celebrationOf(xp(290, 2, 190, 200, 1), xp(300, 3, 0, 300, 1)), { kind: 'level', text: '¡Narsil ha subido al nivel 3! ⭐' })
  assert.deepEqual(celebrationOf(xp(995, 4, 395, 400, 1), xp(1000, 5, 0, 500, 2)), { kind: 'grew', text: '¡Narsil ha crecido! Nivel 5, etapa 2 de 5 🌊' })
})

test('baby Narsil stays at stage 1; a later stage shows her pictures of that stage, and every one is there', () => {
  const idle = emptyBoard()
  const busy = apply(emptyBoard(), { kind: 'begin', id: 'a', station: 'shell', label: 'npm test', from: 'core', at: 1 })
  assert.match(narsilFor(idle, 1)[0].dark.src, /^narsil\/animada-parada-oscuro\.webp$/)
  assert.match(narsilFor(busy, 3)[0].light.src, /^narsil\/etapa3\/animada-trabajando-claro\.webp$/)
  assert.match(narsilFor(idle, 5)[1].dark.src, /^narsil\/etapa5\/parada-oscuro\.png$/)
  assert.match(narsilFor(idle, 9)[0].dark.src, /^narsil\/etapa5\//)
  for (const stage of [1, 2, 3, 4, 5]) {
    for (const board of [idle, busy]) {
      for (const art of narsilFor(board, stage).flatMap(a => [a.light, a.dark])) {
        assert.ok(existsSync(fileURLToPath(new URL(`../renderer/${art.src}`, import.meta.url))), art.src)
      }
    }
  }
})
