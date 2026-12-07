// Narsil's level at the top of the window, and the moment she levels up or grows.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { celebrationOf, levelText, narsilLevel } from '../renderer/level.js'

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
  assert.deepEqual(celebrationOf(xp(290, 2, 190, 200, 1), xp(300, 3, 0, 300, 1)), { kind: 'level', level: 3, stage: 1, text: '¡Narsil ha subido al nivel 3! ⭐' })
  assert.deepEqual(celebrationOf(xp(995, 4, 395, 400, 1), xp(1000, 5, 0, 500, 2)), { kind: 'grew', level: 5, stage: 2, text: '¡Narsil ha crecido! Nivel 5, etapa 2 de 5 🌊' })
})
