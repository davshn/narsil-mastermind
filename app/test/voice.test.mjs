import { test } from 'node:test'
import assert from 'node:assert/strict'

import controller from '../voice/controller.cjs'

const { createVoice } = controller

const KEY = 'AIzaFakeKeyForTests_0123456789abcdef'
const tick = () => new Promise(resolve => setImmediate(resolve))

// The voice controller with a fake ear, a fake Gemini and a clock the test moves.
function setup({ key = KEY, chimeMs = 0 } = {}) {
  let clock = 1_000
  const ear = { started: 0, stopped: 0, streams: [] }
  ear.start = () => ear.started++
  ear.stop = () => ear.stopped++
  ear.stream = isOn => ear.streams.push(isOn)
  const published = []
  const opens = []
  const traced = []
  const voice = createVoice({
    ear,
    readKey: () => key,
    publish: event => published.push(event),
    now: () => clock,
    trace: line => traced.push(line),
    chimeMs,
    openDictation: options => {
      const open = { options, audio: [], closed: false, ended: false }
      open.handle = {
        audio: data => open.audio.push(data),
        end: () => {
          open.ended = true
          return new Promise(resolve => (open.finish = resolve))
        },
        close: () => (open.closed = true),
      }
      opens.push(open)
      return new Promise((resolve, reject) => {
        open.accept = () => resolve(open.handle)
        open.refuse = error => reject(error)
      })
    },
  })
  const at = ms => (clock += ms)
  // One of the ear's ~200 ms ticks, after moving the clock.
  const talk = (isTalking, ms = 200) => {
    at(ms)
    voice.hear({ type: 'voice', talking: isTalking })
  }
  const last = type => published.filter(event => event.type === type).at(-1)
  // "Narsil" said on purpose: a silence, a short burst of voice, and the recognizer sure of it.
  const narsil = (confidence = 'High') => {
    for (let i = 0; i < 4; i++) talk(false)
    for (let i = 0; i < 3; i++) talk(true)
    talk(false)
    voice.hear({ type: 'heard', word: 'wake', confidence })
  }
  return { voice, ear, published, opens, traced, at, talk, last, narsil }
}

async function dictating(context) {
  context.voice.start()
  context.voice.hear({ type: 'ready', language: 'es-MX' })
  context.narsil()
  context.opens[0].accept()
  await tick()
}

test('the window starts the ear, and says when it listens', () => {
  const { voice, ear, last } = setup()
  voice.start()
  assert.equal(ear.started, 1)
  assert.deepEqual(last('state'), { type: 'state', ear: 'starting', dictation: 'idle' })
  voice.hear({ type: 'ready', language: 'es-MX' })
  assert.deepEqual(last('state'), { type: 'state', ear: 'ready', language: 'es-MX', dictation: 'idle' })
  assert.deepEqual(voice.state(), { type: 'state', ear: 'ready', language: 'es-MX', dictation: 'idle' })
})

test('Narsil opens a dictation: the audio is kept from then, sent once Gemini is open, and the words shown', async () => {
  const context = setup()
  const { voice, narsil, ear, opens, last, published } = context
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  narsil()
  assert.deepEqual(ear.streams, [true])
  assert.equal(last('state').dictation, 'connecting')
  assert.equal(opens[0].options.key, KEY)
  // The ear's language, so Gemini transcribes in it.
  assert.equal(opens[0].options.language, 'es-MX')
  voice.hear({ type: 'audio', data: 'AAAA' })
  voice.hear({ type: 'audio', data: 'BBBB' })
  assert.deepEqual(opens[0].audio, [])

  opens[0].accept()
  await tick()
  assert.deepEqual(opens[0].audio, ['AAAA', 'BBBB'])
  assert.equal(last('state').dictation, 'listening')
  voice.hear({ type: 'audio', data: 'CCCC' })
  assert.deepEqual(opens[0].audio, ['AAAA', 'BBBB', 'CCCC'])
  opens[0].options.onText('revisa el build')
  assert.deepEqual(last('text'), { type: 'text', text: 'revisa el build' })
  assert.equal(published.some(event => JSON.stringify(event).includes(KEY)), false)
})

test('the page chimes as the microphone opens: what the microphone hears meanwhile is neither sent nor taken for speech', async () => {
  const context = setup({ chimeMs: 400 })
  const { voice, ear, opens, talk, last } = context
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  context.narsil()
  voice.hear({ type: 'audio', data: 'CHIME' })
  // The chime is loud: the ear takes it for talk.
  talk(true)
  opens[0].accept()
  await tick()
  assert.deepEqual(opens[0].audio, [])
  talk(false, 200)
  voice.hear({ type: 'audio', data: 'AAAA' })
  assert.deepEqual(opens[0].audio, ['AAAA'])
  // Nobody spoke yet, so the silence that follows does not end the dictation.
  for (let i = 0; i < 10; i++) talk(false)
  assert.equal(opens[0].ended, false)
  assert.deepEqual(ear.streams, [true])
  assert.equal(last('state').dictation, 'listening')
})

test('about 2 s of silence after speaking ends the dictation and gives its text', async () => {
  const context = setup()
  const { ear, opens, talk, last } = context
  await dictating(context)
  talk(false)
  talk(true)
  talk(true)
  talk(false, 1200)
  assert.equal(opens[0].ended, false)
  talk(false, 800)
  assert.equal(opens[0].ended, true)
  assert.deepEqual(ear.streams, [true, false])
  assert.equal(last('state').dictation, 'finishing')
  opens[0].finish({ text: 'revisa el build' })
  await tick()
  assert.deepEqual(last('done'), { type: 'done', text: 'revisa el build' })
  assert.equal(last('state').dictation, 'idle')
})

test('a pause where the words so far hang («Quiero que») waits 4 s before ending the dictation', async () => {
  const context = setup()
  const { opens, talk } = context
  await dictating(context)
  talk(true)
  opens[0].options.onText('Quiero que')
  talk(false, 3800)
  assert.equal(opens[0].ended, false)
  // You go on: the next pause, after a whole sentence, ends it at 2 s.
  talk(true)
  opens[0].options.onText('Quiero que le bajemos un poco.')
  talk(false, 2000)
  assert.equal(opens[0].ended, true)
})

test('a pause after words that hang still ends the dictation at 4 s', async () => {
  const context = setup()
  const { opens, talk } = context
  await dictating(context)
  talk(true)
  opens[0].options.onText('revisa la rama de,')
  talk(false, 3800)
  assert.equal(opens[0].ended, false)
  talk(false, 200)
  assert.equal(opens[0].ended, true)
})

test('words hang when they end in a joining word, an article or a comma; a sentence mark ends them', () => {
  const { looksUnfinished } = controller
  for (const text of ['Quiero que', 'revisa la rama y', 'abre el', 'Mergea la de', 'para', 'Quiero que,', 'Hazlo así,', 'y entonces…', 'mira esto:', 'PARA']) {
    assert.equal(looksUnfinished(text), true, text)
  }
  for (const text of ['Quiero que lo hagas.', '¿Qué?', 'revisa el build', 'mergea la rama', '', undefined, 'sí']) {
    assert.equal(looksUnfinished(text), false, String(text))
  }
})

test('silence before any speech waits, then gives up without sending anything', async () => {
  const context = setup()
  const { opens, talk, last, published } = context
  await dictating(context)
  for (let i = 0; i < 49; i++) talk(false)
  assert.equal(opens[0].closed, false)
  talk(false)
  assert.equal(opens[0].closed, true)
  assert.equal(opens[0].ended, false)
  assert.deepEqual(last('error'), { type: 'error', reason: 'no-speech' })
  assert.equal(last('state').dictation, 'idle')
  assert.equal(published.some(event => event.type === 'done'), false)
})

test('a reply opens a dictation; 5 s with nothing said closes it, with nothing sent', async () => {
  const { voice, opens, talk, last, published } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  voice.dictate({ reply: true })
  assert.equal(opens.length, 1)
  opens[0].accept()
  await tick()
  for (let i = 0; i < 24; i++) talk(false)
  assert.equal(opens[0].closed, false)
  assert.equal(last('state').dictation, 'listening')
  talk(false)
  assert.equal(opens[0].closed, true)
  assert.equal(opens[0].ended, false)
  assert.deepEqual(last('error'), { type: 'error', reason: 'no-reply' })
  assert.equal(last('state').dictation, 'idle')
  assert.equal(published.some(event => event.type === 'done'), false)
})

test('a reply that is said is a dictation like any other: its silence ends it and gives the text', async () => {
  const { voice, opens, talk, last } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  voice.dictate({ reply: true })
  opens[0].accept()
  await tick()
  for (let i = 0; i < 20; i++) talk(false)
  talk(true)
  for (let i = 0; i < 9; i++) talk(false)
  assert.equal(opens[0].ended, false)
  talk(false)
  assert.equal(opens[0].ended, true)
  opens[0].finish({ text: 'sí, sigue' })
  await tick()
  assert.deepEqual(last('done'), { type: 'done', text: 'sí, sigue' })
})

test('a reply never ends a dictation going on, and opens nothing, quietly, without the ear or the key', async () => {
  const context = setup()
  const { voice, opens, published } = context
  voice.start()
  voice.dictate({ reply: true })
  assert.equal(opens.length, 0)
  await dictating({ ...context, voice: { ...voice, start: () => {} } })
  voice.dictate({ reply: true })
  assert.equal(opens.length, 1)
  assert.equal(opens[0].ended, false)
  const keyless = setup({ key: '' })
  keyless.voice.start()
  keyless.voice.hear({ type: 'ready', language: 'es-MX' })
  keyless.voice.dictate({ reply: true })
  assert.equal(keyless.opens.length, 0)
  assert.equal([...published, ...keyless.published].some(event => event.type === 'error'), false)
})

test('a dictation is capped at a minute', async () => {
  const context = setup()
  const { opens, talk } = context
  await dictating(context)
  for (let i = 0; i < 299; i++) talk(true)
  assert.equal(opens[0].ended, false)
  talk(true)
  assert.equal(opens[0].ended, true)
})

test('the microphone button starts a dictation, and pressed again ends it now', async () => {
  const { voice, ear, opens, last } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  voice.dictate()
  assert.equal(opens.length, 1)
  opens[0].accept()
  await tick()
  voice.dictate()
  assert.equal(opens[0].ended, true)
  assert.deepEqual(ear.streams, [true, false])
  opens[0].finish({ text: '' })
  await tick()
  assert.deepEqual(last('error'), { type: 'error', reason: 'empty' })
})

test('silence reached while Gemini still opens ends the dictation as soon as it is open', async () => {
  const { voice, narsil, opens, talk } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  narsil()
  talk(true)
  talk(false, 2100)
  assert.equal(opens[0].ended, false)
  voice.hear({ type: 'audio', data: 'AAAA' })
  opens[0].accept()
  await tick()
  assert.deepEqual(opens[0].audio, ['AAAA'])
  assert.equal(opens[0].ended, true)
})

test('Confirmo is passed on, but not while dictating, and Narsil is ignored while dictating', async () => {
  const context = setup()
  const { voice, narsil, opens, published } = context
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  voice.hear({ type: 'heard', word: 'confirm', confidence: 'High' })
  assert.deepEqual(published.at(-1), { type: 'confirm', confidence: 'High', isolated: false })
  narsil()
  opens[0].accept()
  await tick()
  const before = published.length
  voice.hear({ type: 'heard', word: 'confirm' })
  voice.hear({ type: 'heard', word: 'wake' })
  assert.equal(published.length, before)
  assert.equal(opens.length, 1)
})

test('Confirmo carries how sure the recognizer was; anything else it calls Low', () => {
  const { voice, published } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  for (const confidence of ['High', 'Medium', 'Low', 'Rejected', 'Sure', undefined]) voice.hear({ type: 'heard', word: 'confirm', confidence })
  assert.deepEqual(
    published.filter(event => event.type === 'confirm').map(event => event.confidence),
    ['High', 'Medium', 'Low', 'Rejected', 'Low', 'Low'],
  )
})

test('without a key, Narsil says so and nothing leaves the computer', () => {
  const { voice, narsil, ear, opens, last } = setup({ key: null })
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  narsil()
  assert.deepEqual(ear.streams, [])
  assert.equal(opens.length, 0)
  assert.deepEqual(last('error'), { type: 'error', reason: 'no-key' })
})

test('Gemini refusing the connection is an error with its reason, and the audio stops', async () => {
  const { voice, narsil, ear, opens, last } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  narsil()
  opens[0].refuse(Object.assign(new Error('API key not valid.'), { reason: 'closed' }))
  await tick()
  assert.deepEqual(ear.streams, [true, false])
  assert.deepEqual(last('error'), { type: 'error', reason: 'closed', message: 'API key not valid.' })
  assert.equal(last('state').dictation, 'idle')
})

test('a connection dropped mid-dictation ends it with the words so far', async () => {
  const context = setup()
  const { opens, last } = context
  await dictating(context)
  opens[0].options.onDrop('Internal error')
  assert.equal(opens[0].ended, true)
  opens[0].finish({ text: 'a medias', reason: 'Internal error' })
  await tick()
  assert.deepEqual(last('done'), { type: 'done', text: 'a medias' })
})

test('the ear going down ends a dictation; an ear that is unavailable says why and refuses one', async () => {
  const context = setup()
  const { voice, opens, last } = context
  await dictating(context)
  voice.hear({ type: 'down' })
  assert.equal(opens[0].ended, true)
  assert.equal(last('state').ear, 'starting')
  voice.hear({ type: 'unavailable', reason: 'no-language' })
  assert.deepEqual(last('state'), { type: 'state', ear: 'unavailable', reason: 'no-language', dictation: 'finishing' })
  voice.dictate()
  assert.deepEqual(last('error'), { type: 'error', reason: 'no-ear' })
})

test('closing the window stops the ear and drops a dictation', async () => {
  const context = setup()
  const { voice, ear, opens } = context
  await dictating(context)
  voice.stop()
  assert.equal(ear.stopped, 1)
  assert.equal(opens[0].closed, true)
})

test('Confirmo is isolated only as a short burst of voice after a silence, as a word said on purpose', () => {
  const context = setup()
  const { voice, talk, last } = context
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  const confirmo = () => {
    voice.hear({ type: 'heard', word: 'confirm', confidence: 'High' })
    return last('confirm').isolated
  }
  // No voice at all: the recognizer matched what the ear did not hear as speech.
  for (let i = 0; i < 5; i++) talk(false)
  assert.equal(confirmo(), false)
  // A word: about 0.6 s of voice after a silence, heard shortly after.
  for (let i = 0; i < 3; i++) talk(true)
  for (let i = 0; i < 2; i++) talk(false)
  assert.equal(confirmo(), true)
  // Long ago: the burst ended more than 2.5 s before.
  for (let i = 0; i < 14; i++) talk(false)
  assert.equal(confirmo(), false)
  // Background talk: three seconds of voice.
  for (let i = 0; i < 15; i++) talk(true)
  talk(false)
  assert.equal(confirmo(), false)
  // A short burst right after other talk, with no silence before it.
  for (let i = 0; i < 6; i++) talk(false)
  for (let i = 0; i < 8; i++) talk(true)
  talk(false)
  for (let i = 0; i < 3; i++) talk(true)
  talk(false)
  assert.equal(confirmo(), false)
})

test('Narsil opens a dictation only as a word said on purpose: on its own and clearly heard', () => {
  const { voice, opens, talk, narsil } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  // Inside talk from a video or people nearby: no silence before it.
  for (let i = 0; i < 15; i++) talk(true)
  voice.hear({ type: 'heard', word: 'wake', confidence: 'High' })
  assert.equal(opens.length, 0)
  // A short burst right after other talk.
  talk(false)
  for (let i = 0; i < 3; i++) talk(true)
  voice.hear({ type: 'heard', word: 'wake', confidence: 'High' })
  assert.equal(opens.length, 0)
  // On its own, but the recognizer rejected it or said nothing of how sure it was.
  narsil('Rejected')
  assert.equal(opens.length, 0)
  narsil(null)
  assert.equal(opens.length, 0)
  // On its own, even when the recognizer was not very sure (Low): your voice is not always clear to it.
  narsil('Low')
  assert.equal(opens.length, 1)
})

test('Narsil is looser than Confirmo: up to 3 s of voice, heard up to 3 s after, when heard at Medium', () => {
  const { voice, opens, talk, last } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  // «Narsil, tengo…»: 2.6 s of voice after a silence, heard 0.4 s after it ended.
  for (let i = 0; i < 4; i++) talk(false)
  for (let i = 0; i < 13; i++) talk(true)
  for (let i = 0; i < 2; i++) talk(false)
  voice.hear({ type: 'heard', word: 'confirm', confidence: 'High' })
  // The same burst is too long for Confirmo.
  assert.equal(last('confirm').isolated, false)
  voice.hear({ type: 'heard', word: 'wake', confidence: 'Medium' })
  assert.equal(opens.length, 1)
})

test('Narsil heard at Low keeps the strict rules: at most 2 s of voice after at least 0.6 s of silence', () => {
  const { voice, opens, talk, traced } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  // 2.6 s of voice after a silence: talk in a video, not a word.
  for (let i = 0; i < 4; i++) talk(false)
  for (let i = 0; i < 13; i++) talk(true)
  for (let i = 0; i < 2; i++) talk(false)
  voice.hear({ type: 'heard', word: 'wake', confidence: 'Low' })
  assert.equal(opens.length, 0)
  // A short burst after only 0.4 s of silence: a pause between someone's words.
  for (let i = 0; i < 5; i++) talk(true)
  for (let i = 0; i < 2; i++) talk(false)
  for (let i = 0; i < 3; i++) talk(true)
  talk(false)
  voice.hear({ type: 'heard', word: 'wake', confidence: 'Low' })
  assert.equal(opens.length, 0)
  assert.deepEqual(traced, ['wake refused: not said on its own', 'wake refused: not said on its own'])
  // A short burst after a long silence: said on purpose.
  for (let i = 0; i < 4; i++) talk(false)
  for (let i = 0; i < 3; i++) talk(true)
  talk(false)
  voice.hear({ type: 'heard', word: 'wake', confidence: 'Low' })
  assert.equal(opens.length, 1)
})

test('Narsil heard at Low opens a dictation only with a score of at least 0.1: a video scores near zero', () => {
  const { voice, opens, talk, traced } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  const said = (confidence, score) => {
    for (let i = 0; i < 4; i++) talk(false)
    for (let i = 0; i < 3; i++) talk(true)
    talk(false)
    voice.hear({ type: 'heard', word: 'wake', confidence, raw: score })
  }
  said('Low', 0.05)
  said('Low', 0)
  assert.equal(opens.length, 0)
  assert.deepEqual(traced, ['wake refused: not sure enough (Low, 0.05)', 'wake refused: not sure enough (Low, 0)'])
  said('Low', 0.11)
  assert.equal(opens.length, 1)
})

test('Narsil heard at Medium opens a dictation whatever its score', () => {
  const { voice, opens, talk } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  for (let i = 0; i < 4; i++) talk(false)
  for (let i = 0; i < 3; i++) talk(true)
  talk(false)
  voice.hear({ type: 'heard', word: 'wake', confidence: 'Medium', raw: 0.05 })
  assert.equal(opens.length, 1)
})

test('Narsil heard 3 s after its burst ended, or after 3.2 s of voice, opens nothing', () => {
  const { voice, opens, talk } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  for (let i = 0; i < 4; i++) talk(false)
  for (let i = 0; i < 3; i++) talk(true)
  for (let i = 0; i < 16; i++) talk(false)
  voice.hear({ type: 'heard', word: 'wake', confidence: 'High' })
  assert.equal(opens.length, 0)
  for (let i = 0; i < 16; i++) talk(true)
  talk(false)
  voice.hear({ type: 'heard', word: 'wake', confidence: 'High' })
  assert.equal(opens.length, 0)
})

test('while the window reads a text that says Narsil, and 3 s after, Narsil opens nothing, so its own voice does not; Confirmo still counts', () => {
  const { voice, opens, at, last, narsil } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  voice.speaking(true)
  voice.saying('Narsil Mastermind terminó.')
  narsil()
  assert.equal(opens.length, 0)
  voice.hear({ type: 'heard', word: 'confirm', confidence: 'High' })
  assert.equal(last('confirm').confidence, 'High')
  voice.speaking(false)
  narsil()
  assert.equal(opens.length, 0)
  at(3_000)
  narsil()
  assert.equal(opens.length, 1)
})

test('muting stops the ear and drops a dictation; nothing heard meanwhile counts, until unmuted', async () => {
  const context = setup()
  const { voice, ear, opens, published, last, narsil } = context
  await dictating(context)
  voice.mute(true)
  assert.equal(ear.stopped, 1)
  assert.equal(opens[0].closed, true)
  assert.deepEqual(last('state'), { type: 'state', ear: 'muted', dictation: 'idle' })
  voice.hear({ type: 'down' })
  voice.hear({ type: 'ready', language: 'es-MX' })
  narsil()
  voice.hear({ type: 'heard', word: 'confirm', confidence: 'High' })
  voice.dictate({ reply: true })
  assert.equal(opens.length, 1)
  assert.equal(published.filter(event => event.type === 'confirm').length, 0)
  assert.deepEqual(voice.state(), { type: 'state', ear: 'muted', dictation: 'idle' })
  voice.mute(true)
  assert.equal(ear.stopped, 1)

  voice.mute(false)
  assert.equal(ear.started, 2)
  assert.deepEqual(last('state'), { type: 'state', ear: 'starting', dictation: 'idle' })
  voice.hear({ type: 'ready', language: 'es-MX' })
  assert.equal(voice.state().ear, 'ready')
  voice.mute(false)
  assert.equal(ear.started, 2)
})

test('a window that opens muted never starts the ear', () => {
  const { voice, ear, last } = setup()
  voice.mute(true)
  assert.equal(ear.started, 0)
  assert.deepEqual(last('state'), { type: 'state', ear: 'muted', dictation: 'idle' })
})

test('while the window reads a text without Narsil, Narsil said over it opens a dictation, with no silence before it', () => {
  const { voice, opens, talk } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  voice.speaking(true)
  voice.saying('pet terminó. Listo.')
  // The window's voice reaches the microphone: no silence before the word.
  for (let i = 0; i < 10; i++) talk(true)
  voice.hear({ type: 'heard', word: 'wake', confidence: 'Low' })
  assert.equal(opens.length, 1)
})

test('what the window reads says Narsil however it is written: Narcil, «Nar sil», with an accent', () => {
  for (const text of ['Narcil terminó.', 'Le dije a nar sil que siga.', 'NÁRSIL tiene un error.']) {
    const { voice, opens, narsil } = setup()
    voice.start()
    voice.hear({ type: 'ready', language: 'es-MX' })
    voice.speaking(true)
    voice.saying(text)
    narsil()
    assert.equal(opens.length, 0, text)
  }
})

test('Narsil heard at High or Medium takes 0.3 s of silence before it; Confirmo still wants 0.6 s', () => {
  const { voice, opens, talk, last } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  for (let i = 0; i < 5; i++) talk(true)
  for (let i = 0; i < 2; i++) talk(false)
  for (let i = 0; i < 3; i++) talk(true)
  talk(false)
  voice.hear({ type: 'heard', word: 'confirm', confidence: 'High' })
  assert.equal(last('confirm').isolated, false)
  voice.hear({ type: 'heard', word: 'wake', confidence: 'Medium' })
  assert.equal(opens.length, 1)
})

test('each Narsil heard is traced with what the window did with it', () => {
  const { voice, traced, talk, narsil } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  narsil('Rejected')
  for (let i = 0; i < 15; i++) talk(true)
  voice.hear({ type: 'heard', word: 'wake', confidence: 'Low' })
  voice.speaking(true)
  voice.saying('Narsil terminó.')
  narsil()
  voice.speaking(false)
  for (let i = 0; i < 20; i++) talk(false)
  narsil('Low')
  narsil()
  assert.deepEqual(traced, [
    'wake refused: not sure enough (Rejected)',
    'wake refused: not said on its own',
    'wake refused: the window is saying it',
    'wake taken',
    'wake refused: a dictation is going on',
  ])
})

test('only the piece that says Narsil, and 3 s after it, keeps Narsil from opening a dictation', () => {
  const { voice, opens, at, narsil } = setup()
  voice.start()
  voice.hear({ type: 'ready', language: 'es-MX' })
  voice.speaking(true)
  voice.saying('Narsil Mastermind necesita una decisión.')
  narsil()
  assert.equal(opens.length, 0)
  // The next piece does not say it: its first 3 s are still the recognizer's delay on the last one.
  voice.saying('¿Apruebas el plan?')
  narsil()
  assert.equal(opens.length, 0)
  at(3_000)
  narsil()
  assert.equal(opens.length, 1)
})
