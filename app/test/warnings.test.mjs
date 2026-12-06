import { test } from 'node:test'
import assert from 'node:assert/strict'

import { orchestrationWarnings } from '../renderer/warnings.js'

// What Warnings says about the orchestration, from the sessions the hub lists.

const at = iso => `a las ${iso.slice(11, 16)}`
const session = (id, fields = {}) => ({ sessionId: `local_${id}`, cwd: `E:\\Proyectos\\${id}`, title: id, status: 'idle', at: 1, ...fields })

test('the spending brake shows each plan limit at or past 80 %, from the newest reading', () => {
  const sessions = [
    session('old', { at: 1, limits: [{ kind: 'five_hour', percentUsed: 95 }] }),
    session('new', {
      at: 2,
      limits: [
        { kind: 'five_hour', percentUsed: 82, resetsAt: '2026-12-04T15:00:00Z' },
        { kind: 'seven_day', percentUsed: 80 },
        { kind: 'spend_limit', percentUsed: 79.9 },
      ],
    }),
  ]
  assert.deepEqual(orchestrationWarnings(sessions, { formatTime: at }), [
    'Freno de gasto: el límite de 5 horas va al 82 % (se reinicia a las 15:00). No abras sesiones nuevas y pausa las que trabajan.',
    'Freno de gasto: el límite semanal va al 80 %. No abras sesiones nuevas y pausa las que trabajan.',
  ])
})

test('under 80 %, or with no reading, there is no brake', () => {
  assert.deepEqual(orchestrationWarnings([session('a', { limits: [{ kind: 'five_hour', percentUsed: 79.9 }] }), session('b')]), [])
})

test('sessions blocked waiting on you, by a permission or question, a decision, or a block', () => {
  const sessions = [
    session('perm', { status: 'waiting' }),
    session('ask', { report: 'needs-decision' }),
    session('stuck', { report: 'blocked' }),
    session('fine', { report: 'done' }),
  ]
  assert.deepEqual(orchestrationWarnings(sessions), [
    'perm espera tu respuesta a un permiso o una pregunta.',
    'ask espera una decisión.',
    'stuck está bloqueada.',
  ])
})

test('a session waiting for your click on a card of the Claude app says what it waits for, first', () => {
  const sessions = [session('mind', { status: 'working', approval: 'iniciar una sesión en narsil-check', report: 'needs-decision' })]
  assert.deepEqual(orchestrationWarnings(sessions), ['mind espera que apruebes en la app de Claude: iniciar una sesión en narsil-check.'])
})

test('failing checks name the pull request and the checks; pending ones alone say nothing', () => {
  const sessions = [
    session('red', { ci: { pr: 12, failing: ['build', 'test'], pending: 1 } }),
    session('wait', { ci: { pr: 3, failing: [], pending: 2 } }),
  ]
  assert.deepEqual(orchestrationWarnings(sessions), ['red: falla el CI del PR #12 (build, test).'])
})

test('a branch behind its default branch, by a count or by commits never fetched', () => {
  const sessions = [
    session('one', { branch: { name: 'feat/x', base: 'main', behind: 1 } }),
    session('many', { branch: { name: 'fix/y', base: 'main', behind: 3 } }),
    session('unknown', { branch: { name: 'feat/z', base: 'main', behind: null } }),
    session('main', { branch: { name: 'main', base: 'main', behind: 2 } }),
    session('current', { branch: { name: 'feat/w', base: 'main', behind: 0 } }),
  ]
  assert.deepEqual(orchestrationWarnings(sessions), [
    'one: la rama feat/x va 1 commit detrás de main.',
    'many: la rama fix/y va 3 commits detrás de main.',
    'unknown: la rama feat/z no tiene lo último de main.',
    'main: main va 2 commits detrás de origin/main.',
  ])
})

test('the brake comes first, then what waits on you, then CI, then branches; a session without a title goes by its folder', () => {
  const sessions = [
    session('x', { title: '', branch: { name: 'a', base: 'main', behind: 1 }, ci: { pr: 1, failing: ['lint'], pending: 0 }, status: 'waiting' }),
    session('y', { limits: [{ kind: 'seven_day', percentUsed: 90 }] }),
  ]
  assert.deepEqual(orchestrationWarnings(sessions), [
    'Freno de gasto: el límite semanal va al 90 %. No abras sesiones nuevas y pausa las que trabajan.',
    'x espera tu respuesta a un permiso o una pregunta.',
    'x: falla el CI del PR #1 (lint).',
    'x: la rama a va 1 commit detrás de main.',
  ])
})
