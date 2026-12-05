// Choosing a session's model and effort from Narsil, at the center of the map.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { EFFORTS, MODELS, choiceFrom, effortName, modelName, nowRunning, picked } from '../renderer/tune.js'

test('the models to choose: the session\'s own, then Opus, Sonnet, Haiku, Fable and Mythos', () => {
  assert.deepEqual(
    MODELS.map(model => model.name),
    ["El de la sesión", 'Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5', 'Fable 5.2', 'Mythos 5.2'],
  )
  assert.equal(MODELS.find(model => model.name === 'Mythos 5.2').id, 'claude-mythos-5-2')
  assert.deepEqual(
    EFFORTS.map(effort => [effort.id, effort.name]),
    [['', 'El de la sesión'], ['low', 'Bajo'], ['medium', 'Medio'], ['high', 'Alto'], ['xhigh', 'Muy alto'], ['max', 'Máximo']],
  )
})

test('a model and an effort read by their names; one not listed reads as it comes', () => {
  assert.equal(modelName('claude-opus-5-5'), 'Opus 5.5')
  assert.equal(modelName('claude-opus-5-5[1m]'), 'Opus 5.5')
  assert.equal(modelName('claude-opus-4-8'), 'claude-opus-4-8')
  assert.equal(effortName('xhigh'), 'muy alto')
  assert.equal(effortName('turbo'), 'turbo')
})

test('what the session runs on now, as the panel says it', () => {
  assert.equal(nowRunning({ model: 'claude-opus-5-5', effort: 'high' }), 'Ahora usa Opus 5.5 con esfuerzo alto.')
  assert.equal(nowRunning({ model: 'claude-haiku-5-5' }), 'Ahora usa Haiku 5.5.')
  assert.equal(nowRunning({}), 'Todavía no sé qué modelo usa: lo sabré en su próxima respuesta.')
})

test('the selectors start on what the window chose for the session, else on its own', () => {
  assert.deepEqual(picked({ choice: { model: 'claude-mythos-5-2', effort: 'max' } }), { model: 'claude-mythos-5-2', effort: 'max' })
  assert.deepEqual(picked({ choice: { effort: 'low' } }), { model: '', effort: 'low' })
  assert.deepEqual(picked({}), { model: '', effort: '' })
  // A choice the list does not hold shows as the session's own.
  assert.deepEqual(picked({ choice: { model: 'claude-opus-4-8' } }), { model: '', effort: '' })
})

test('what is sent: each selector as a value, or null for the session\'s own; and what the note says', () => {
  assert.deepEqual(choiceFrom('claude-mythos-5-2', 'max'), {
    choice: { model: 'claude-mythos-5-2', effort: 'max' },
    said: 'Desde su próxima respuesta usa Mythos 5.2 con esfuerzo máximo.',
  })
  assert.deepEqual(choiceFrom('', 'low'), { choice: { model: null, effort: 'low' }, said: 'Desde su próxima respuesta usa su propio modelo con esfuerzo bajo.' })
  assert.deepEqual(choiceFrom('', ''), { choice: { model: null, effort: null }, said: 'Desde su próxima respuesta vuelve a su propio modelo y esfuerzo.' })
  assert.deepEqual(choiceFrom('claude-sonnet-5-5', ''), { choice: { model: 'claude-sonnet-5-5', effort: null }, said: 'Desde su próxima respuesta usa Sonnet 5.5 con su propio esfuerzo.' })
})
