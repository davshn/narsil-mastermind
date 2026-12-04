import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import speech from '../voice/speech.cjs'

const { synthesize, createSayer, speechEndpointFrom, readFishKey, readFishVoice, SPEECH_ENDPOINT, FREE_MODEL, PAID_MODEL, SAY_MAX, PAID_RETRY_MS } = speech

const KEY = 'fishFakeKeyForTests_0123456789abcdef'
const VOICE = '802e3bc2b27e49c2995d23ef70e6ac89'
const MP3 = Buffer.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00, 0xff, 0xfb, 0x90, 0x64])

function fakeFetch(respond) {
  const calls = []
  const fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) })
    return respond(url, init)
  }
  return { fetch, calls }
}

const refusal = (status, message) => new Response(JSON.stringify({ status, message }), { status, headers: { 'content-type': 'application/json' } })

test('asks Fish Audio to speak the text with the key as a bearer and the model in its header, and gives back the audio', async () => {
  const { fetch, calls } = fakeFetch(() => new Response(MP3, { headers: { 'content-type': 'audio/mpeg' } }))
  assert.deepEqual(await synthesize({ key: KEY, text: 'Hola, ¿qué tal?', model: FREE_MODEL, voice: VOICE, fetch }), { audio: MP3.toString('base64') })
  assert.equal(calls[0].url, SPEECH_ENDPOINT)
  assert.equal(SPEECH_ENDPOINT, 'https://api.fish.audio/v1/tts')
  assert.equal(calls[0].init.method, 'POST')
  assert.equal(calls[0].init.headers.authorization, `Bearer ${KEY}`)
  assert.equal(calls[0].init.headers.model, 's3-pro-free')
  assert.equal(calls[0].init.headers['content-type'], 'application/json')
  assert.equal(calls[0].url.includes(KEY), false)
  // A redirect would carry the key's header to another host: refused.
  assert.equal(calls[0].init.redirect, 'error')
  assert.deepEqual(calls[0].body, { text: 'Hola, ¿qué tal?', format: 'mp3', reference_id: VOICE })
  assert.equal(FREE_MODEL, 's3-pro-free')
  assert.equal(PAID_MODEL, 's3-pro')
})

test('without a chosen voice, Fish Audio picks its own', async () => {
  const { fetch, calls } = fakeFetch(() => new Response(MP3))
  await synthesize({ key: KEY, text: 'hola', model: PAID_MODEL, fetch })
  assert.deepEqual(calls[0].body, { text: 'hola', format: 'mp3' })
  assert.equal(calls[0].init.headers.model, 's3-pro')
})

test('a refusal is an error with its status and the server message, never the key', async () => {
  const { fetch } = fakeFetch(() => refusal(401, `Invalid API key ${KEY}`))
  await assert.rejects(synthesize({ key: KEY, text: 'hola', model: FREE_MODEL, fetch }), error => {
    assert.equal(error.reason, 'http')
    assert.equal(error.status, 401)
    assert.match(error.message, /^401: Invalid API key/)
    assert.equal(error.message.includes(KEY), false)
    return true
  })
  const { fetch: html } = fakeFetch(() => new Response('<html>', { status: 503 }))
  await assert.rejects(synthesize({ key: KEY, text: 'hola', model: FREE_MODEL, fetch: html }), error => error.reason === 'http' && error.message === '503: refused')
})

test('an answer with no audio is empty', async () => {
  const { fetch } = fakeFetch(() => new Response(new Uint8Array(0)))
  await assert.rejects(synthesize({ key: KEY, text: 'hola', model: FREE_MODEL, fetch }), error => error.reason === 'empty')
})

test('no network is a connection error; a silent server times out', async () => {
  const broken = async () => {
    throw new TypeError(`fetch failed for ${KEY}`)
  }
  await assert.rejects(synthesize({ key: KEY, text: 'hola', model: FREE_MODEL, fetch: broken }), error => error.reason === 'connect' && !error.message.includes(KEY))
  const silent = (_, init) =>
    new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))
  await assert.rejects(synthesize({ key: KEY, text: 'hola', model: FREE_MODEL, fetch: silent, timeoutMs: 10 }), error => error.reason === 'timeout')
})

test('a slow Fish Audio is waited for up to a minute', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const silent = (_, init) =>
    new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))
  let outcome
  synthesize({ key: KEY, text: 'hola', model: FREE_MODEL, fetch: silent }).catch(error => (outcome = error.reason))
  t.mock.timers.tick(59_999)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(outcome, undefined)
  t.mock.timers.tick(1)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(outcome, 'timeout')
})

test('speech goes to Fish Audio, or to a stand-in on this computer, never elsewhere', () => {
  assert.equal(speechEndpointFrom({}), SPEECH_ENDPOINT)
  assert.equal(speechEndpointFrom({ MASTERMIND_TTS_ENDPOINT: 'http://127.0.0.1:9441/v1/tts' }), 'http://127.0.0.1:9441/v1/tts')
  assert.equal(speechEndpointFrom({ MASTERMIND_TTS_ENDPOINT: 'http://localhost:9441' }), 'http://localhost:9441')
  for (const elsewhere of ['https://evil.example/tts', 'http://127.0.0.1.evil.example:80', 'http://127.0.0.1@evil.example:80', 'http://localhost:9441/?x=1', 'http://10.0.0.2:9441']) {
    assert.equal(speechEndpointFrom({ MASTERMIND_TTS_ENDPOINT: elsewhere }), SPEECH_ENDPOINT)
  }
})

test('the Fish Audio key comes from FISH_API_KEY, else the first line of fish-key.txt; the voice likewise', () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'mastermind-fish-'))
  try {
    assert.equal(readFishKey({ env: {}, stateDir }), undefined)
    assert.equal(readFishVoice({ env: {}, stateDir }), undefined)
    writeFileSync(join(stateDir, 'fish-key.txt'), `﻿${KEY}\r\nsecond line\r\n`)
    writeFileSync(join(stateDir, 'fish-voice.txt'), `${VOICE}\n`)
    assert.equal(readFishKey({ env: {}, stateDir }), KEY)
    assert.equal(readFishVoice({ env: {}, stateDir }), VOICE)
    const other = 'otherFishKeyFromTheEnvironment_0123'
    assert.equal(readFishKey({ env: { FISH_API_KEY: ` ${other} ` }, stateDir }), other)
    assert.equal(readFishVoice({ env: { MASTERMIND_TTS_VOICE: 'a'.repeat(32) }, stateDir }), 'a'.repeat(32))
    // Not a key or a voice id: ignored.
    assert.equal(readFishKey({ env: { FISH_API_KEY: 'short' }, stateDir }), KEY)
    assert.equal(readFishVoice({ env: { MASTERMIND_TTS_VOICE: 'Sulafat' }, stateDir }), VOICE)
    writeFileSync(join(stateDir, 'fish-key.txt'), 'has spaces in it and more than twenty')
    writeFileSync(join(stateDir, 'fish-voice.txt'), 'not-a-voice-id')
    assert.equal(readFishKey({ env: {}, stateDir }), undefined)
    assert.equal(readFishVoice({ env: {}, stateDir }), undefined)
  } finally {
    rmSync(stateDir, { recursive: true, force: true })
  }
})

test('the page asks to say text: checked, with the key read each time, and failures given as reasons', async () => {
  let key = KEY
  const asked = []
  const say = createSayer({
    readKey: () => key,
    readVoice: () => VOICE,
    synthesize: async options => {
      asked.push(options)
      if (options.text === 'falla') throw Object.assign(new Error(`500: boom`), { reason: 'http', status: 500 })
      return { audio: 'QUJD' }
    },
  })
  assert.deepEqual(await say('Hola'), { audio: 'QUJD' })
  assert.deepEqual(asked[0], { key: KEY, text: 'Hola', model: FREE_MODEL, voice: VOICE })
  assert.deepEqual(await say('falla'), { error: 'http', message: '500: boom' })
  assert.deepEqual(await say(''), { error: 'bad-text' })
  assert.deepEqual(await say('   '), { error: 'bad-text' })
  assert.deepEqual(await say(42), { error: 'bad-text' })
  assert.deepEqual(await say('x'.repeat(SAY_MAX + 1)), { error: 'bad-text' })
  key = undefined
  assert.deepEqual(await say('Hola'), { error: 'no-key' })
  assert.equal(asked.length, 2)
})

test('when the free model refuses (429 or 402), the paid one reads it, and keeps reading for a while before the free one is tried again', async () => {
  let clock = 1_000_000
  let isFreeOut = true
  const asked = []
  const say = createSayer({
    readKey: () => KEY,
    readVoice: () => undefined,
    now: () => clock,
    synthesize: async options => {
      asked.push(options.model)
      if (options.model === FREE_MODEL && isFreeOut) throw Object.assign(new Error('429: fair use'), { reason: 'http', status: 429 })
      return { audio: 'QUJD' }
    },
  })
  assert.deepEqual(await say('uno'), { audio: 'QUJD', tier: 'paid' })
  assert.deepEqual(asked, [FREE_MODEL, PAID_MODEL])
  assert.deepEqual(await say('dos'), { audio: 'QUJD', tier: 'paid' })
  assert.deepEqual(asked, [FREE_MODEL, PAID_MODEL, PAID_MODEL])
  clock += PAID_RETRY_MS
  isFreeOut = false
  assert.deepEqual(await say('tres'), { audio: 'QUJD' })
  assert.deepEqual(asked.slice(3), [FREE_MODEL])
  assert.equal(PAID_RETRY_MS, 60 * 60 * 1000)
})

test('a 402 from the free model falls back too; other refusals do not, and a paid refusal is reported', async () => {
  for (const [status, expected] of [
    [402, [FREE_MODEL, PAID_MODEL]],
    [401, [FREE_MODEL]],
    [400, [FREE_MODEL]],
  ]) {
    const asked = []
    const say = createSayer({
      readKey: () => KEY,
      readVoice: () => undefined,
      synthesize: async options => {
        asked.push(options.model)
        if (options.model === FREE_MODEL) throw Object.assign(new Error(`${status}: no`), { reason: 'http', status })
        throw Object.assign(new Error('402: no API credit'), { reason: 'http', status: 402 })
      },
    })
    const result = await say('hola')
    assert.deepEqual(asked, expected)
    assert.deepEqual(result, status === 402 ? { error: 'http', message: '402: no API credit', tier: 'paid' } : { error: 'http', message: `${status}: no` })
  }
})

test('when the paid model fails too, the next piece asks the free one again', async () => {
  const asked = []
  const say = createSayer({
    readKey: () => KEY,
    readVoice: () => undefined,
    synthesize: async options => {
      asked.push(options.model)
      throw Object.assign(new Error(`${options.model === FREE_MODEL ? 429 : 402}: no`), { reason: 'http', status: options.model === FREE_MODEL ? 429 : 402 })
    },
  })
  await say('uno')
  await say('dos')
  assert.deepEqual(asked, [FREE_MODEL, PAID_MODEL, FREE_MODEL, PAID_MODEL])
})

test('at most two pieces are fetched at once', async () => {
  const pending = []
  const say = createSayer({ readKey: () => KEY, readVoice: () => undefined, synthesize: () => new Promise(resolve => pending.push(resolve)) })
  const first = say('uno')
  const second = say('dos')
  assert.deepEqual(await say('tres'), { error: 'busy' })
  pending[0]({ audio: 'QUJD' })
  await first
  const fourth = say('cuatro')
  pending[1]({ audio: 'QUJD' })
  pending[2]({ audio: 'QUJD' })
  assert.deepEqual(await second, { audio: 'QUJD' })
  assert.deepEqual(await fourth, { audio: 'QUJD' })
})
