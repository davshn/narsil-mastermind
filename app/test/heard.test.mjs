// Telling you a dictation was heard: «Recibido, arranco.» when the session takes it, «Se lo paso…» while it is busy.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { QUEUED, STARTED, createHeard } from '../renderer/heard.js'

const you = (text, at) => ({ from: 'you', text, at })
const claude = (text, at) => ({ from: 'claude', text, at })

test('a dictation to an idle session is announced once, when it shows in its chat as yours', () => {
  let clock = 10_000
  const heard = createHeard({ now: () => clock })
  assert.equal(heard.sent('local_a', ' revisa el README ', 'idle'), undefined)
  // Not taken yet: an older message of yours with the same words does not count.
  assert.equal(heard.chat('local_a', [you('revisa el README', 1_000)]), undefined)
  clock = 15_000
  const taken = [you('revisa el README', 1_000), claude('Listo.', 2_000), you('revisa el README', 14_000)]
  assert.equal(heard.chat('local_a', taken), STARTED)
  assert.equal(heard.chat('local_a', taken), undefined)
})

test('sent while the session works or waits on you, it says it is queued, and announces the start later', () => {
  const heard = createHeard({ now: () => 5_000 })
  assert.equal(heard.sent('local_a', 'sigue', 'working'), QUEUED)
  assert.equal(heard.sent('local_b', 'sigue', 'waiting'), QUEUED)
  assert.equal(heard.sent('local_c', 'sigue', 'done'), undefined)
  assert.equal(heard.chat('local_a', [you('sigue', 9_000)]), STARTED)
})

test('each session hears about its own dictations only; a second dictation is announced on its own', () => {
  const heard = createHeard({ now: () => 5_000 })
  heard.sent('local_a', 'uno', 'idle')
  heard.sent('local_a', 'dos', 'working')
  assert.equal(heard.chat('local_b', [you('uno', 6_000)]), undefined)
  assert.equal(heard.chat('local_a', [you('uno', 6_000)]), STARTED)
  assert.equal(heard.chat('local_a', [you('uno', 6_000)]), undefined)
  assert.equal(heard.chat('local_a', [you('uno', 6_000), you('dos', 8_000)]), STARTED)
})

test('a dictation never taken is forgotten after half an hour', () => {
  let clock = 0
  const heard = createHeard({ now: () => clock })
  heard.sent('local_a', 'vieja', 'idle')
  clock = 31 * 60_000
  heard.sent('local_a', 'nueva', 'idle')
  assert.equal(heard.chat('local_a', [you('vieja', 0)]), undefined)
  assert.equal(heard.chat('local_a', [you('nueva', clock)]), STARTED)
})
