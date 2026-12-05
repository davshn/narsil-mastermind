import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import gemini from '../voice/gemini.cjs'

const { openDictation, readGeminiKey, ENDPOINT, MODEL } = gemini

const KEY = 'AIzaFakeKeyForTests_0123456789abcdef'

// Gemini Live's socket, played by the test: it records what is sent and
// answers when told to.
class FakeSocket extends EventTarget {
  static last
  constructor(url) {
    super()
    this.url = url
    this.readyState = 0
    this.sent = []
    this.closed = false
    FakeSocket.last = this
    queueMicrotask(() => {
      this.readyState = 1
      this.dispatchEvent(new Event('open'))
    })
  }
  send(data) {
    this.sent.push(JSON.parse(data))
  }
  close() {
    if (this.closed) return
    this.closed = true
    this.readyState = 3
    this.dispatchEvent(Object.assign(new Event('close'), { code: 1000, reason: '' }))
  }
  answer(value) {
    this.dispatchEvent(Object.assign(new Event('message'), { data: typeof value === 'string' ? value : JSON.stringify(value) }))
  }
  answerBinary(value) {
    this.dispatchEvent(Object.assign(new Event('message'), { data: new TextEncoder().encode(JSON.stringify(value)).buffer }))
  }
  drop(code, reason) {
    this.closed = true
    this.readyState = 3
    this.dispatchEvent(Object.assign(new Event('close'), { code, reason }))
  }
}

const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms))

async function opened(options = {}) {
  const texts = []
  const drops = []
  const pending = openDictation({ key: KEY, WebSocket: FakeSocket, onText: text => texts.push(text), onDrop: reason => drops.push(reason), ...options })
  await tick()
  const socket = FakeSocket.last
  socket.answer({ setupComplete: {} })
  const dictation = await pending
  return { dictation, socket, texts, drops }
}

test('opens Gemini Live with the key, asks for the transcription only, and starts the activity once set up', async () => {
  const { socket } = await opened()
  assert.equal(socket.url, `${ENDPOINT}?key=${KEY}`)
  assert.deepEqual(socket.sent[0], {
    setup: {
      model: `models/${MODEL}`,
      generationConfig: { responseModalities: ['TEXT'] },
      inputAudioTranscription: {},
      realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
    },
  })
  assert.deepEqual(socket.sent[1], { realtimeInput: { activityStart: {} } })
  assert.equal(socket.binaryType, 'arraybuffer')
})

test('gives Gemini the language and the words to expect when there are some', async () => {
  const { socket } = await opened({ languageCodes: ['es-419'], vocabulary: ['Narsil', 'mergear'] })
  assert.deepEqual(socket.sent[0].setup.inputAudioTranscription, { languageCodes: ['es-419'], customVocabulary: ['Narsil', 'mergear'] })
  const bare = await opened({ vocabulary: [] })
  assert.deepEqual(bare.socket.sent[0].setup.inputAudioTranscription, {})
})

test('sends the audio as 16 kHz PCM and gathers the words as they come', async () => {
  const { dictation, socket, texts } = await opened()
  dictation.audio('AAAA')
  assert.deepEqual(socket.sent.at(-1), { realtimeInput: { audio: { data: 'AAAA', mimeType: 'audio/pcm;rate=16000' } } })
  socket.answer({ serverContent: { inputTranscription: { text: 'Hola,' } } })
  socket.answerBinary({ serverContent: { inputTranscription: { text: ' revisa   el' } } })
  socket.answer({ serverContent: { inputTranscription: { text: ' build' } } })
  socket.answer({ serverContent: { modelTurn: { parts: [{ text: 'ignored answer' }] } } })
  socket.answer('not json')
  assert.deepEqual(texts, ['Hola,', 'Hola, revisa el', 'Hola, revisa el build'])

  const ending = dictation.end()
  assert.deepEqual(socket.sent.at(-1), { realtimeInput: { activityEnd: {} } })
  socket.answer({ serverContent: { inputTranscription: { text: '.' } } })
  socket.answer({ serverContent: { turnComplete: true } })
  assert.deepEqual(await ending, { text: 'Hola, revisa el build.' })
  assert.equal(socket.closed, true)
  dictation.audio('BBBB')
  assert.equal(socket.sent.at(-1).realtimeInput.activityEnd !== undefined, true)
})

test('an end that never completes settles with the words so far', async () => {
  const { dictation, socket } = await opened({ settleMs: 10 })
  socket.answer({ serverContent: { inputTranscription: { text: 'casi listo' } } })
  assert.deepEqual(await dictation.end(), { text: 'casi listo' })
  assert.equal(socket.closed, true)
})

test('a refused key is a failure with the server reason, never the key', async () => {
  const pending = openDictation({ key: KEY, WebSocket: FakeSocket })
  await tick()
  FakeSocket.last.drop(1008, `API key not valid: ${KEY}. Please pass a valid API key.`)
  await assert.rejects(pending, error => {
    assert.equal(error.reason, 'closed')
    assert.equal(error.message.includes(KEY), false)
    assert.match(error.message, /API key not valid/)
    return true
  })
})

test('a setup that never answers fails and closes', async () => {
  const pending = openDictation({ key: KEY, WebSocket: FakeSocket, setupMs: 10 })
  await tick()
  const socket = FakeSocket.last
  await assert.rejects(pending, error => error.reason === 'timeout')
  assert.equal(socket.closed, true)
})

test('a socket that cannot be made fails as a connection error', async () => {
  class Broken {
    constructor() {
      throw new Error(`bad url ${KEY}`)
    }
  }
  await assert.rejects(openDictation({ key: KEY, WebSocket: Broken }), error => error.reason === 'connect' && !error.message.includes(KEY))
})

test('a dropped connection says so, and its end gives the words so far with the reason', async () => {
  const { dictation, socket, drops } = await opened()
  socket.answer({ serverContent: { inputTranscription: { text: 'a medias' } } })
  socket.drop(1011, 'Internal error')
  assert.deepEqual(drops, ['Internal error'])
  assert.deepEqual(await dictation.end(), { text: 'a medias', reason: 'Internal error' })
})

test('the key comes from GEMINI_API_KEY, else from gemini-key.txt beside the hub, else there is none', t => {
  const dir = mkdtempSync(join(tmpdir(), 'mastermind-key-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  assert.equal(readGeminiKey({ env: { GEMINI_API_KEY: ` ${KEY}\n` }, stateDir: dir }), KEY)
  assert.equal(readGeminiKey({ env: {}, stateDir: dir }), undefined)
  writeFileSync(join(dir, 'gemini-key.txt'), `﻿${KEY}\r\n`)
  assert.equal(readGeminiKey({ env: {}, stateDir: dir }), KEY)
  assert.equal(readGeminiKey({ env: { GEMINI_API_KEY: 'short' }, stateDir: dir }), KEY)
  writeFileSync(join(dir, 'gemini-key.txt'), 'not a key at all, with spaces')
  assert.equal(readGeminiKey({ env: {}, stateDir: dir }), undefined)
})

test("Google's newer keys, which start with AQ. and hold a dot, are keys too; header-unsafe text is not", t => {
  const dir = mkdtempSync(join(tmpdir(), 'mastermind-key-'))
  const empty = mkdtempSync(join(tmpdir(), 'mastermind-key-'))
  t.after(() => [dir, empty].forEach(path => rmSync(path, { recursive: true, force: true })))
  const dotted = 'AQ.FakeNewerKeyForTests_0123456789abcdefghijklmnopq'
  assert.equal(readGeminiKey({ env: { GEMINI_API_KEY: dotted }, stateDir: dir }), dotted)
  writeFileSync(join(dir, 'gemini-key.txt'), `${dotted}\r\n`)
  assert.equal(readGeminiKey({ env: {}, stateDir: dir }), dotted)
  for (const unsafe of [`${dotted}:x`, `${dotted} x`, `${dotted}/x`, `AQ.${'x'.repeat(300)}`]) {
    assert.equal(readGeminiKey({ env: { GEMINI_API_KEY: unsafe }, stateDir: empty }), undefined, unsafe)
  }
})

test('dictations go to Google, or to a stand-in on this computer, never elsewhere', () => {
  const { endpointFrom } = gemini
  assert.equal(endpointFrom({}), ENDPOINT)
  assert.equal(endpointFrom({ MASTERMIND_GEMINI_ENDPOINT: 'ws://127.0.0.1:9440/live' }), 'ws://127.0.0.1:9440/live')
  assert.equal(endpointFrom({ MASTERMIND_GEMINI_ENDPOINT: 'ws://localhost:9440' }), 'ws://localhost:9440')
  for (const elsewhere of ['wss://evil.example/live', 'ws://127.0.0.1.evil.example:80', 'ws://localhost:9440/?x=1', 'ws://10.0.0.2:9440']) {
    assert.equal(endpointFrom({ MASTERMIND_GEMINI_ENDPOINT: elsewhere }), ENDPOINT)
  }
})

test('a dictation in a fixed language tells Gemini, so short phrases are not taken for another language', async () => {
  const { socket } = await opened({ languageCodes: ['es-419'] })
  assert.deepEqual(socket.sent[0].setup.inputAudioTranscription, { languageCodes: ['es-419'] })
  const { socket: guessing } = await opened({ languageCodes: [] })
  assert.deepEqual(guessing.sent[0].setup.inputAudioTranscription, {})
})

test('the dictation language follows the ear: Spanish as Latin American Spanish, MASTERMIND_DICTATION_LANG above it', () => {
  const { languageCodesFor } = gemini
  assert.deepEqual(languageCodesFor('es-MX', {}), ['es-419'])
  assert.deepEqual(languageCodesFor('es-CO', {}), ['es-419'])
  assert.deepEqual(languageCodesFor('es-ES', {}), ['es-419'])
  assert.deepEqual(languageCodesFor('es-US', {}), ['es-US'])
  assert.deepEqual(languageCodesFor('en-US', {}), ['en-US'])
  // No language from the ear: Gemini guesses.
  assert.deepEqual(languageCodesFor(undefined, {}), [])
  assert.deepEqual(languageCodesFor('es-MX', { MASTERMIND_DICTATION_LANG: 'es-US' }), ['es-US'])
  assert.deepEqual(languageCodesFor('es-MX', { MASTERMIND_DICTATION_LANG: 'auto' }), [])
  // Not a language code: ignored.
  assert.deepEqual(languageCodesFor('es-MX', { MASTERMIND_DICTATION_LANG: 'es"; x' }), ['es-419'])
  assert.deepEqual(languageCodesFor('not a code', {}), [])
})
