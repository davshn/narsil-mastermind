// Changing the session shown by voice: a dictation that asks for «la
// conversación» of a session («ve a la conversación pet», «cambiar la
// conversación de Narsil Mastermind») shows it instead of being sent; «sigue
// la que más me necesita» goes back to following the hub. A name that fits several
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
// Asked as «ve a la conversación X», «cambia(r) (a) la conversación (de) X» or «cambia(r) de conversación a X».
const SWITCH = [/^(?:cambia|cambiar|cambiate|ve) (?:a )?(?:la )?conversacion (.+)$/, /^cambiar? de conversacion a (.+)$/]
const FOLLOW = /^(?:sigue|vuelve a seguir) la que mas (?:me |te )?necesita$|^vuelve al automatico$/
// Words before a name that are not part of it: «la conversación de narsil-pet».
const LEADING = new Set(['la', 'el', 'de', 'del'])
// Words inside a name said that are not part of it: «robot de narsil».
const FILLERS = new Set(['la', 'el', 'los', 'las', 'de', 'del', 'y', 'e', 'a', 'al', 'en', 'con'])
const ORCHESTRATOR = new Set(['orquestadora', 'orquestador'])

/** Lowercase words without accents, with Gemini's spellings of «Narsil» (narcil, narciss, nar sil) as «narsil». */
const spelled = text => plain(String(text ?? '')).replace(/\bnar ?[sc]{1,2}i[sl]{0,2}\b/g, 'narsil')
/** Without spaces: «narcil pet» is «narsilpet». */
const compact = text => spelled(text).replace(/ /g, '')

/**
 * The names a session answers to: its title, its folder's name, the repository a worktree belongs to (the folder
 * before .claude), and «orquestadora» for the orchestrator.
 */
function namesOf(session) {
  const parts = session.cwd.split(/[\\/]/).filter(Boolean)
  const repository = parts.lastIndexOf('.claude') > 0 ? parts[parts.lastIndexOf('.claude') - 1] : undefined
  return [session.title, parts.at(-1), repository, ...(session.role === 'orchestrator' ? [...ORCHESTRATOR] : [])].filter(Boolean)
}

/** Edits from one word to the other. */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** Whether a word said is a session's word as Gemini may write it: cut short («robo»), or a letter or two off. */
function fits(said, known) {
  if (said === known || (said.length >= NAME_MIN && known.startsWith(said)) || (known.length >= 4 && said.startsWith(known))) return true
  const shorter = Math.min(said.length, known.length)
  return shorter >= 4 && distance(said, known) <= (shorter >= 7 ? 2 : 1)
}

/**
 * What a dictation asks of the session shown: { to } a session's id, or AUTO to follow the hub again; { choices }
 * when the name fits several sessions; undefined when it is a message, as any that names no session is.
 *
 * The name said is looked for, in this order, until some session has it: as a whole name; inside a name, written
 * together («master mind»); every word of it in one session's words, as Gemini may write them; any of its words.
 */
export function switchFrom(text, sessions) {
  const said = plain(String(text ?? '')).replace(/^nar ?[sc]{1,2}i[sl]{0,2} /, '')
  if (FOLLOW.test(said)) return { to: AUTO }
  const asked = SWITCH.map(pattern => pattern.exec(said)).find(Boolean)
  if (!asked) return undefined
  const words = asked[1].split(' ')
  while (words.length > 1 && LEADING.has(words[0])) words.shift()
  const name = compact(words.join(' '))
  if (name.length < NAME_MIN) return undefined
  const saidWords = spelled(words.join(' ')).split(' ').filter(word => word.length >= NAME_MIN && !FILLERS.has(word))
  const wordsOf = session => namesOf(session).flatMap(known => spelled(known).split(' '))
  const has = word => session => wordsOf(session).some(known => fits(word, known))
  const tries = [
    session => namesOf(session).map(compact).includes(name),
    session => namesOf(session).some(known => compact(known).includes(name)),
    session => saidWords.length > 0 && saidWords.every(word => has(word)(session)),
    session => saidWords.some(word => has(word)(session)),
  ]
  for (const named of tries) {
    const found = sessions.filter(named)
    if (found.length > 0) return found.length === 1 ? { to: found[0].sessionId } : { choices: found }
  }
  return undefined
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
