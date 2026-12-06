// The briefing on coming back: what changed in the sessions while you were away, from plain templates.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { briefing, briefingText, pickSnapshot, snapshotOf } from '../renderer/briefing.js'

const s = (sessionId, status, extra = {}) => ({ sessionId, status, cwd: `E:/Proyectos/${sessionId}`, title: '', at: 0, ...extra })
const formatTime = () => '14:05'
const LEFT_AT = Date.UTC(2026, 11, 5, 19, 5)

const away = sessions => snapshotOf(sessions, LEFT_AT)

test('nothing changed: no briefing', () => {
  const sessions = [s('pet', 'working'), s('web', 'done', { report: 'done' })]
  assert.equal(briefing(away(sessions), sessions, { formatTime }), undefined)
})

test('what waits on you comes first, then what finished, failed, opened, CI and reviews, and the limits last', () => {
  const before = away([
    s('pet', 'working'),
    s('bot', 'working'),
    s('web', 'working'),
    s('api', 'working', { ci: { pr: 3, failing: [], pending: 2 } }),
    s('cli', 'working', { ci: { pr: 8, failing: [], pending: 1 } }),
    s('old', 'idle'),
  ])
  const now = [
    s('cli', 'done', { report: 'done', ci: { pr: 8, failing: [], pending: 0 } }),
    s('api', 'working', { ci: { pr: 3, failing: ['build'], pending: 0 } }),
    s('web', 'error'),
    s('bot', 'done', { report: 'done' }),
    s('pet', 'done', { report: 'needs-decision' }),
    s('new', 'working'),
    s('cli2', 'waiting', { limits: [{ kind: 'five_hour', percentUsed: 40 }, { kind: 'seven_day', percentUsed: 61 }] }),
  ]
  assert.deepEqual(briefing(before, now, { formatTime }), {
    since: '14:05',
    lines: [
      'pet espera una decisión.',
      'cli2 espera tu respuesta a un permiso o una pregunta.',
      'cli terminó.',
      'bot terminó.',
      'old ya no está en el hub: terminó o se cerró.',
      'web tiene un error.',
      'Se abrió new.',
      'api: falla el CI del PR #3 (build).',
      'cli: el PR #8 pasó el CI y espera tu revisión.',
      'Límites: 5 h: 40 %, Semanal: 61 %.',
    ],
  })
})

test('what was already so when you left is not news', () => {
  const sessions = [
    s('pet', 'done', { report: 'needs-decision' }),
    s('api', 'working', { ci: { pr: 3, failing: ['build'], pending: 0 } }),
    s('cli', 'idle', { ci: { pr: 8, failing: [], pending: 0 } }),
    s('web', 'error'),
  ]
  assert.equal(briefing(away(sessions), sessions, { formatTime }), undefined)
})

test('limits alone are no news', () => {
  const before = away([s('pet', 'working', { limits: [{ kind: 'five_hour', percentUsed: 10 }] })])
  const now = [s('pet', 'working', { limits: [{ kind: 'five_hour', percentUsed: 30 }] })]
  assert.equal(briefing(before, now, { formatTime }), undefined)
})

test('a session that finished with a decision or blocked says so, not that it finished', () => {
  const before = away([s('pet', 'working'), s('bot', 'working')])
  const now = [s('pet', 'done', { report: 'blocked' }), s('bot', 'done', { report: 'needs-decision' })]
  assert.deepEqual(briefing(before, now, { formatTime }).lines, ['pet está bloqueada.', 'bot espera una decisión.'])
})

test('a pull request whose CI failed while you were away is news again after a fix and a new failure', () => {
  const before = away([s('api', 'working', { ci: { pr: 3, failing: ['lint'], pending: 0 } })])
  const now = [s('api', 'working', { ci: { pr: 4, failing: ['lint'], pending: 0 } })]
  assert.deepEqual(briefing(before, now, { formatTime }).lines, ['api: falla el CI del PR #4 (lint).'])
})

test('no snapshot to compare with: no briefing', () => {
  assert.equal(briefing(undefined, [s('pet', 'done')], { formatTime }), undefined)
  assert.equal(briefing({ at: 'x', sessions: 3 }, [s('pet', 'done')], { formatTime }), undefined)
})

test('the snapshot keeps only what the briefing compares, so it can be saved', () => {
  const snapshot = snapshotOf([s('pet', 'done', { report: 'done', ci: { pr: 2, failing: [], pending: 0 }, steps: [1], limits: [] })], LEFT_AT)
  assert.deepEqual(snapshot, { at: LEFT_AT, sessions: [{ sessionId: 'pet', name: 'pet', status: 'done', report: 'done', ci: { pr: 2, failing: [], pending: 0 } }] })
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), snapshot)
})

test('the snapshot of when you left is the newest one taken at or before it', () => {
  const snaps = [1000, 2000, 3000].map(at => ({ at, sessions: [] }))
  assert.equal(pickSnapshot(snaps, 2500).at, 2000)
  assert.equal(pickSnapshot(snaps, 3000).at, 3000)
  assert.equal(pickSnapshot(snaps, 500).at, 1000)
  assert.equal(pickSnapshot([], 500), undefined)
})

test('read aloud, it starts by saying since when', () => {
  assert.equal(briefingText({ since: '14:05', lines: ['bot terminó.', 'Se abrió new.'] }), 'Mientras no estabas, desde las 14:05: bot terminó. Se abrió new.')
})
