// Approving by voice: the window reads a waiting permission aloud and «Confirmo»
// approves it; it reads a question with its options, a dictation answers it,
// the answer is read back, and «Confirmo» sends it. What is not read whole is
// never approved by voice, and «Confirmo» counts only for the ask just read,
// after its reading, while the session still waits, and when the recognizer is
// sure of it: anything else is background. Denying is left to the card, or to
// the 30 seconds running out.
//
// The ear hears the window's own voice, so a reading never says the two words:
// an ask that holds «Confirmo» is left to its card, «Narsil» is spelled out (and
// left out of session names), and the rest of the reading waits while an ask
// waits for «Confirmo» or for its answer.
import { ALLOW, ASK_WAIT_MS, answersFrom, questionsOf } from './asks.js'

/** After a reading ends, a «Confirmo» this soon is its echo through the speakers, not you. */
export const CONFIRM_GRACE_MS = 1_000
/** The longest permission detail read aloud; a longer one is approved on its card. */
export const SUMMARY_MAX = 400
/** Least time left to read a permission and hear «Confirmo», and to read, dictate, read back and confirm. */
export const PERMISSION_MIN_MS = 8_000
export const QUESTION_MIN_MS = 15_000
/** How sure the recognizer must be of «Confirmo». */
const SURE = new Set(['High', 'Medium'])

export const NUMBERS = ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Seis', 'Siete', 'Ocho', 'Nueve', 'Diez']
const NUMBER_WORDS = new Map(
  [
    ['uno', 'una', 'primero', 'primera', 'primer', '1'],
    ['dos', 'segundo', 'segunda', '2'],
    ['tres', 'tercero', 'tercera', 'tercer', '3'],
    ['cuatro', 'cuarto', 'cuarta', '4'],
    ['cinco', 'quinto', 'quinta', '5'],
    ['seis', 'sexto', 'sexta', '6'],
    ['siete', 'septimo', 'septima', 'setimo', 'setima', '7'],
    ['ocho', 'octavo', 'octava', '8'],
    ['nueve', 'noveno', 'novena', '9'],
    ['diez', 'decimo', 'decima', '10'],
  ].flatMap((words, index) => words.map(word => [word, index])),
)
// Words around a number that do not change which option it names.
const FILLERS = new Set(['la', 'el', 'lo', 'las', 'los', 'opcion', 'numero', 'y', 'e', 'de', 'con', 'quiero', 'elijo', 'me', 'quedo'])

/** Lowercase, without accents or punctuation, single spaces. */
export const plain = text =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** Whether text holds «Confirmo» in any form (Confirmó, confirmo). */
const hasConfirm = text => plain(String(text ?? '')).includes('confirm')
/** «Narsil» (and the ear's other spellings of it) spelled out, so the ear does not take it for the wake word. */
export const spellWake = text => text.replace(/nar\s?[sc]il/gi, word => word.replace(/\s/g, '').toUpperCase().split('').join(' '))
/** A session's name as read: without «Narsil», which is the wake word; never «Confirmo». */
export const spokenName = name => {
  const left = String(name ?? '').replace(/nar\s?[sc]il[\s_-]*/gi, '').replace(/ · /g, ', ').trim()
  return left && !hasConfirm(left) ? left : 'una sesión'
}

const oneLine = text => spellWake(String(text ?? '').replace(/`/g, '').replace(/\s+/g, ' ').trim())
const sentence = text => (/[.!?…:;]$/.test(text) ? text : `${text}.`)
const msLeft = (ask, now) => (ask.openEnded === true ? Infinity : typeof ask.openedAt === 'number' ? ask.openedAt + ASK_WAIT_MS - now : 0)
/** For this long after a question closed while it waited for its answer, a dictation is taken as that late answer. */
export const LATE_MS = 20_000
export const LATE = 'Esa pregunta ya se cerró: no envié tu respuesta.'
const DEAF = 'El micrófono está silenciado:'

/**
 * What is read for a permission, whether it holds the whole of what is approved, and if not why: 'long', or
 * 'words' when it holds «Confirmo».
 */
export function permissionSpeech(name, ask) {
  name = spokenName(name)
  const tool = hasConfirm(ask.tool) ? 'una herramienta' : oneLine(ask.tool) || 'una herramienta'
  const summary = oneLine(ask.summary)
  if (summary.length > SUMMARY_MAX) return { text: `${name} pide permiso para ${tool}. Es largo para leerlo: míralo en su tarjeta.`, isWhole: false, reason: 'long' }
  if (hasConfirm(ask.tool) || hasConfirm(ask.summary)) return { text: `${name} pide permiso para ${tool}. Lleva una palabra de voz: míralo en su tarjeta.`, isWhole: false, reason: 'words' }
  return { text: summary ? `${name} pide permiso para ${tool}: ${sentence(summary)} ¿Lo apruebas?` : `${name} pide permiso para ${tool}. ¿Lo apruebas?`, isWhole: true }
}

/** What is read for a question: its text and its options, numbered as you can answer them; undefined if it holds «Confirmo». */
export function questionSpeech(name, question) {
  if (hasConfirm(question.question) || question.options.some(option => hasConfirm(option.label))) return undefined
  name = spokenName(name)
  const options = question.options.map((option, i) => `${NUMBERS[i] ?? i + 1}: ${sentence(oneLine(option.label))}`)
  const several = question.multiSelect ? ' Puedes elegir varias.' : ''
  return `${name} pregunta: ${sentence(oneLine(question.question))} ${options.join(' ')}${several} Dicta tu respuesta.`
}

/**
 * The options a dictated answer names, by number ("la dos", "segunda", "3") or by label (without what is in
 * brackets, such as "(Recomendado)"), as `{ chosen, other }` for `answersFrom`. A single choice must name
 * exactly one; whatever names none, or too many, is the written answer.
 */
export function answerFrom(question, text) {
  const said = plain(text)
  const written = { chosen: [], other: text.trim() }
  const words = said.split(' ').filter(word => word && !FILLERS.has(word))
  const labels = question.options.map(option => option.label)
  let picked
  if (words.length > 0 && words.every(word => NUMBER_WORDS.has(word))) {
    const indexes = [...new Set(words.map(word => NUMBER_WORDS.get(word)))]
    if (indexes.some(i => i >= labels.length)) return written
    picked = indexes.sort((a, b) => a - b)
  } else {
    const names = labels.map(label => plain(label.replace(/\([^)]*\)/g, ' ')))
    picked = names.flatMap((name, i) => (name && ` ${said} `.includes(` ${name} `) ? [i] : []))
    // "Sí, push y PR" also holds "Sí": the longest label that holds the others is the one named.
    if (!question.multiSelect && picked.length > 1) {
      const longest = picked.reduce((a, b) => (names[b].length > names[a].length ? b : a))
      picked = picked.every(i => ` ${names[longest]} `.includes(` ${names[i]} `)) ? [longest] : []
    }
  }
  if (picked.length === 0 || (!question.multiSelect && picked.length !== 1)) return written
  return { chosen: picked.map(i => labels[i]), other: '' }
}

const CARD_NOTES = {
  muted: 'La voz está silenciada: respóndelo aquí.',
  deaf: 'El micrófono está silenciado: respóndelo aquí.',
  long: 'Es largo para leerlo: respóndelo aquí.',
  time: 'Sin tiempo para leerlo: respóndelo aquí.',
  several: 'Por voz va una pregunta a la vez: respóndelas aquí.',
  failed: 'No se pudo leer en voz alta: respóndelo aquí.',
  refused: 'No se pudo enviar: respóndelo aquí.',
  words: 'Lleva una palabra de voz: respóndelo aquí.',
  changed: 'Cambió mientras se leía: respóndelo aquí.',
}

/** The line on the card the voice is on, for a step of `onStep`; undefined for none. */
export function approvalNote(step, detail) {
  switch (step) {
    case 'reading':
      return 'Leyendo en voz alta…'
    case 'confirm':
      return detail === undefined ? 'Di «Confirmo» para aprobarlo.' : `Respondo: ${detail}. Di «Confirmo» para enviarlo.`
    case 'answer':
      return 'Di «Narsil» y dicta tu respuesta.'
    case 'sending':
      return 'Enviando…'
    case 'card':
      return CARD_NOTES[detail] ?? 'Respóndelo aquí.'
    default:
      return undefined
  }
}

/**
 * The voice's approvals, one ask at a time, oldest first.
 * - speak(text) reads ahead of anything else and resolves 'done', 'failed', 'stopped' or 'muted';
 * - reply(askId, answer) resolves whether the hub took it;
 * - hold(isHeld) holds the rest of the reading while an ask waits for «Confirmo» or for its answer;
 * - canHear() says whether the microphone can hear an answer: muted, an ask is read with where to answer it;
 * - onStep(askId, step, detail) follows the ask the voice is on: 'reading', 'confirm' (detail: the answer
 *   read back), 'answer', 'sending', 'sent', 'card' (detail: why), or undefined when it left.
 * Feed it the pending asks (asks), each «Confirmo» heard (confirm) and each dictation (dictation, which says
 * whether it answered a question).
 */
export function createApprover({ speak, reply, nameOf, now = Date.now, onStep = () => {}, hold = () => {}, listen = () => {}, canHear = () => true }) {
  const seen = new Set()
  // When a question that waited for its spoken answer closed without it (out of time, or gone from the hub).
  let closedAt
  // { ask, content, question?, phase: 'reading' | 'confirm' | 'answer' | 'sending', answer?, readEndedAt? }
  let current
  let isHolding = false
  const setHold = value => {
    if (isHolding === value) return
    isHolding = value
    hold(value)
  }
  // What was read is what is approved: an ask whose content changes under its id is not that ask.
  const contentOf = ask => JSON.stringify([ask.sessionId, ask.kind, ask.tool, ask.summary, ask.questions, ask.openedAt])

  const leave = (on, step, detail) => {
    if (current === on) {
      current = undefined
      setHold(false)
    }
    onStep(on.ask.id, step, detail)
  }

  // Reads text for the ask the voice is on; then() runs only if it is still on it.
  function read(on, text, then) {
    on.phase = 'reading'
    onStep(on.ask.id, 'reading', undefined)
    void Promise.resolve(speak(text))
      .catch(() => 'failed')
      .then(result => {
        if (current === on) then(result)
      })
  }

  // After a whole reading, the ask waits for «Confirmo».
  function arm(on, detail) {
    on.phase = 'confirm'
    on.readEndedAt = now()
    setHold(true)
    onStep(on.ask.id, 'confirm', detail)
  }

  // The question waits for its dictated answer.
  function waitAnswer(on) {
    on.phase = 'answer'
    setHold(true)
    onStep(on.ask.id, 'answer', undefined)
  }

  function startPermission(ask) {
    if (msLeft(ask, now()) < PERMISSION_MIN_MS) return void onStep(ask.id, 'card', 'time')
    const on = { ask, content: contentOf(ask), answer: ALLOW }
    current = on
    const { text, isWhole, reason } = permissionSpeech(nameOf(ask.sessionId), ask)
    if (isWhole && !canHear()) return read(on, `${text.replace(/ ¿Lo apruebas\?$/, '')} ${DEAF} apruébalo en su tarjeta.`, () => leave(on, 'card', 'deaf'))
    read(on, text, result => (result === 'done' && isWhole ? arm(on) : leave(on, 'card', isWhole ? result : reason)))
  }

  function startQuestion(ask) {
    if (msLeft(ask, now()) < QUESTION_MIN_MS) return void onStep(ask.id, 'card', 'time')
    const questions = questionsOf(ask)
    const on = { ask, content: contentOf(ask), question: questions[0] }
    current = on
    const name = spokenName(nameOf(ask.sessionId))
    if (questions.length !== 1) {
      const text = questions.length === 0 ? `${name} pregunta algo que se responde en Claude.` : `${name} tiene ${questions.length} preguntas: respóndelas en su tarjeta.`
      return read(on, text, () => leave(on, 'card', 'several'))
    }
    const text = questionSpeech(name, on.question)
    if (text === undefined) return read(on, `${name} pregunta algo con una palabra de voz: respóndelo en su tarjeta.`, () => leave(on, 'card', 'words'))
    if (!canHear()) return read(on, `${name} pregunta: ${sentence(oneLine(on.question.question))} ${DEAF} respóndelo en su tarjeta.`, () => leave(on, 'card', 'deaf'))
    // Read whole, the microphone opens for the answer; a dictation started while it read (and cut it short) answers it too.
    read(on, text, result => {
      if (result !== 'done' && result !== 'stopped') return leave(on, 'card', result)
      waitAnswer(on)
      if (result === 'done') listen()
    })
  }

  return {
    /** The asks now pending, from the hub. */
    asks(list) {
      const byId = new Map(list.map(ask => [ask.id, ask]))
      // Answered on its card, or the session stopped waiting.
      if (current && !byId.has(current.ask.id)) {
        if (current.question && (current.phase === 'answer' || current.phase === 'confirm')) closedAt = now()
        leave(current, undefined, undefined)
      }
      else if (current && contentOf(byId.get(current.ask.id)) !== current.content) leave(current, 'card', 'changed')
      for (const ask of [...list].sort((a, b) => (a.openedAt ?? 0) - (b.openedAt ?? 0))) {
        if (current) return
        if (seen.has(ask.id)) continue
        seen.add(ask.id)
        if (ask.kind === 'permission') startPermission(ask)
        else startQuestion(ask)
      }
    },
    /** A «Confirmo» heard; true when it sent the ask's answer. */
    confirm(event) {
      const on = current
      // A word on its own, that the recognizer is sure of: not background talk landing on it.
      if (!on || on.phase !== 'confirm' || !SURE.has(event?.confidence) || event.isolated !== true) return false
      const at = now()
      if (at < on.readEndedAt + CONFIRM_GRACE_MS || msLeft(on.ask, at) <= 0) return false
      on.phase = 'sending'
      onStep(on.ask.id, 'sending', undefined)
      void Promise.resolve(reply(on.ask.id, on.answer))
        .catch(() => false)
        .then(isTaken => {
          if (isTaken) leave(on, 'sent', undefined)
          else leave(on, 'card', 'refused')
          void Promise.resolve(speak(isTaken ? (on.question ? 'Enviado.' : 'Aprobado.') : 'No se pudo enviar.')).catch(() => {})
        })
      return true
    },
    /** A dictation's text; true when it answered the question waiting for it (it then is not sent elsewhere). */
    dictation(text) {
      const on = current
      if (typeof text !== 'string') return false
      const isWaiting = on?.question !== undefined && (on.phase === 'answer' || on.phase === 'confirm')
      // A late answer goes nowhere: not to the session as a message, which it was not meant as.
      const isLate = isWaiting ? msLeft(on.ask, now()) <= 0 : closedAt !== undefined && now() - closedAt <= LATE_MS
      if (isLate) {
        if (isWaiting) leave(on, undefined, undefined)
        closedAt = undefined
        void Promise.resolve(speak(LATE)).catch(() => {})
        return true
      }
      if (!isWaiting) return false
      const pick = answerFrom(on.question, text)
      const picks = Object.create(null)
      picks[on.question.question] = pick
      const answers = answersFrom([on.question], picks)
      if (answers === undefined) return false
      on.answer = { answers }
      const said = pick.chosen.length > 0 ? pick.chosen.join(' y ') : pick.other
      if (hasConfirm(said)) return read(on, 'Esa respuesta lleva una palabra de voz: respóndela en su tarjeta.', () => leave(on, 'card', 'words')), true
      // A dictation that cut the read-back short answers it again.
      read(on, `Respondo: ${sentence(oneLine(said))} ¿Lo envío?`, result => {
        if (result === 'done') arm(on, said)
        else if (result === 'stopped') waitAnswer(on)
        else leave(on, 'card', result)
      })
      return true
    },
  }
}
