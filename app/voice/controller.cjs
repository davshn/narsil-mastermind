// The window's voice: what the ear hears (listener.cjs) and the dictations
// through Gemini (gemini.cjs), turned into what the page shows. Runs in
// Electron's main process only.
//
// "Narsil", or the microphone button, opens a dictation: the ear keeps the
// microphone's audio from then, Gemini transcribes it, and about 1.5 s of
// silence after you spoke ends it. The page gets, through publish:
//   { type: 'state', ear, language?, reason?, dictation }
//       ear: 'off' | 'starting' | 'ready' | 'unavailable'
//       dictation: 'idle' | 'connecting' | 'listening' | 'finishing'
//   { type: 'text', text }      the words so far
//   { type: 'done', text }      the dictation's text, for the page to send
//   { type: 'confirm', confidence }  "Confirmo", heard outside a dictation, with
//       how sure the recognizer was: 'High' | 'Medium' | 'Low' | 'Rejected'
//   { type: 'error', reason, message? }
//       'no-key' | 'no-ear' | 'no-speech' | 'empty' | 'connect' | 'timeout' | 'closed'
// The ear's ~200 ms voice ticks are the clock: no timers of its own.
'use strict'

const ERRORS = new Set(['connect', 'timeout', 'closed'])
const CONFIDENCES = new Set(['High', 'Medium', 'Low', 'Rejected'])
// Audio kept while Gemini opens: about 10 s of the ear's pieces.
const QUEUE_MAX = 200

function createVoice({
  ear,
  openDictation,
  readKey,
  publish,
  now = Date.now,
  // Silence after speech that ends a dictation.
  silenceMs = 1_500,
  // Silence from the start, with no speech, that drops it.
  noSpeechMs = 10_000,
  // The longest dictation.
  maxMs = 60_000,
}) {
  let earState = { ear: 'off' }
  let dictation // { phase, startedAt, lastVoiceAt, hasSpoken, queue, handle, isEndWanted, isStreaming }

  const state = () => ({ type: 'state', ...earState, dictation: dictation?.phase ?? 'idle' })
  const showState = () => publish(state())
  const fail = (reason, message) => publish({ type: 'error', reason, ...(message ? { message } : {}) })

  function stopStreaming(current) {
    if (!current.isStreaming) return
    current.isStreaming = false
    ear.stream(false)
  }

  function forget(current) {
    if (dictation === current) dictation = undefined
    showState()
  }

  // The speech ended: Gemini gives the text once it has the last of it.
  function finish(current) {
    stopStreaming(current)
    if (current.phase === 'connecting') {
      current.isEndWanted = true
      return
    }
    if (current.phase !== 'listening') return
    current.phase = 'finishing'
    showState()
    current.handle.end().then(({ text, reason }) => {
      if (text) publish({ type: 'done', text })
      else if (reason) fail('closed', reason)
      else fail('empty')
      forget(current)
    })
  }

  // Dropped with nothing sent to the session.
  function cancel(current, reason) {
    stopStreaming(current)
    current.phase = 'over'
    current.handle?.close()
    if (reason) fail(reason)
    forget(current)
  }

  function begin() {
    if (earState.ear !== 'ready') return fail('no-ear')
    if (dictation) return
    const key = readKey()
    if (!key) return fail('no-key')
    const current = { phase: 'connecting', startedAt: now(), lastVoiceAt: now(), hasSpoken: false, queue: [], isStreaming: true }
    dictation = current
    ear.stream(true)
    showState()
    openDictation({
      key,
      onText: text => {
        if (dictation === current) publish({ type: 'text', text })
      },
      onDrop: () => {
        if (current.phase === 'listening') finish(current)
      },
    }).then(
      handle => {
        if (current.phase !== 'connecting') return handle.close()
        current.handle = handle
        current.phase = 'listening'
        for (const data of current.queue) handle.audio(data)
        current.queue = []
        showState()
        if (current.isEndWanted) finish(current)
      },
      error => {
        if (current.phase !== 'connecting') return
        stopStreaming(current)
        current.phase = 'over'
        fail(ERRORS.has(error?.reason) ? error.reason : 'connect', typeof error?.message === 'string' ? error.message : undefined)
        forget(current)
      },
    )
  }

  function onVoice(isTalking) {
    const current = dictation
    if (!current || (current.phase !== 'connecting' && current.phase !== 'listening') || current.isEndWanted) return
    const at = now()
    if (isTalking) {
      current.hasSpoken = true
      current.lastVoiceAt = at
    }
    if (at - current.startedAt >= maxMs) return finish(current)
    if (current.hasSpoken && at - current.lastVoiceAt >= silenceMs) return finish(current)
    if (!current.hasSpoken && at - current.startedAt >= noSpeechMs) return cancel(current, 'no-speech')
  }

  return {
    start() {
      earState = { ear: 'starting' }
      showState()
      ear.start()
    },
    stop() {
      ear.stop()
      if (dictation) cancel(dictation)
      earState = { ear: 'off' }
    },
    // The microphone button: starts a dictation, or ends the one going on.
    dictate() {
      if (dictation && (dictation.phase === 'connecting' || dictation.phase === 'listening')) return finish(dictation)
      begin()
    },
    state,
    // One of the ear's events.
    hear(event) {
      switch (event.type) {
        case 'ready':
          earState = { ear: 'ready', language: event.language }
          return showState()
        case 'down':
          earState = { ear: 'starting' }
          if (dictation) finish(dictation)
          return showState()
        case 'unavailable':
          earState = { ear: 'unavailable', reason: event.reason }
          if (dictation) finish(dictation)
          return showState()
        case 'heard':
          // While dictating, the words are the dictation's: "Confirmo" in a
          // sentence approves nothing, and "Narsil" opens nothing.
          if (dictation) return
          if (event.word === 'wake') return begin()
          return publish({ type: 'confirm', confidence: CONFIDENCES.has(event.confidence) ? event.confidence : 'Low' })
        case 'voice':
          return onVoice(event.talking)
        case 'audio': {
          const current = dictation
          if (!current) return
          if (current.phase === 'listening') return current.handle.audio(event.data)
          if (current.phase === 'connecting') {
            current.queue.push(event.data)
            if (current.queue.length > QUEUE_MAX) current.queue.shift()
          }
          return
        }
      }
    },
  }
}

module.exports = { createVoice }
