// Dictation through Gemini Live: one WebSocket per dictation, the microphone's
// audio in, the transcription of what you said out. The window says when your
// speech starts and ends (automatic activity detection is off), so audio
// leaves this computer only between the wake word, or the microphone button,
// and the end of the dictation. Runs in Electron's main process only: the key
// never reaches the page, and no error that could carry it is passed on.
'use strict'

const { readFileSync } = require('node:fs')
const { join } = require('node:path')

const ENDPOINT = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'
const MODEL = process.env.MASTERMIND_GEMINI_MODEL || 'gemini-3.5-transcribe-live'
// A key as Google issues it: AIza… or the newer AQ.…, which holds a dot.
// Nothing else, so it stays safe in a header and a query.
const KEY = /^[A-Za-z0-9._-]{20,200}$/
// A dictation is a prompt: no longer than the hub takes.
const TEXT_MAX = 20_000

// The Gemini API key: GEMINI_API_KEY, else the first line of gemini-key.txt
// in the hub's state folder; undefined when neither holds one. Read on every
// dictation, so adding the key needs no restart.
function readGeminiKey({ env = process.env, stateDir }) {
  const fromEnv = env.GEMINI_API_KEY?.trim()
  if (fromEnv && KEY.test(fromEnv)) return fromEnv
  try {
    const fromFile = readFileSync(join(stateDir, 'gemini-key.txt'), 'utf8').replace(/^﻿/, '').split(/\r?\n/)[0].trim()
    if (KEY.test(fromFile)) return fromFile
  } catch {
    // No file: no key.
  }
  return undefined
}

// A language code as Gemini takes it (BCP-47: es-419, en-US, cmn-Hans-CN).
const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/

// The language Gemini transcribes a dictation in: MASTERMIND_DICTATION_LANG ('auto' to let Gemini guess), else the
// ear's language (MASTERMIND_VOICE_LANG or Windows'). Spanish is Latin American Spanish (es-419), but for es-US:
// Gemini lists no other Spanish. Left to guess, Gemini took short Spanish phrases for Hindi or Korean.
function languageCodesFor(language, env = process.env) {
  const asked = env.MASTERMIND_DICTATION_LANG?.trim()
  if (asked === 'auto') return []
  if (asked && LANGUAGE.test(asked)) return [asked]
  if (typeof language !== 'string' || !LANGUAGE.test(language)) return []
  if (language.startsWith('es-') && language !== 'es-US') return ['es-419']
  return [language]
}

// MASTERMIND_GEMINI_ENDPOINT points dictations at a stand-in on this computer
// (an end-to-end check); anything else is ignored, so the key goes to Google only.
const LOCAL_ENDPOINT = /^ws:\/\/(127\.0\.0\.1|localhost):\d{1,5}(\/[^?#\s]*)?$/
function endpointFrom(env = process.env) {
  const asked = env.MASTERMIND_GEMINI_ENDPOINT
  return asked && LOCAL_ENDPOINT.test(asked) ? asked : ENDPOINT
}

// Why a dictation failed: 'connect', 'timeout' or 'closed', with a message
// that never holds the key.
class DictationError extends Error {
  constructor(reason, message) {
    super(message)
    this.reason = reason
  }
}

function decode(data) {
  if (typeof data === 'string') return data
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8')
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8')
  return undefined
}

const clean = text => text.replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX)

// Opens a dictation; resolves once Gemini is set up, with
//   audio(base64)   16 kHz 16-bit mono PCM from the microphone
//   end()           your speech ended: resolves { text, reason? } once Gemini
//                   completes the turn (or settleMs later), and closes
//   close()         drops it
// onText(text) gets the words so far as they come; onDrop(reason) says the
// connection closed before end().
function openDictation({
  key,
  endpoint = ENDPOINT,
  model = MODEL,
  WebSocket = globalThis.WebSocket,
  onText = () => {},
  onDrop = () => {},
  // The languages to transcribe in (languageCodesFor); none lets Gemini guess.
  languageCodes = [],
  // The words to expect (vocabulary.cjs): Gemini writes them as they are meant.
  vocabulary = [],
  setupMs = 10_000,
  settleMs = 4_000,
}) {
  const hide = text => String(text ?? '').split(key).join('…').slice(0, 300)
  return new Promise((resolve, reject) => {
    let socket
    try {
      socket = new WebSocket(`${endpoint}?key=${encodeURIComponent(key)}`)
    } catch (error) {
      return reject(new DictationError('connect', hide(error?.message) || 'could not reach Gemini'))
    }
    socket.binaryType = 'arraybuffer'
    let phase = 'opening'
    let transcript = ''
    let dropReason
    let settle
    let settleTimer

    const send = value => {
      if (socket.readyState === 1) socket.send(JSON.stringify(value))
    }
    const shut = () => {
      try {
        socket.close()
      } catch {
        // Already gone.
      }
    }
    const result = () => ({ text: clean(transcript), ...(dropReason ? { reason: dropReason } : {}) })
    const finish = () => {
      if (phase === 'over') return
      phase = 'over'
      clearTimeout(settleTimer)
      shut()
      settle?.(result())
    }
    const setupTimer = setTimeout(() => {
      if (phase !== 'opening') return
      phase = 'over'
      shut()
      reject(new DictationError('timeout', 'Gemini did not answer'))
    }, setupMs)

    const handle = {
      audio(data) {
        if (phase === 'open') send({ realtimeInput: { audio: { data, mimeType: 'audio/pcm;rate=16000' } } })
      },
      end() {
        if (phase === 'open') {
          phase = 'ending'
          send({ realtimeInput: { activityEnd: {} } })
          settleTimer = setTimeout(finish, settleMs)
        }
        return new Promise(done => {
          if (phase === 'over') return done(result())
          settle = done
        })
      },
      close() {
        phase = 'over'
        clearTimeout(settleTimer)
        clearTimeout(setupTimer)
        shut()
      },
    }

    socket.addEventListener('open', () => {
      send({
        setup: {
          model: `models/${model}`,
          generationConfig: { responseModalities: ['TEXT'] },
          inputAudioTranscription: {
            ...(languageCodes.length > 0 ? { languageCodes } : {}),
            ...(vocabulary.length > 0 ? { customVocabulary: vocabulary } : {}),
          },
          realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
        },
      })
    })
    socket.addEventListener('message', event => {
      let message
      try {
        message = JSON.parse(decode(event.data))
      } catch {
        return
      }
      if (!message || typeof message !== 'object') return
      if (message.setupComplete && phase === 'opening') {
        clearTimeout(setupTimer)
        phase = 'open'
        send({ realtimeInput: { activityStart: {} } })
        return resolve(handle)
      }
      const piece = message.serverContent?.inputTranscription?.text
      if (typeof piece === 'string' && piece && (phase === 'open' || phase === 'ending')) {
        transcript += piece
        onText(clean(transcript))
      }
      if (message.serverContent?.turnComplete && phase === 'ending') finish()
    })
    socket.addEventListener('close', event => {
      const reason = hide(event.reason) || `closed (${event.code ?? 'no code'})`
      if (phase === 'opening') {
        phase = 'over'
        clearTimeout(setupTimer)
        // 1006: no close frame, the connection itself failed (no network, no DNS).
        return reject(event.code === 1006 ? new DictationError('connect', 'could not reach Gemini') : new DictationError('closed', reason))
      }
      if (phase === 'open') {
        dropReason = reason
        phase = 'dropped'
        onDrop(reason)
        phase = 'over'
        return settle?.(result())
      }
      if (phase === 'ending') {
        if (event.code !== 1000) dropReason = reason
        finish()
      }
    })
    // An error is followed by a close, which says the rest.
    socket.addEventListener('error', () => {})
  })
}

module.exports = { openDictation, readGeminiKey, endpointFrom, languageCodesFor, DictationError, ENDPOINT, MODEL }
