// The window's voice out: Fish Audio's text to speech. The page chooses what
// to read and asks for it piece by piece (voice.say); the main process sends
// the text to Fish Audio with the key, which never reaches the page, and gives
// back the audio, an MP3 as base64. Runs in Electron's main process only.
//
// The free model reads first. When it refuses (its fair use is spent), the
// paid one reads, and keeps reading for an hour before the free one is tried
// again.
'use strict'

const { readFileSync } = require('node:fs')
const { join } = require('node:path')

const SPEECH_ENDPOINT = 'https://api.fish.audio/v1/tts'
const FREE_MODEL = 's3-pro-free'
const PAID_MODEL = 's3-pro'
// Refusals of the free model that the paid one may not have: fair use spent (429) or no credit for it (402).
const FREE_REFUSALS = new Set([402, 429])
const PAID_RETRY_MS = 60 * 60 * 1000
// The longest piece the page may ask for at once; it splits longer readings.
const SAY_MAX = 4000
// The largest audio taken back: about ten minutes of 128 kbit/s MP3.
const AUDIO_MAX = 12 * 1024 * 1024
const KEY = /^[A-Za-z0-9._-]{20,200}$/
// A voice of Fish Audio's library: the id in its address, fish.audio/m/<id>.
const VOICE_ID = /^[0-9a-f]{32}$/

// MASTERMIND_TTS_ENDPOINT points speech at a stand-in on this computer (an
// end-to-end check); anything else is ignored, so the key goes to Fish Audio only.
const LOCAL_ENDPOINT = /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}(\/[^?#\s@]*)?$/
function speechEndpointFrom(env = process.env) {
  const asked = env.MASTERMIND_TTS_ENDPOINT
  return asked && LOCAL_ENDPOINT.test(asked) ? asked : SPEECH_ENDPOINT
}

// The first line of a file in the hub's state folder, or undefined.
function firstLine(stateDir, name) {
  try {
    return readFileSync(join(stateDir, name), 'utf8').replace(/^﻿/, '').split(/\r?\n/)[0].trim()
  } catch {
    return undefined
  }
}

// The value in the environment, else the first line of the file, when it has the shape; else undefined.
function readSetting({ env, stateDir, name, file, shape }) {
  const fromEnv = env[name]?.trim()
  if (fromEnv && shape.test(fromEnv)) return fromEnv
  const fromFile = firstLine(stateDir, file)
  return fromFile && shape.test(fromFile) ? fromFile : undefined
}

// The Fish Audio key: FISH_API_KEY, else the first line of fish-key.txt in the hub's state folder. Read on every
// piece, so adding it needs no restart.
function readFishKey({ env = process.env, stateDir }) {
  return readSetting({ env, stateDir, name: 'FISH_API_KEY', file: 'fish-key.txt', shape: KEY })
}

// The voice: MASTERMIND_TTS_VOICE, else the first line of fish-voice.txt; without one Fish Audio picks its own.
function readFishVoice({ env = process.env, stateDir }) {
  return readSetting({ env, stateDir, name: 'MASTERMIND_TTS_VOICE', file: 'fish-voice.txt', shape: VOICE_ID })
}

// Why speech failed: 'connect', 'timeout', 'http' (with the status) or 'empty', with a message that never holds the key.
class SpeechError extends Error {
  constructor(reason, message, status) {
    super(message)
    this.reason = reason
    if (status !== undefined) this.status = status
  }
}

// Resolves { audio } for the text, read by the model, or rejects with a SpeechError.
async function synthesize({ key, text, model, voice, endpoint = SPEECH_ENDPOINT, fetch = globalThis.fetch, timeoutMs = 60_000 }) {
  const hide = value => String(value ?? '').split(key).join('…').slice(0, 300)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const timedOut = () => new SpeechError('timeout', 'Fish Audio did not answer')
  try {
    let response
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, model },
        body: JSON.stringify({ text, format: 'mp3', ...(voice ? { reference_id: voice } : {}) }),
        // Never follow a redirect: the key's header would go with it.
        redirect: 'error',
        signal: controller.signal,
      })
    } catch {
      if (controller.signal.aborted) throw timedOut()
      throw new SpeechError('connect', 'could not reach Fish Audio')
    }
    if (!response.ok) {
      let message
      try {
        message = (await response.json())?.message
      } catch {
        if (controller.signal.aborted) throw timedOut()
      }
      throw new SpeechError('http', hide(`${response.status}: ${typeof message === 'string' && message ? message : 'refused'}`), response.status)
    }
    let bytes
    try {
      bytes = Buffer.from(await response.arrayBuffer())
    } catch {
      if (controller.signal.aborted) throw timedOut()
      throw new SpeechError('connect', 'the audio from Fish Audio was cut')
    }
    if (bytes.length === 0 || bytes.length > AUDIO_MAX) throw new SpeechError('empty', 'Fish Audio gave no audio')
    return { audio: bytes.toString('base64') }
  } finally {
    clearTimeout(timer)
  }
}

// The page's voice.say: checks the text, reads the key and the voice each time, fetches at most maxInFlight pieces
// at once, and answers { audio, tier? } or { error, message?, tier? }; tier 'paid' when the paid model read it.
function createSayer({ readKey, readVoice, synthesize: speak, maxInFlight = 2, now = Date.now }) {
  let inFlight = 0
  // Until when the paid model reads without asking the free one first.
  let paidUntil = 0
  const failure = (error, extra) => ({
    error: ['connect', 'timeout', 'http', 'empty'].includes(error?.reason) ? error.reason : 'connect',
    ...(typeof error?.message === 'string' && error.message ? { message: error.message } : {}),
    ...extra,
  })
  // The paid model reads; while it does, the free one is left alone for an hour. When it fails too, the next piece
  // asks the free one again.
  async function paid(options) {
    try {
      const read = { ...(await speak({ ...options, model: PAID_MODEL })), tier: 'paid' }
      if (now() >= paidUntil) paidUntil = now() + PAID_RETRY_MS
      return read
    } catch (error) {
      paidUntil = 0
      return failure(error, { tier: 'paid' })
    }
  }
  return async text => {
    if (typeof text !== 'string' || text.trim() === '' || text.length > SAY_MAX) return { error: 'bad-text' }
    const key = readKey()
    if (!key) return { error: 'no-key' }
    if (inFlight >= maxInFlight) return { error: 'busy' }
    inFlight++
    const options = { key, text: text.trim(), voice: readVoice() }
    try {
      if (now() < paidUntil) return await paid(options)
      try {
        return await speak({ ...options, model: FREE_MODEL })
      } catch (error) {
        if (!FREE_REFUSALS.has(error?.status)) return failure(error)
        return await paid(options)
      }
    } finally {
      inFlight--
    }
  }
}

module.exports = {
  synthesize,
  createSayer,
  speechEndpointFrom,
  readFishKey,
  readFishVoice,
  SpeechError,
  SPEECH_ENDPOINT,
  FREE_MODEL,
  PAID_MODEL,
  PAID_RETRY_MS,
  SAY_MAX,
}
