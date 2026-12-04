import { test } from 'node:test'
import assert from 'node:assert/strict'

import speech from '../voice/speech.cjs'

const { synthesize, createSayer, speechEndpointFrom, voiceFrom, SPEECH_ENDPOINT, SPEECH_MODEL, VOICE, SAY_MAX } = speech

const KEY = 'AIzaFakeKeyForTests_0123456789abcdef'
const WAV = Buffer.from('RIFF....WAVEfmt ').toString('base64')

// Gemini's answer to a speech request.
const answer = (data = WAV) => ({ steps: [{ type: 'user_input' }, { type: 'model_output', content: [{ type: 'audio', mime_type: 'audio/wav', data }] }] })

function fakeFetch(respond) {
  const calls = []
  const fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) })
    return respond(url, init)
  }
  return { fetch, calls }
}

test('asks Gemini to speak the text, with the key in a header, and gives back the audio', async () => {
  const { fetch, calls } = fakeFetch(() => new Response(JSON.stringify(answer())))
  assert.deepEqual(await synthesize({ key: KEY, text: 'Hola, ¿qué tal?', fetch }), { audio: WAV })
  assert.equal(calls[0].url, SPEECH_ENDPOINT)
  assert.equal(calls[0].init.method, 'POST')
  assert.equal(calls[0].init.headers['x-goog-api-key'], KEY)
  assert.equal(calls[0].init.headers['content-type'], 'application/json')
  assert.equal(calls[0].url.includes(KEY), false)
  // A redirect would carry the key's header to another host: refused.
  assert.equal(calls[0].init.redirect, 'error')
  assert.deepEqual(calls[0].body, {
    model: SPEECH_MODEL,
    input: [{ type: 'user_input', content: [{ type: 'text', text: 'Hola, ¿qué tal?' }] }],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice: VOICE }] },
  })
  assert.equal(SPEECH_MODEL, 'gemini-3.8-flash-tts')
})

test('a refusal is an error with the server message, never the key', async () => {
  const { fetch } = fakeFetch(() => new Response(JSON.stringify({ error: { code: 400, message: `API key not valid: ${KEY}` } }), { status: 400 }))
  await assert.rejects(synthesize({ key: KEY, text: 'hola', fetch }), error => {
    assert.equal(error.reason, 'http')
    assert.match(error.message, /^400: API key not valid/)
    assert.equal(error.message.includes(KEY), false)
    return true
  })
})

test('an answer with no audio, or not base64, is empty', async () => {
  for (const body of [{ steps: [] }, answer('not base64!'), { nonsense: true }, answer('')]) {
    const { fetch } = fakeFetch(() => new Response(JSON.stringify(body)))
    await assert.rejects(synthesize({ key: KEY, text: 'hola', fetch }), error => error.reason === 'empty')
  }
  const { fetch } = fakeFetch(() => new Response('<html>'))
  await assert.rejects(synthesize({ key: KEY, text: 'hola', fetch }), error => error.reason === 'empty')
})

test('no network is a connection error; a silent server times out', async () => {
  const broken = async () => {
    throw new TypeError(`fetch failed for ${KEY}`)
  }
  await assert.rejects(synthesize({ key: KEY, text: 'hola', fetch: broken }), error => error.reason === 'connect' && !error.message.includes(KEY))
  const silent = (_, init) =>
    new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))
  await assert.rejects(synthesize({ key: KEY, text: 'hola', fetch: silent, timeoutMs: 10 }), error => error.reason === 'timeout')
})

test('speech goes to Google, or to a stand-in on this computer, never elsewhere', () => {
  assert.equal(speechEndpointFrom({}), SPEECH_ENDPOINT)
  assert.equal(speechEndpointFrom({ MASTERMIND_TTS_ENDPOINT: 'http://127.0.0.1:9441/v1beta/interactions' }), 'http://127.0.0.1:9441/v1beta/interactions')
  assert.equal(speechEndpointFrom({ MASTERMIND_TTS_ENDPOINT: 'http://localhost:9441' }), 'http://localhost:9441')
  for (const elsewhere of ['https://evil.example/tts', 'http://127.0.0.1.evil.example:80', 'http://127.0.0.1@evil.example:80', 'http://localhost:9441/?x=1', 'http://10.0.0.2:9441']) {
    assert.equal(speechEndpointFrom({ MASTERMIND_TTS_ENDPOINT: elsewhere }), SPEECH_ENDPOINT)
  }
})

test('the voice is a prebuilt name, else the default', () => {
  assert.equal(voiceFrom({}), VOICE)
  assert.equal(voiceFrom({ MASTERMIND_TTS_VOICE: 'Kore' }), 'Kore')
  assert.equal(voiceFrom({ MASTERMIND_TTS_VOICE: 'Kore"; drop' }), VOICE)
})

test('the page asks to say text: checked, with the key read each time, and failures given as reasons', async () => {
  let key = KEY
  const asked = []
  const say = createSayer({
    readKey: () => key,
    synthesize: async options => {
      asked.push(options)
      if (options.text === 'falla') throw Object.assign(new Error(`500: boom`), { reason: 'http' })
      return { audio: WAV }
    },
  })
  assert.deepEqual(await say('Hola'), { audio: WAV })
  assert.equal(asked[0].key, KEY)
  assert.equal(asked[0].text, 'Hola')
  assert.deepEqual(await say('falla'), { error: 'http', message: '500: boom' })
  assert.deepEqual(await say(''), { error: 'bad-text' })
  assert.deepEqual(await say('   '), { error: 'bad-text' })
  assert.deepEqual(await say(42), { error: 'bad-text' })
  assert.deepEqual(await say('x'.repeat(SAY_MAX + 1)), { error: 'bad-text' })
  key = undefined
  assert.deepEqual(await say('Hola'), { error: 'no-key' })
  assert.equal(asked.length, 2)
})

test('at most two pieces are fetched at once', async () => {
  const pending = []
  const say = createSayer({ readKey: () => KEY, synthesize: () => new Promise(resolve => pending.push(resolve)) })
  const first = say('uno')
  const second = say('dos')
  assert.deepEqual(await say('tres'), { error: 'busy' })
  pending[0]({ audio: WAV })
  await first
  const fourth = say('cuatro')
  pending[1]({ audio: WAV })
  pending[2]({ audio: WAV })
  assert.deepEqual(await second, { audio: WAV })
  assert.deepEqual(await fourth, { audio: WAV })
})
