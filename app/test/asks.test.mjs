// The cards' logic: which questions can be answered, the replies they send, the time left.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ALLOW, ASK_WAIT_MS, DENY, answersFrom, questionsOf, secondsLeft } from '../renderer/asks.js'

const color = { question: '¿Qué color?', header: 'Color', multiSelect: false, options: [{ label: 'Rojo', description: 'Cálido' }, { label: 'Azul', description: 'Frío' }] }
const extras = { question: '¿Qué extras?', header: 'Extras', multiSelect: true, options: [{ label: 'Tests', description: '' }, { label: 'Docs', description: '' }] }

test('the replies a permission card sends are the two the bridge accepts', () => {
  assert.deepEqual(ALLOW, { decision: 'allow' })
  assert.equal(DENY.decision, 'deny')
  assert.equal(typeof DENY.reason, 'string')
  assert.deepEqual(Object.keys(DENY).sort(), ['decision', 'reason'])
})

test('a question card keeps the questions it can show, and nothing else of them', () => {
  const ask = { questions: [color, { question: 3 }, { question: 'sin opciones', options: 'x' }, { ...extras, preview: '<b>x</b>', options: [...extras.options, { label: 7 }] }] }
  assert.deepEqual(questionsOf(ask), [
    { question: '¿Qué color?', header: 'Color', multiSelect: false, options: [{ label: 'Rojo', description: 'Cálido' }, { label: 'Azul', description: 'Frío' }] },
    { question: '¿Qué extras?', header: 'Extras', multiSelect: true, options: [{ label: 'Tests', description: '' }, { label: 'Docs', description: '' }] },
  ])
  assert.deepEqual(questionsOf({ questions: 'nope' }), [])
  assert.deepEqual(questionsOf({}), [])
})

test('answers are sent only once every question has one, keyed by its text', () => {
  const questions = [color, extras]
  assert.equal(answersFrom(questions, { '¿Qué color?': { chosen: ['Azul'], other: '' } }), undefined)
  assert.equal(answersFrom(questions, { '¿Qué color?': { chosen: ['Azul'], other: '' }, '¿Qué extras?': { chosen: [], other: '  ' } }), undefined)
  assert.deepEqual(answersFrom(questions, { '¿Qué color?': { chosen: ['Azul'], other: '' }, '¿Qué extras?': { chosen: ['Tests', 'Docs'], other: '' } }), {
    '¿Qué color?': 'Azul',
    '¿Qué extras?': 'Tests, Docs',
  })
})

test('a written answer replaces the choice of a single question and joins the choices of a multiple one', () => {
  assert.deepEqual(answersFrom([color], { '¿Qué color?': { chosen: ['Azul'], other: ' Verde ' } }), { '¿Qué color?': 'Verde' })
  assert.deepEqual(answersFrom([extras], { '¿Qué extras?': { chosen: ['Tests'], other: 'Benchmarks' } }), { '¿Qué extras?': 'Tests, Benchmarks' })
})

test('the card counts down the time the session waits before its native prompt', () => {
  assert.equal(ASK_WAIT_MS, 30_000)
  assert.equal(secondsLeft({ openedAt: 1000 }, 1000), 30)
  assert.equal(secondsLeft({ openedAt: 1000 }, 11_500), 20)
  assert.equal(secondsLeft({ openedAt: 1000 }, 60_000), 0)
  assert.equal(secondsLeft({}, 5), 0)
  // An open-ended question waits while the window is open: no countdown.
  assert.equal(secondsLeft({ openedAt: 1000, openEnded: true }, 600_000), Infinity)
})

test('a question whose text is __proto__ keeps its answer as its own key', () => {
  const odd = { question: '__proto__', header: '', multiSelect: false, options: [{ label: 'p', description: '' }] }
  const answers = answersFrom([odd, color], { __proto__: null, ['__proto__']: { chosen: ['p'], other: '' }, '¿Qué color?': { chosen: ['Rojo'], other: '' } })
  assert.deepEqual(Object.keys(answers).sort(), ['__proto__', '¿Qué color?'])
  assert.equal(Object.getOwnPropertyDescriptor(answers, '__proto__').value, 'p')
  assert.equal(JSON.stringify(answers), '{"__proto__":"p","¿Qué color?":"Rojo"}')
})
