// Opening a new conversation by voice: «abre una conversación en anduril», or «… en anduril para arreglar el
// login», names a repository of the projects folder. The window asks a conversation of Claude to start an
// independent session there, and follows the session that appears in that folder. No DOM: app.js applies it.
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

/** What the conversation that opens it is told: start an independent session there, show it, and nothing else. */
export function openOrder(repo, task) {
  const first = task ?? 'Espera instrucciones del dueño.'
  return [
    `Abre una conversación nueva e independiente en \`${repo.path}\`, pedida por voz desde la ventana de Narsil Mastermind:`,
    `1. \`start_session\` con initiation "user_asked", context "fresh", cwd \`${repo.path}\`, use_worktree false, title "${task ? first.slice(0, 55) : `Conversación nueva en ${repo.name}`}", prompt «${first}» y background «Conversación abierta por voz desde la ventana de Narsil Mastermind en el repositorio ${repo.name}; el dueño la dirige directamente desde ahí.».`,
    '2. `open_session_in` con esa sesión y target "focus"; si no se puede, con target "split".',
    '3. `detach_session` con esa sesión, para que no dependa de esta conversación.',
    'No hagas nada más y responde en una línea.',
  ].join('\n')
}

/** What another conversation is told when the window removes a session: archive it in the Claude app, nothing else. */
export function archiveOrder({ sessionId, name }) {
  return [
    `Archiva la sesión \`${sessionId}\` (${name}), quitada desde la ventana de Narsil Mastermind:`,
    `\`archive_session\` con session_id "${sessionId}" y reason "Quitada desde Narsil Mastermind".`,
    'No hagas nada más y responde en una línea.',
  ].join('\n')
}

const folderOf = cwd => String(cwd ?? '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()

/** The session to follow: one the window did not know before, working in that folder or in a worktree of it. */
export function newSessionIn(sessions, { path, known }) {
  const folder = folderOf(path)
  return sessions.find(session => !known.has(session.sessionId) && (folderOf(session.cwd) === folder || folderOf(session.cwd).startsWith(`${folder}\\`)))
}
