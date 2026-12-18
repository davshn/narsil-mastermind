// The page's choices that need no DOM: which session the window shows and
// how a session reads in the selector.

const DOING = { error: 'con error', waiting: 'te espera', working: 'trabajando', done: 'terminó', idle: 'en reposo' }

/**
 * The session the window shows, and what it keeps for the next poll. It stays on the session chosen (picked, asked
 * for by voice, or the first it showed) while the hub knows it; else it takes the hub's first, which the hub sorts by
 * need (an error, then waiting on you, then working) and then by the latest, and stays on that one. A session asked
 * for (`awaited`: { sessionId, until }) that the hub does not know yet is shown as soon as it does, until `until`.
 * While `isHeld` (you write or dictate, isComposing) it changes by itself for nothing, so a message goes where you
 * wrote it: an ask waits, and a chosen session gone leaves none shown instead of the first.
 */
export function nextShown({ sessions, chosen, awaited, now, isHeld = false }) {
  const isKnown = id => sessions.some(s => s.sessionId === id)
  if (isHeld && chosen !== undefined) return { shown: sessions.find(s => s.sessionId === chosen), chosen, awaited }
  if (awaited && isKnown(awaited.sessionId)) {
    chosen = awaited.sessionId
    awaited = undefined
  } else if (awaited && now > awaited.until) {
    awaited = undefined
  }
  const shown = sessions.find(s => s.sessionId === chosen) ?? sessions[0]
  return { shown, chosen: shown?.sessionId ?? chosen, awaited }
}

const DICTATING = new Set(['connecting', 'listening', 'finishing'])

/** Whether you are writing or dictating a message: the box holds text, or a dictation is open. */
export const isComposing = ({ dictation, draft } = {}) => DICTATING.has(dictation) || String(draft ?? '').trim() !== ''

const WORKTREES_SUFFIX = '-worktrees'

/**
 * Where a session runs: its repository and, in a worktree, the worktree's folder. A worktree is one the Claude app
 * keeps in <repository>/.claude/worktrees/<name>, or one beside the repository in <repository>-worktrees/<name>.
 */
export function placeOf(cwd) {
  const parts = String(cwd ?? '').split(/[\\/]/).filter(Boolean)
  const folder = parts.at(-1)
  const claude = parts.length - 3
  if (claude > 0 && parts[claude] === '.claude' && parts[claude + 1] === 'worktrees') return { repository: parts[claude - 1], worktree: folder }
  const parent = parts.at(-2) ?? ''
  if (parent.length > WORKTREES_SUFFIX.length && parent.endsWith(WORKTREES_SUFFIX)) return { repository: parent.slice(0, -WORKTREES_SUFFIX.length), worktree: folder }
  return { repository: folder }
}

/**
 * Its repository's name, else the start of its id; a title other than its folder's name (the mod sends that one)
 * wins. Among `sessions`, one whose repository another shares also says its worktree.
 */
export function sessionName(session, sessions = []) {
  const { repository, worktree } = placeOf(session.cwd)
  const folder = worktree ?? repository
  if (session.title && session.title !== folder) return session.title
  if (!repository) return session.sessionId.slice(0, 8)
  const isShared = sessions.some(other => other.sessionId !== session.sessionId && placeOf(other.cwd).repository === repository)
  return worktree && isShared ? `${repository} · ${worktree}` : repository
}

/** What it is doing, in words: «trabajando», «te espera»… */
export function sessionDoing(session) {
  if (session.status === 'idle' && session.paused === true) return 'detenida'
  return DOING[session.status] ?? session.status
}

/**
 * The prompt the chat offers for the session: the one its Claude app suggests, unless a message went to it while that
 * same suggestion was up (`passed`: session id → that suggestion), which its next turn soon clears.
 */
export function suggestionFor(session, passed) {
  const suggestion = typeof session?.suggestion === 'string' ? session.suggestion : undefined
  return suggestion && passed.get(session.sessionId) !== suggestion ? suggestion : undefined
}

/** The reply the session is writing, to show after its chat: only while its turn runs and once it has text. */
export function liveText(session, live) {
  if (session?.running !== true || typeof live?.text !== 'string' || !live.text.trim()) return undefined
  return live.text
}

/** The commands a slash at the start of the box offers: those whose name begins with what follows it, then those that hold it. */
export function commandMatches(commands, value, max = 8) {
  const typed = /^\/(\S*)$/.exec(value)
  if (!typed) return []
  const part = typed[1].toLowerCase()
  const starting = commands.filter(c => c.name.toLowerCase().startsWith(part))
  const holding = commands.filter(c => !c.name.toLowerCase().startsWith(part) && c.name.toLowerCase().includes(part))
  return [...starting, ...holding].slice(0, max)
}

/** Whether a key sends the chat's message, as in the Claude app: Enter, unless Shift breaks the line or a character is being composed. */
export function sendsOnEnter({ key, shiftKey = false, isComposing = false }) {
  return key === 'Enter' && !shiftKey && !isComposing
}

/** Whether a key takes the suggestion into the box, as in the Claude app: the right arrow or Tab, the box empty. */
export function takesSuggestion({ key, value, suggestion, shiftKey = false, isComposing = false }) {
  if (!suggestion || value !== '' || isComposing) return false
  return key === 'ArrowRight' || (key === 'Tab' && !shiftKey)
}

/** What the session's message for Reanudar says. */
export const RESUME_TEXT = 'Continúa donde lo dejaste.'

/** The chat's Detener or Reanudar: 'stop' while a turn of it runs, 'resume' once its last turn was stopped. */
export function pauseAction(session) {
  if (session?.running === true) return 'stop'
  if (session?.status === 'idle' && session.paused === true) return 'resume'
  return undefined
}

/** Whether a newly read chat differs from the one drawn. */
/**
 * Whether the chat goes to its end once drawn: always when it shows another conversation than the one drawn
 * (`drawn` and `shown` are session ids), so a switch opens on the latest; within one, only when it was `below` 40
 * pixels or less from the end already, so reading higher up is never pulled down.
 */
export function scrollsToEnd({ drawn, shown, below }) {
  return drawn !== shown || below < 40
}

export function chatChanged(drawn, read) {
  if (drawn.length !== read.length) return true
  return read.some((m, i) => m.at !== drawn[i].at || m.from !== drawn[i].from || m.text !== drawn[i].text)
}
