// The window's voice out: Gemini's text to speech. The page chooses what to
// read and asks for it piece by piece (voice.say); the main process sends the
// text to Gemini with the key, which never reaches the page, and gives back
// the audio, a WAV (24 kHz, 16-bit, mono) as base64. Runs in Electron's main
// process only.
'use strict'

const SPEECH_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions'
const SPEECH_MODEL = process.env.MASTERMIND_TTS_MODEL || 'gemini-3.8-flash-tts'
// A prebuilt voice: warm. The model detects the language.
const VOICE = 'Sulafat'
// The longest piece the page may ask for at once; it splits longer readings.
const SAY_MAX = 4000
// The largest audio taken back: about four minutes of 24 kHz speech, as base64.
const AUDIO_MAX = 16 * 1024 * 1024
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

// MASTERMIND_TTS_ENDPOINT points speech at a stand-in on this computer (an
// end-to-end check); anything else is ignored, so the key goes to Google only.
const LOCAL_ENDPOINT = /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}(\/[^?#\s@]*)?$/
function speechEndpointFrom(env = process.env) {
  const asked = env.MASTERMIND_TTS_ENDPOINT
  return asked && LOCAL_ENDPOINT.test(asked) ? asked : SPEECH_ENDPOINT
}

// MASTERMIND_TTS_VOICE: another prebuilt voice, by name.
function voiceFrom(env = process.env) {
  const asked = env.MASTERMIND_TTS_VOICE
  return asked && /^[A-Za-z]{2,30}$/.test(asked) ? asked : VOICE
}

// Why speech failed: 'connect', 'timeout', 'http' or 'empty', with a message
// that never holds the key.
class SpeechError extends Error {
  constructor(reason, message) {
    super(message)
    this.reason = reason
  }
}

// The audio in Gemini's answer, or undefined.
function audioOf(answer) {
  for (const step of Array.isArray(answer?.steps) ? answer.steps : []) {
    for (const part of Array.isArray(step?.content) ? step.content : []) {
      const data = part?.type === 'audio' ? part.data : undefined
      if (typeof data === 'string' && data.length > 0 && data.length <= AUDIO_MAX && data.length % 4 === 0 && BASE64.test(data)) return data
    }
  }
  return undefined
}

// Resolves { audio } for the text, or rejects with a SpeechError.
async function synthesize({ key, text, endpoint = SPEECH_ENDPOINT, model = SPEECH_MODEL, voice = VOICE, fetch = globalThis.fetch, timeoutMs = 30_000 }) {
  const hide = value => String(value ?? '').split(key).join('…').slice(0, 300)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let response
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          model,
          input: [{ type: 'user_input', content: [{ type: 'text', text }] }],
          response_format: { type: 'audio' },
          generation_config: { speech_config: [{ voice }] },
        }),
        // Never follow a redirect: the key's header would go with it.
        redirect: 'error',
        signal: controller.signal,
      })
    } catch (error) {
      if (controller.signal.aborted) throw new SpeechError('timeout', 'Gemini did not answer')
      throw new SpeechError('connect', 'could not reach Gemini')
    }
    let answer
    try {
      answer = await response.json()
    } catch {
      if (controller.signal.aborted) throw new SpeechError('timeout', 'Gemini did not answer')
      answer = undefined
    }
    if (!response.ok) throw new SpeechError('http', hide(`${response.status}: ${answer?.error?.message ?? 'refused'}`))
    const audio = audioOf(answer)
    if (!audio) throw new SpeechError('empty', 'Gemini gave no audio')
    return { audio }
  } finally {
    clearTimeout(timer)
  }
}

// The page's voice.say: checks the text, reads the key each time, fetches at
// most maxInFlight pieces at once, and answers { audio } or { error, message? }.
function createSayer({ readKey, synthesize: speak, maxInFlight = 2 }) {
  let inFlight = 0
  return async text => {
    if (typeof text !== 'string' || text.trim() === '' || text.length > SAY_MAX) return { error: 'bad-text' }
    const key = readKey()
    if (!key) return { error: 'no-key' }
    if (inFlight >= maxInFlight) return { error: 'busy' }
    inFlight++
    try {
      return await speak({ key, text: text.trim() })
    } catch (error) {
      const reason = ['connect', 'timeout', 'http', 'empty'].includes(error?.reason) ? error.reason : 'connect'
      return { error: reason, ...(typeof error?.message === 'string' && error.message ? { message: error.message } : {}) }
    } finally {
      inFlight--
    }
  }
}

module.exports = { synthesize, createSayer, speechEndpointFrom, voiceFrom, SpeechError, SPEECH_ENDPOINT, SPEECH_MODEL, VOICE, SAY_MAX }
