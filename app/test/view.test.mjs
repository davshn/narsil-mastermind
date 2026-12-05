// The page's choices that need no DOM: which session it follows and how it names one.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chatChanged, nextShown, sessionLabel } from '../renderer/view.js'

const s = (sessionId, status, extra = {}) => ({ sessionId, status, cwd: '', title: '', at: 0, ...extra })

test('the window opens on the session that needs you most, and stays on it as the order changes', () => {
  // The hub already sorts them: error, waiting, working, done, idle, then the latest.
  const first = nextShown({ sessions: [s('w', 'waiting'), s('r', 'working'), s('i', 'idle')], now: 0 })
  assert.equal(first.shown.sessionId, 'w')
  assert.equal(first.chosen, 'w')
  const later = nextShown({ sessions: [s('r', 'waiting'), s('i', 'working'), s('w', 'idle')], chosen: first.chosen, now: 1 })
  assert.equal(later.shown.sessionId, 'w')
  assert.equal(nextShown({ sessions: [], now: 0 }).shown, undefined)
})

test('a session picked stays shown; one that is gone gives way to the first, which then stays', () => {
  const list = [s('w', 'waiting'), s('r', 'working'), s('i', 'idle')]
  assert.equal(nextShown({ sessions: list, chosen: 'i', now: 0 }).shown.sessionId, 'i')
  const gone = nextShown({ sessions: list, chosen: 'gone', now: 0 })
  assert.equal(gone.shown.sessionId, 'w')
  assert.equal(gone.chosen, 'w')
})

test('a session asked for (idea, orchestrator) is shown once the hub knows it, waited for 30 s at most', () => {
  const list = [s('w', 'waiting'), s('r', 'working')]
  const awaited = { sessionId: 'new', until: 30_000 }
  const waiting = nextShown({ sessions: list, chosen: 'r', awaited, now: 1_000 })
  assert.equal(waiting.shown.sessionId, 'r')
  assert.deepEqual(waiting.awaited, awaited)
  const known = nextShown({ sessions: [...list, s('new', 'idle')], chosen: 'r', awaited, now: 2_000 })
  assert.equal(known.shown.sessionId, 'new')
  assert.equal(known.chosen, 'new')
  assert.equal(known.awaited, undefined)
  const late = nextShown({ sessions: list, chosen: 'r', awaited, now: 31_000 })
  assert.equal(late.shown.sessionId, 'r')
  assert.equal(late.awaited, undefined)
  // Already known: shown at once.
  assert.equal(nextShown({ sessions: list, chosen: 'w', awaited: { sessionId: 'r', until: 30_000 }, now: 0 }).shown.sessionId, 'r')
})

test('a session is named by its title, else its folder, with what it is doing', () => {
  assert.equal(sessionLabel(s('abc', 'waiting', { title: 'Paso 4', cwd: 'E:\\Proyectos\\x' })), 'Paso 4 · te espera')
  assert.equal(sessionLabel(s('abc', 'working', { cwd: 'E:\\Proyectos\\narsil-mastermind\\' })), 'narsil-mastermind · trabajando')
  assert.equal(sessionLabel(s('0123456789', 'idle')), '01234567 · en reposo')
  assert.equal(sessionLabel(s('abc', 'error', { cwd: '/home/me/app' })), 'app · con error')
  assert.equal(sessionLabel(s('abc', 'working', { cwd: 'E:\\Proyectos\\boss', role: 'orchestrator' })), 'boss · orquestadora · trabajando')
  assert.equal(sessionLabel(s('abc', 'done', { cwd: '/home/me/app' })), 'app · terminó')
})

test('the chat redraws only when its entries change', () => {
  const a = [{ from: 'you', text: 'hola', at: 1 }]
  assert.equal(chatChanged(a, [{ from: 'you', text: 'hola', at: 1 }]), false)
  assert.equal(chatChanged(a, [...a, { from: 'claude', text: 'hola', at: 2 }]), true)
  assert.equal(chatChanged([], []), false)
  assert.equal(chatChanged(a, [{ from: 'you', text: 'hola', at: 5 }]), true)
})
