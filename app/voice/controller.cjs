// The window's voice: what the ear hears (listener.cjs) and the dictations
// through Gemini (gemini.cjs), turned into what the page shows. Runs in
// Electron's main process only.
//
// "Narsil" said on purpose (on its own and clearly heard, see isolatedAt), or the microphone button, opens a dictation: the ear keeps the
// microphone's audio from then, Gemini transcribes it, and about 1.5 s of
// silence after you spoke ends it. The page chimes as the microphone opens, so
// the first chimeMs of audio are left out. The page gets, through publish:
//   { type: 'state', ear, language?, reason?, dictation }
//       ear: 'off' | 'starting' | 'ready' | 'unavailable' | 'muted'
//       dictation: 'idle' | 'connecting' | 'listening' | 'finishing'
//   { type: 'text', text }      the words so far
//   { type: 'done', text }      the dictation's text, for the page to send
//   { type: 'confirm', confidence, isolated }  "Confirmo", heard outside a dictation, with
//       how sure the recognizer was: 'High' | 'Medium' | 'Low' | 'Rejected'; isolated when
//       the ear heard it as a word on its own (see isolatedAt), not inside other talk
//   { type: 'error', reason, message? }
//       'no-key' | 'no-ear' | 'no-speech' | 'empty' | 'connect' | 'timeout' | 'closed'
// The ear's ~200 ms voice ticks are the clock: no timers of its own.
'use strict'

const ERRORS = new Set(['connect', 'timeout', 'closed'])
const CONFIDENCES = new Set(['High', 'Medium', 'Low', 'Rejected'])
// Audio kept while Gemini opens: about 10 s of the ear's pieces.
const QUEUE_MAX = 200
// A word said on purpose: at most wordMaxMs of voice, after at least silenceBeforeMs of silence, heard at most
// heardWithinMs after it ended (the recognizer's delay). Background talk (a video, people nearby) is longer or
// unbroken. "Confirmo" approves: it stays strict. "Narsil" only opens a dictation, and was hard to say right: heard
// at High or Medium it takes a longer burst ("Narsil, tengo…") after a shorter silence, heard later. Heard at Low,
// which talk in a video or nearby often is, it keeps the strict rules, at which a 20-minute video opened none.
const CONFIRM_WORD = { wordMaxMs: 2_000, silenceBeforeMs: 600, heardWithinMs: 2_500 }
const WAKE_WORD = { wordMaxMs: 3_000, silenceBeforeMs: 300, heardWithinMs: 3_000 }
const UNSURE_WAKE_WORD = { wordMaxMs: 2_000, silenceBeforeMs: 600, heardWithinMs: 3_000 }
// "Narsil" in what the window reads, however it is written: Narcil, «Nar sil», with an accent.
const SAYS_WAKE = /\bnar ?[sc]il/
const WAKE_CONFIDENCES = new Set(['High', 'Medium', 'Low'])
// The lowest score (the recognizer's raw confidence, which the ear sends as `raw`) a "Narsil" heard at Low needs: one
// said on purpose scored 0.11 to 0.27, and one from a video on the TV 0 to 0.07.
const LOW_WAKE_MIN_SCORE = 0.1
const TICK_MS = 200

// Words a Spanish sentence does not end on: joining words, articles, prepositions and pronouns before a verb.
// A pause after one ("Quiero que…") is you thinking, not the end of what you say.
const HANGING_WORDS = new Set(
  (
    'que y e o u ni pero porque aunque como cuando donde si mientras pues entonces ' +
    'de del a al en con sin para por sobre entre hasta desde hacia según contra ' +
    'el la los las lo un una unos unas mi mis tu tus su sus este esta estos estas ese esa esos esas ' +
    'se me te le les nos muy más'
  ).split(' '),
)

/** Whether the words so far hang, waiting for more: they end in a hanging word, a comma, a colon or an ellipsis. */
function looksUnfinished(text) {
  const trimmed = String(text ?? '').trim()
  if (trimmed === '') return false
  if (/[,:;…]$|\.\.\.$/.test(trimmed)) return true
  if (/[.!?]["»)\]]*$/.test(trimmed)) return false
  const word = trimmed.split(/\s+/).at(-1).toLowerCase().replace(/[^\p{L}]/gu, '')
  return HANGING_WORDS.has(word)
}

function createVoice({
  ear,
  openDictation,
  readKey,
  publish,
  now = Date.now,
  // Silence after speech that ends a dictation.
  silenceMs = 2_000,
  // The same when the words so far hang ("Quiero que…", looksUnfinished): a pause to think.
  pauseMs = 4_000,
  // Silence from the start, with no speech, that drops it.
  noSpeechMs = 10_000,
  // The same for a reply, opened by itself once an answer is read: shorter, as nobody asked for it.
  replyNoSpeechMs = 5_000,
  // The longest dictation.
  maxMs = 60_000,
  // The page chimes as a dictation opens; what the microphone hears this long is neither sent nor taken for speech.
  chimeMs = 300,
  // After the window stops speaking, "Narsil" is still taken for its own voice this long: the recognizer's delay.
  speakingTailMs = 3_000,
  // Where each "Narsil" heard and what was done with it go, for MASTERMIND_VOICE_LOG.
  trace = () => {},
}) {
  let earState = { ear: 'off' }
  // The window reads aloud. While the piece it plays says "Narsil", and speakingTailMs after, the ear hears its own
  // voice say it, so the word opens nothing; otherwise "Narsil" said over it is yours, and stops it.
  let isSpeaking = false
  let wakeSaidUntil = -Infinity
  const endWakeSaid = () => {
    if (wakeSaidUntil === Infinity) wakeSaidUntil = now() + speakingTailMs
  }
  // The ear's voice ticks of the last few seconds: { at, isTalking }.
  let ticks = []
  let dictation // { phase, startedAt, lastVoiceAt, hasSpoken, queue, handle, isEndWanted, isStreaming, isReply, text }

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

  // A reply nobody asked for says nothing when it cannot open.
  function begin({ isReply = false } = {}) {
    if (isReply && dictation) return
    if (earState.ear !== 'ready') return isReply ? undefined : fail('no-ear')
    if (dictation) return
    const key = readKey()
    if (!key) return isReply ? undefined : fail('no-key')
    const current = { phase: 'connecting', startedAt: now(), lastVoiceAt: now(), hasSpoken: false, queue: [], isStreaming: true, isReply }
    dictation = current
    ear.stream(true)
    showState()
    openDictation({
      key,
      language: earState.language,
      onText: text => {
        current.text = text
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
    if (at - current.startedAt < chimeMs) return
    if (isTalking) {
      current.hasSpoken = true
      current.lastVoiceAt = at
    }
    if (at - current.startedAt >= maxMs) return finish(current)
    if (current.hasSpoken && at - current.lastVoiceAt >= (looksUnfinished(current.text) ? pauseMs : silenceMs)) return finish(current)
    if (!current.hasSpoken && at - current.startedAt >= (current.isReply ? replyNoSpeechMs : noSpeechMs)) {
      return cancel(current, current.isReply ? 'no-reply' : 'no-speech')
    }
  }

  // Whether a word heard now was a short burst of voice after a silence. A one-tick gap does not split a burst.
  function isolatedAt(at, { wordMaxMs, silenceBeforeMs, heardWithinMs } = CONFIRM_WORD) {
    const recent = ticks.filter(tick => at - tick.at <= heardWithinMs + wordMaxMs + silenceBeforeMs)
    let end = recent.length - 1
    while (end >= 0 && !recent[end].isTalking) end--
    if (end < 0 || at - recent[end].at > heardWithinMs) return false
    let start = end
    for (let i = end - 1, gap = 0; i >= 0; i--) {
      if (recent[i].isTalking) (start = i), (gap = 0)
      else if (++gap > 1) break
    }
    if (recent[end].at - recent[start].at + TICK_MS > wordMaxMs) return false
    const before = recent.filter(tick => tick.at < recent[start].at && tick.at >= recent[start].at - silenceBeforeMs)
    return before.length >= silenceBeforeMs / TICK_MS - 1 && before.every(tick => !tick.isTalking)
  }

  // "Narsil" heard: rejected by the recognizer, inside other talk (a video, people nearby), or in the window's own
  // voice, it opens nothing. Said over the window reading something else it needs no silence before it: the window's
  // voice fills that silence.
  function wake(event) {
    let refused
    if (!WAKE_CONFIDENCES.has(event.confidence)) refused = `not sure enough (${event.confidence ?? 'unknown'})`
    else if (event.confidence === 'Low' && typeof event.raw === 'number' && event.raw < LOW_WAKE_MIN_SCORE) refused = `not sure enough (Low, ${event.raw})`
    else if (now() < wakeSaidUntil) refused = 'the window is saying it'
    else if (!isSpeaking && !isolatedAt(now(), event.confidence === 'Low' ? UNSURE_WAKE_WORD : WAKE_WORD)) refused = 'not said on its own'
    if (refused) return trace(`wake refused: ${refused}`)
    trace('wake taken')
    begin()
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
    // The microphone muted: the ear stops, so nothing hears you, and a dictation is dropped; unmuted, it starts again.
    mute(isOn) {
      if (isOn === (earState.ear === 'muted')) return
      if (!isOn) return this.start()
      ear.stop()
      if (dictation) cancel(dictation)
      earState = { ear: 'muted' }
      showState()
    },
    // The microphone button: starts a dictation, or ends the one going on. { reply: true }, after an
    // answer is read: starts one only when none goes on.
    dictate({ reply = false } = {}) {
      if (reply) return begin({ isReply: true })
      if (dictation && (dictation.phase === 'connecting' || dictation.phase === 'listening')) return finish(dictation)
      begin()
    },
    state,
    // Whether the window is reading aloud now.
    speaking(isOn) {
      if (isSpeaking && !isOn) endWakeSaid()
      isSpeaking = isOn === true
    },
    // The piece the window starts playing: one that says "Narsil" guards the word until speakingTailMs after it ends.
    saying(text) {
      const plain = String(text ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
      if (SAYS_WAKE.test(plain)) wakeSaidUntil = Infinity
      else endWakeSaid()
    },
    // One of the ear's events; a muted ear's last ones count for nothing.
    hear(event) {
      if (earState.ear === 'muted') return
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
          if (dictation) {
            if (event.word === 'wake') trace('wake refused: a dictation is going on')
            return
          }
          if (event.word === 'wake') return wake(event)
          return publish({ type: 'confirm', confidence: CONFIDENCES.has(event.confidence) ? event.confidence : 'Low', isolated: isolatedAt(now(), CONFIRM_WORD) })
        case 'voice': {
          const at = now()
          ticks = [...ticks.filter(tick => at - tick.at <= 10_000), { at, isTalking: event.talking === true }]
          return onVoice(event.talking)
        }
        case 'audio': {
          const current = dictation
          if (!current || now() - current.startedAt < chimeMs) return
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

module.exports = { createVoice, looksUnfinished }
