import { test } from 'node:test'
import assert from 'node:assert/strict'

import { micFor, voiceNote } from '../renderer/voice.js'

const state = (ear, dictation = 'idle', extra = {}) => ({ type: 'state', ear, dictation, ...extra })

test('the microphone button is usable only while the ear listens, and pressed while dictating', () => {
  assert.deepEqual(micFor(state('off')), { disabled: true, pressed: false, title: 'Voz apagada' })
  assert.deepEqual(micFor(state('starting')), { disabled: true, pressed: false, title: 'Arrancando el oído…' })
  assert.deepEqual(micFor(state('ready', 'idle', { language: 'es-MX' })), { disabled: false, pressed: false, title: 'Dictar (o di «Narsil»)' })
  assert.deepEqual(micFor(state('ready', 'connecting')), { disabled: false, pressed: true, title: 'Terminar el dictado' })
  assert.deepEqual(micFor(state('ready', 'listening')), { disabled: false, pressed: true, title: 'Terminar el dictado' })
  assert.deepEqual(micFor(state('ready', 'finishing')), { disabled: true, pressed: true, title: 'Transcribiendo…' })
})

test('an ear that cannot listen says why on the button', () => {
  assert.equal(micFor(state('unavailable', 'idle', { reason: 'platform' })).title, 'La voz necesita Windows')
  assert.equal(micFor(state('unavailable', 'idle', { reason: 'no-language' })).title, 'Windows no tiene reconocimiento de voz instalado')
  assert.equal(micFor(state('unavailable', 'idle', { reason: 'recognizer' })).title, 'El reconocedor de Windows o el micrófono no responden')
  assert.equal(micFor(state('unavailable', 'idle', { reason: 'recognizer' })).disabled, true)
  assert.equal(micFor(state('unavailable', 'idle', { reason: 'language' })).title, 'El idioma de MASTERMIND_VOICE_LANG no está instalado en Windows')
})

test('the note follows the dictation: connecting, listening, the words as they come', () => {
  assert.equal(voiceNote(state('ready', 'connecting')), 'Conectando con Gemini…')
  assert.equal(voiceNote(state('ready', 'listening')), 'Te escucho…')
  assert.equal(voiceNote(state('ready', 'finishing')), undefined)
  assert.equal(voiceNote(state('ready', 'idle')), undefined)
  assert.equal(voiceNote({ type: 'error', reason: 'no-reply' }), 'No respondiste: cerré el micrófono.')
  assert.equal(voiceNote({ type: 'text', text: 'revisa el build' }), '«revisa el build»')
  assert.equal(voiceNote({ type: 'confirm' }), 'Oí «Confirmo».')
})

test('each failure reads plainly, and the server reason is shown as given', () => {
  assert.equal(voiceNote({ type: 'error', reason: 'no-key' }), 'Falta la clave de Gemini: ponla en GEMINI_API_KEY o en gemini-key.txt, junto al hub.')
  assert.equal(voiceNote({ type: 'error', reason: 'no-ear' }), 'El oído no está escuchando.')
  assert.equal(voiceNote({ type: 'error', reason: 'no-speech' }), 'No oí nada: dictado cancelado.')
  assert.equal(voiceNote({ type: 'error', reason: 'empty' }), 'Gemini no entendió nada.')
  assert.equal(voiceNote({ type: 'error', reason: 'connect' }), 'No se pudo conectar con Gemini.')
  assert.equal(voiceNote({ type: 'error', reason: 'timeout' }), 'Gemini no respondió.')
  assert.equal(voiceNote({ type: 'error', reason: 'closed', message: 'API key not valid.' }), 'Gemini cerró la conexión: API key not valid.')
  assert.equal(voiceNote({ type: 'error', reason: 'closed' }), 'Gemini cerró la conexión.')
  assert.equal(voiceNote({ type: 'error', reason: 'something new' }), 'La voz falló.')
  assert.equal(voiceNote({ type: 'done', text: 'x' }), undefined)
})

test('the speaker button and its note: muted or not, and why a reading failed', async () => {
  const { speakerFor, speechNote } = await import('../renderer/voice.js')
  assert.deepEqual(speakerFor({ isMuted: false, isSpeaking: false }), { pressed: false, speaking: false, title: 'Silenciar la voz de la ventana' })
  assert.deepEqual(speakerFor({ isMuted: false, isSpeaking: true }), { pressed: false, speaking: true, title: 'Callar y silenciar la voz de la ventana' })
  assert.deepEqual(speakerFor({ isMuted: true, isSpeaking: false }), { pressed: true, speaking: false, title: 'Activar la voz de la ventana' })
  assert.equal(speechNote({ error: 'no-key' }), 'Falta la clave de Fish Audio: ponla en FISH_API_KEY o en fish-key.txt, junto al hub.')
  assert.equal(speechNote({ error: 'http', message: '402: no API credit' }), 'Fish Audio no pudo leerlo en voz alta: 402: no API credit')
  assert.equal(speechNote({ error: 'timeout' }), 'Fish Audio no pudo leerlo en voz alta.')
})

test('the note says when the paid model starts reading, and when the free one is back', async () => {
  const { tierNote } = await import('../renderer/voice.js')
  assert.equal(tierNote('free', { audio: 'x', tier: 'paid' }), 'El modelo gratis de Fish Audio no respondió: leo con el de pago.')
  assert.equal(tierNote('free', { error: 'http', tier: 'paid' }), 'El modelo gratis de Fish Audio no respondió: leo con el de pago.')
  assert.equal(tierNote('paid', { audio: 'x', tier: 'paid' }), undefined)
  assert.equal(tierNote('paid', { audio: 'x' }), 'Fish Audio vuelve a leer con el modelo gratis.')
  assert.equal(tierNote('free', { audio: 'x' }), undefined)
  // A failure without a tier says nothing about which model reads.
  assert.equal(tierNote('paid', { error: 'connect' }), undefined)
  assert.equal(tierNote('free', { error: 'no-key' }), undefined)
})
