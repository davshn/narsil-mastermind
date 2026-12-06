import { test } from 'node:test'
import assert from 'node:assert/strict'

import { createReplier } from '../renderer/reply.js'

// A chat as the hub serves it: oldest first, each entry with its time.
const chat = (...entries) => entries.map((entry, index) => ({ at: index + 1, ...entry }))
const free = { shown: 's1', isMuted: false, isHeld: false }

test('once the answer to a message you dictated is read, the microphone opens once for your reply', () => {
  const replier = createReplier()
  replier.dictated('s1', 'haz los tests ')
  replier.answered('s1', chat({ from: 'you', text: 'haz los tests' }, { from: 'claude', text: 'Hecho.' }))
  assert.equal(replier.idle(free), true)
  assert.equal(replier.idle(free), false)
})

test('not after the answer to a message you typed, in the window or in Claude', () => {
  const replier = createReplier()
  replier.answered('s1', chat({ from: 'you', text: 'escrito' }, { from: 'claude', text: 'Vale.' }))
  assert.equal(replier.idle(free), false)
  replier.dictated('s1', 'dictado')
  replier.answered('s1', chat({ from: 'you', text: 'dictado' }, { from: 'claude', text: 'Uno.' }, { from: 'you', text: 'otro escrito' }, { from: 'claude', text: 'Dos.' }))
  assert.equal(replier.idle(free), false)
})

test('not while muted, while «Confirmo» or an answer is awaited, or once another session is shown', () => {
  const replier = createReplier()
  const dictatedAnswer = () => {
    replier.dictated('s1', 'sigue')
    replier.answered('s1', chat({ from: 'you', text: 'sigue' }, { from: 'claude', text: 'Sigo.' }))
  }
  dictatedAnswer()
  assert.equal(replier.idle({ ...free, isMuted: true }), false)
  dictatedAnswer()
  assert.equal(replier.idle({ ...free, isHeld: true }), false)
  dictatedAnswer()
  assert.equal(replier.idle({ ...free, shown: 's2' }), false)
  dictatedAnswer()
  replier.drop()
  assert.equal(replier.idle(free), false)
})

test('a dictation to one session does not count for another', () => {
  const replier = createReplier()
  replier.dictated('s2', 'sigue')
  replier.answered('s1', chat({ from: 'you', text: 'sigue' }, { from: 'claude', text: 'Sigo.' }))
  assert.equal(replier.idle(free), false)
})

test('a question with reply buttons opens the microphone for your answer, even after a message you typed', () => {
  const replier = createReplier()
  replier.answered('s1', chat({ from: 'you', text: 'escrito' }, { from: 'claude', text: '¿Hago push?' }), { isAsked: true })
  assert.equal(replier.idle(free), true)
  replier.answered('s1', chat({ from: 'you', text: 'escrito' }, { from: 'claude', text: 'Hecho.' }), { isAsked: false })
  assert.equal(replier.idle(free), false)
})
