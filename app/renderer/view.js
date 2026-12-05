// The page's choices that need no DOM: which session the window follows and
// how a session reads in the selector.

/** The selector's value for "follow the session that most needs you". */
export const AUTO = ''

const DOING = { error: 'con error', waiting: 'te espera', working: 'trabajando', done: 'terminó', idle: 'en reposo' }

/**
 * The session the window shows: the one the person picked while the hub still knows it, else the hub's first,
 * which it sorts by need (an error, then waiting on you, then working) and then by the latest.
 */
export function pickSession(sessions, chosen) {
  return sessions.find(s => s.sessionId === chosen) ?? sessions[0]
}

/** Its title, else its folder's name, else the start of its id. */
export function sessionName(session) {
  const folder = session.cwd.split(/[\\/]/).filter(Boolean).pop()
  return session.title || folder || session.sessionId.slice(0, 8)
}

/** What it is doing, in words: «trabajando», «te espera»… */
export function sessionDoing(session) {
  return DOING[session.status] ?? session.status
}

/** Its name, whether it is the orchestrator, then what it is doing. */
export function sessionLabel(session) {
  const role = session.role === 'orchestrator' ? ' · orquestadora' : ''
  return `${sessionName(session)}${role} · ${sessionDoing(session)}`
}

/** Whether a newly read chat differs from the one drawn. */
export function chatChanged(drawn, read) {
  if (drawn.length !== read.length) return true
  return read.some((m, i) => m.at !== drawn[i].at || m.from !== drawn[i].from || m.text !== drawn[i].text)
}
