// The window's Conversaciones: every session with its state, context and cache, the one shown first.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  cacheShort,
  cacheText,
  contextOf,
  conversationRows,
  keptOrder,
  neighborOf,
  stateOf,
  tokensLabel,
} from '../renderer/conversations.js'

const session = (sessionId, status, extra = {}) => ({ sessionId, cwd: `E:\\Proyectos\\${sessionId}`, title: sessionId, status, ...extra })

test("each state reads as narsil-pet's; what waits on you is TE NECESITA", () => {
  assert.equal(stateOf(session('a', 'working')), 'working')
  assert.equal(stateOf(session('a', 'done')), 'done')
  assert.equal(stateOf(session('a', 'idle')), 'idle')
  assert.equal(stateOf(session('a', 'error', { next: { ask: '¿Sigo?' } })), 'error')
  for (const waits of [{ status: 'waiting' }, { report: 'needs-decision' }, { report: 'blocked' }, { next: { ask: '¿Hago push?', replies: [] } }, { approval: 'iniciar una sesión' }]) {
    assert.equal(stateOf({ ...session('a', 'done'), ...waits }), 'waiting', JSON.stringify(waits))
  }
  assert.equal(stateOf(session('a', 'done', { report: 'done' })), 'done')
})

test('the context shows its percent, its level (amber from 60 %, red from 85 %) and its tokens', () => {
  assert.deepEqual(contextOf({ percent: 41, tokens: 82_000, window: 200_000 }), { percent: 41, level: 'ok', note: '82k / 200k' })
  assert.deepEqual(contextOf({ percent: 60, window: 1_000_000 }), { percent: 60, level: 'high' })
  assert.equal(contextOf({ percent: 85, window: 200_000 }).level, 'full')
  assert.equal(contextOf(undefined), undefined)
  assert.equal(tokensLabel(1_200_000), '1.2M')
  assert.equal(tokensLabel(1_000_000), '1M')
  assert.equal(tokensLabel(950), '950')
})

test('the cache counts the whole minutes it has left, then says it went cold', () => {
  const now = 1_000_000
  assert.equal(cacheText({ endsAt: now + 42 * 60_000, minutes: 60 }, now), 'Caché: 42 min')
  assert.equal(cacheText({ endsAt: now + 30_000, minutes: 60 }, now), 'Caché: 1 min')
  assert.equal(cacheText({ endsAt: now, minutes: 60 }, now), 'Caché fría')
  assert.equal(cacheText(undefined, now), undefined)
  assert.equal(cacheShort('Caché: 42 min'), '🧊 42 min')
  assert.equal(cacheShort('Caché fría'), '🧊 fría')
})

test('each row keeps its place: a change of state or of the session shown moves none, a new one goes last', () => {
  const order = keptOrder([], [session('a', 'working'), session('b', 'idle')])
  const later = [session('c', 'error'), session('b', 'waiting'), session('a', 'done')]
  const rows = conversationRows(later, 'b', 0, order)
  assert.deepEqual(
    rows.map(row => [row.sessionId, row.isShown]),
    [
      ['a', false],
      ['b', true],
      ['c', false],
    ],
  )
  assert.deepEqual(keptOrder(order, later), ['a', 'b', 'c'])
  assert.deepEqual(keptOrder(['a', 'b', 'c'], [session('c', 'idle')]), ['a', 'b', 'c'])
})

test('a row carries its state, context and cache, in the hub order while it has no place yet', () => {
  const sessions = [
    session('pet', 'done'),
    session('anduril', 'working', { context: { percent: 70, tokens: 140_000, window: 200_000 } }),
    session('mastermind', 'idle', { role: 'orchestrator', cache: { endsAt: 2_000_000, minutes: 60 } }),
    session('check', 'error'),
    session('landing', 'done', { report: 'needs-decision' }),
    session('watch', 'working'),
  ]
  const rows = conversationRows(sessions, 'mastermind', 1_000_000)
  assert.deepEqual(
    rows.map(row => [row.name, row.label, row.isShown]),
    [
      ['pet', 'TERMINADA', false],
      ['anduril', 'TRABAJANDO', false],
      ['mastermind', 'PARADA', true],
      ['check', 'ERROR', false],
      ['landing', 'TE NECESITA', false],
      ['watch', 'TRABAJANDO', false],
    ],
  )
  assert.deepEqual(rows[2], {
    sessionId: 'mastermind',
    name: 'mastermind',
    isShown: true,
    isOrchestrator: true,
    state: 'idle',
    label: 'PARADA',
    cache: 'Caché: 17 min',
  })
  assert.deepEqual(rows[1].context, { percent: 70, level: 'high', note: '140k / 200k' })
})

test('a row is named by its repository, with its worktree when another row shares the repository', () => {
  const rows = conversationRows(
    [
      session('a', 'working', { cwd: 'E:/Proyectos/narsil-mastermind/.claude/worktrees/mystifying-carson-ec6c9d', title: 'mystifying-carson-ec6c9d' }),
      session('b', 'idle', { cwd: 'E:/Proyectos/narsil-mastermind', title: 'narsil-mastermind' }),
      session('c', 'idle', { cwd: 'E:/Proyectos/anduril-bot-worktrees/inbox', title: 'inbox' }),
    ],
    'b',
    0,
  )
  assert.deepEqual(
    rows.map(row => row.name),
    ['narsil-mastermind · mystifying-carson-ec6c9d', 'narsil-mastermind', 'anduril-bot'],
  )
})

test('a swipe picks the conversation after or before the one shown, in the list as it shows, and none past its ends', () => {
  const rows = ['a', 'b', 'c'].map(sessionId => ({ sessionId, isShown: sessionId === 'b' }))
  assert.equal(neighborOf(rows, 'next'), 'c')
  assert.equal(neighborOf(rows, 'previous'), 'a')
  const atEnd = rows.map(row => ({ ...row, isShown: row.sessionId === 'c' }))
  assert.equal(neighborOf(atEnd, 'next'), undefined)
  assert.equal(neighborOf(atEnd, 'previous'), 'b')
  const atStart = rows.map(row => ({ ...row, isShown: row.sessionId === 'a' }))
  assert.equal(neighborOf(atStart, 'previous'), undefined)
})

test('with none shown, a swipe picks the first conversation; with none at all, none', () => {
  const rows = ['a', 'b'].map(sessionId => ({ sessionId, isShown: false }))
  assert.equal(neighborOf(rows, 'next'), 'a')
  assert.equal(neighborOf(rows, 'previous'), 'a')
  assert.equal(neighborOf([], 'next'), undefined)
  assert.equal(neighborOf(undefined, 'next'), undefined)
  assert.equal(neighborOf(rows, 'up'), undefined)
})
