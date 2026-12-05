// Changing the session shown by voice: a dictation that starts with «ve a la
// conversación» or «cambia a la conversación» and names a session shows it
// instead of being sent; «sigue la que
// más me necesita» goes back to following the hub. A name that fits several
// is read with them numbered, and «la dos» picks one. No DOM: app.js applies it.
import { NUMBERS, answerFrom, plain, spokenName } from './approve.js'
import { AUTO, sessionDoing, sessionName } from './view.js'

// How long a numbered choice waits for its number.
const CHOICE_MS = 30_000
// The most sessions read as numbered: «la seis» is the last number an answer takes.
const CHOICES_MAX = NUMBERS.length
// The shortest part of a name that picks a session.
const NAME_MIN = 3
const COUNTS = ['', 'una', 'dos', 'tres', 'cuatro', 'cinco', 'seis']

// «conversación» is required, so a message that starts with «ve a» and holds a session's name is still a message.
const SWITCH = /^(?:cambia|cambiate|ve) a (?:la )?conversacion (.+)$/
const FOLLOW = /^(?:sigue|vuelve a seguir) la que mas (?:me |te )?necesita$|^vuelve al automatico$/
// Words before a name that are not part of it: «la conversación de narsil-pet».
const LEADING = new Set(['la', 'el', 'de', 'del'])
const ORCHESTRATOR = new Set(['orquestadora', 'orquestador'])

/** Lowercase letters and digits only, with Gemini's spellings of «Narsil» as one: «narcil pet» is «narsilpet». */
const compact = text => plain(String(text ?? '')).replace(/\bnar ?[sc]il\b/g, 'narsil').replace(/ /g, '')

/** The names a session answers to: its title, its folder's name, and «orquestadora» for the orchestrator. */
function namesOf(session) {
  const folder = session.cwd.split(/[\\/]/).filter(Boolean).pop()
  return [session.title, folder, ...(session.role === 'orchestrator' ? [...ORCHESTRATOR] : [])].filter(Boolean).map(compact)
}

/**
 * What a dictation asks of the session shown: { to } a session's id, or AUTO to follow the hub again; { choices }
 * when the name fits several sessions; undefined when it is a message, as any that names no session is.
 */
export function switchFrom(text, sessions) {
  const said = plain(String(text ?? '')).replace(/^nar ?[sc]il /, '')
  if (FOLLOW.test(said)) return { to: AUTO }
  const asked = SWITCH.exec(said)
  if (!asked) return undefined
  const words = asked[1].split(' ')
  while (words.length > 1 && LEADING.has(words[0])) words.shift()
  const name = compact(words.join(' '))
  if (name.length < NAME_MIN) return undefined
  const exact = sessions.filter(session => namesOf(session).includes(name))
  const fits = exact.length > 0 ? exact : sessions.filter(session => namesOf(session).some(known => known.includes(name)))
  if (fits.length === 0) return undefined
  return fits.length === 1 ? { to: fits[0].sessionId } : { choices: fits }
}

/** The page's voice switch: dictation() shows the session a dictation names, and says whether it took it. */
export function createSwitcher({ speak, show, now = Date.now }) {
  // { sessions, question, until }: a numbered choice waiting for its number.
  let choice

  function goTo(id, sessions, shownId) {
    if (id === AUTO) {
      show(AUTO)
      return speak('Sigo la que más te necesita.')
    }
    const session = sessions.find(s => s.sessionId === id)
    if (!session) return speak('Esa sesión ya no está.')
    const name = spokenName(sessionName(session))
    if (id === shownId) return speak(`Ya estás en ${name}.`)
    show(id)
    speak(`Ahora veo ${name}.`)
  }

  function choose(fits) {
    if (fits.length > CHOICES_MAX) return speak(`Hay ${fits.length} con ese nombre: dime más de él.`)
    // Each label is unique, so two sessions of one folder are told apart by their number.
    const labels = fits.map((session, i) => `${sessionName(session)} (${i + 1})`)
    choice = { ids: fits.map(session => session.sessionId), labels, question: { options: labels.map(label => ({ label })), multiSelect: false }, until: now() + CHOICE_MS }
    const read = fits.map((session, i) => `${NUMBERS[i]}: ${spokenName(sessionName(session))}, ${sessionDoing(session)}.`)
    speak(`Hay ${COUNTS[fits.length]} con ese nombre. ${read.join(' ')} ¿Cuál? Dicta su número.`)
  }

  return {
    /** Whether the dictation was for the switch, then done; sessions are the hub's, shownId the session shown. */
    dictation(text, sessions, shownId) {
      const waiting = choice
      choice = undefined
      if (waiting && now() <= waiting.until) {
        const picked = answerFrom(waiting.question, String(text ?? '')).chosen
        if (picked.length === 1) {
          goTo(waiting.ids[waiting.labels.indexOf(picked[0])], sessions, shownId)
          return true
        }
      }
      const asked = switchFrom(text, sessions)
      if (!asked) return false
      if (asked.choices) choose(asked.choices)
      else goTo(asked.to, sessions, shownId)
      return true
    },
  }
}
