// The short notices about the other sessions: one that finished or failed while you look at another.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createNotices } from '../renderer/notices.js'

const s = (sessionId, status, extra = {}) => ({ sessionId, status, cwd: `E:/Proyectos/${sessionId}`, title: '', at: 0, ...extra })

test('another session that finishes or fails is announced once, in a few words', () => {
  const notices = createNotices()
  // What the sessions already were when the window opened is not news.
  assert.deepEqual(notices.sessions([s('pet', 'working'), s('bot', 'done'), s('web', 'working')], 'web'), [])
  assert.deepEqual(notices.sessions([s('pet', 'done'), s('bot', 'done'), s('web', 'working')], 'web'), ['pet terminó.'])
  assert.deepEqual(notices.sessions([s('pet', 'done'), s('bot', 'error'), s('web', 'working')], 'web'), ['bot tiene un error.'])
  assert.deepEqual(notices.sessions([s('pet', 'done'), s('bot', 'error'), s('web', 'working')], 'web'), [])
  // Working again, then done again: news again.
  notices.sessions([s('pet', 'working'), s('bot', 'error'), s('web', 'working')], 'web')
  assert.deepEqual(notices.sessions([s('pet', 'done'), s('bot', 'error'), s('web', 'working')], 'web'), ['pet terminó.'])
})

test('the session shown is not announced: its own answer is read', () => {
  const notices = createNotices()
  notices.sessions([s('pet', 'working')], 'pet')
  assert.deepEqual(notices.sessions([s('pet', 'done')], 'pet'), [])
})

test('a session that finished with a decision or blocked is left to Warnings, which says so', () => {
  const notices = createNotices()
  notices.sessions([s('pet', 'working'), s('bot', 'working'), s('web', 'idle')], 'web')
  const now = [s('pet', 'done', { report: 'needs-decision' }), s('bot', 'done', { report: 'blocked' }), s('web', 'idle')]
  assert.deepEqual(notices.sessions(now, 'web'), [])
})

test('a new session already done, or one stopped by hand (idle), is not news; the title names it when it has one', () => {
  const notices = createNotices()
  notices.sessions([s('pet', 'working')], undefined)
  assert.deepEqual(notices.sessions([s('pet', 'idle'), s('nueva', 'done')], undefined), [])
  notices.sessions([s('pet', 'working', { title: 'Paso 4' })], undefined)
  assert.deepEqual(notices.sessions([s('pet', 'done', { title: 'Paso 4' })], undefined), ['Paso 4 terminó.'])
})
