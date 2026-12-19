// Opening a new conversation by voice: «abre una conversación en anduril», or «… en anduril para arreglar el
// login», names a repository of the projects folder. The Claude app opens a draft of a new conversation
// there, and the window follows the session that appears in that folder. No DOM: app.js applies it.
import { plain } from './approve.js'
import { compact, fits, spelled } from './switch.js'

// «conversación» is required, so «abre el archivo» is still a message.
const OPEN = /^(?:abre|abreme|abrir|crea|creame|crear|inicia|iniciar|empieza|empezar) (?:una )?(?:nueva )?conversacion(?: nueva)? en (.+)$/
// Words before a name that are not part of it: «en el repositorio anduril».
export const LEADING = new Set(['el', 'la', 'repositorio', 'repo', 'carpeta', 'proyecto', 'de', 'del'])
const NAME_MIN = 3

/** The repository said: by its whole name, inside its name written together, or by each word as Gemini may write it. */
export function repoNamed(name, repos) {
  const words = spelled(name).split(' ').filter(word => word.length >= NAME_MIN)
  const known = repo => spelled(repo.name).split(' ')
  const tries = [
    repo => compact(repo.name) === compact(name),
    repo => compact(repo.name).includes(compact(name)),
    repo => words.length > 0 && words.every(word => known(repo).some(k => fits(word, k))),
  ]
  for (const named of tries) {
    const found = repos.filter(named)
    if (found.length > 0) return found.length === 1 ? found[0] : undefined
  }
  return undefined
}

// What sends the draft just opened when it is dictated: «Narsil, confirmo», «envíala».
const SENDS_DRAFT = /^(?:si )?(?:confirmo|enviala|envialo|mandala|mandalo)$/

/** Whether a dictation asks to send the draft just opened. */
export function sendsDraftFrom(text) {
  return SENDS_DRAFT.test(plain(String(text ?? '')).replace(/^nar ?[sc]{1,2}i[sl]{0,2} /, ''))
}

// What opens a pull request of the shown conversation's repository: «abre el PR 59», «ábreme el pull request número 7».
const OPENS_PR = /^(?:abre|abreme|abrir|muestra|muestrame) (?:el |la )?(?:pr|p r|pe erre|pull request|pul request) (?:numero )?(\d{1,9})$/

/** The number of the pull request a dictation asks to open, or undefined when it asks something else. */
export function prFrom(text) {
  const asked = OPENS_PR.exec(plain(String(text ?? '')).replace(/^nar ?[sc]{1,2}i[sl]{0,2} /, ''))
  return asked ? Number(asked[1]) : undefined
}

// What starts a voice call with Claude in the shown conversation: «llama a Claude», «abre la llamada (con Claude)».
// The whole dictation must be the request, so «llama a Claude para que revise el login» is still a message.
const CALLS = [/^(?:llama|llamame|llamar) a claude$/, /^llamame$/, /^(?:abre|abrir|inicia|iniciar|empieza|empezar|haz) (?:una |la )?llamada(?: con claude)?$/]

/** Whether a dictation asks for a voice call with Claude. */
export function callFrom(text) {
  const said = plain(String(text ?? '')).replace(/^nar ?[sc]{1,2}i[sl]{0,2} /, '')
  return CALLS.some(pattern => pattern.test(said))
}

// What marks the call button under the mouse: «el botón de llamada está aquí», «marca el botón de llamada».
const MARKS_CALL = [/^(?:el )?boton de (?:la )?llamada (?:esta )?aqui$/, /^marca (?:el )?boton de (?:la )?llamada$/]

/** Whether a dictation marks the call button under the mouse. */
export function marksCallFrom(text) {
  const said = plain(String(text ?? '')).replace(/^nar ?[sc]{1,2}i[sl]{0,2} /, '')
  return MARKS_CALL.some(pattern => pattern.test(said))
}

/** Why no call opens in a session: 'none' without one, 'waiting' while a permission or question shows in it; else undefined. */
export function callRefusedFor(session) {
  if (!session) return 'none'
  return session.status === 'waiting' ? 'waiting' : undefined
}

/**
 * What a dictation asks: { repo, task? } to open a conversation in a repository, { unknown } when its name fits none
 * or several, undefined when it is a message.
 */
export function openFrom(text, repos) {
  const said = plain(String(text ?? '')).replace(/^nar ?[sc]{1,2}i[sl]{0,2} /, '')
  const asked = OPEN.exec(said)
  if (!asked) return undefined
  const words = asked[1].split(' para ')[0].split(' ')
  while (words.length > 1 && LEADING.has(words[0])) words.shift()
  const name = words.join(' ')
  const repo = repoNamed(name, repos)
  if (!repo) return { unknown: name }
  const task = /\sen\s.+?\spara\s+(.+)$/i.exec(String(text))?.[1]?.trim()
  return task ? { repo, task } : { repo }
}

const folderOf = cwd => String(cwd ?? '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()

/** The session to follow: one the window did not know before, working in that folder or in a worktree of it. */
export function newSessionIn(sessions, { path, known }) {
  const folder = folderOf(path)
  return sessions.find(session => !known.has(session.sessionId) && (folderOf(session.cwd) === folder || folderOf(session.cwd).startsWith(`${folder}\\`)))
}
