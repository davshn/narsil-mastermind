// The page's choices that need no DOM: which session it follows and how it names one.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AUTO, chatChanged, pickSession, sessionLabel } from '../renderer/view.js'

const s = (sessionId, status, extra = {}) => ({ sessionId, status, cwd: '', title: '', at: 0, ...extra })

test('it follows the session the hub puts first unless the person picked one still there', () => {
  // The hub already sorts them: error, waiting, working, done, idle, then the latest.
  const list = [s('w', 'waiting'), s('r', 'working'), s('i', 'idle')]
  assert.equal(pickSession(list, AUTO).sessionId, 'w')
  assert.equal(pickSession(list, 'i').sessionId, 'i')
  assert.equal(pickSession(list, 'gone').sessionId, 'w')
  assert.equal(pickSession([], AUTO), undefined)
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
