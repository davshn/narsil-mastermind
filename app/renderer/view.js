// The page's choices that need no DOM: which session the window shows and
// how a session reads in the selector.

const DOING = { error: 'con error', waiting: 'te espera', working: 'trabajando', done: 'terminó', idle: 'en reposo' }

/**
 * The session the window shows, and what it keeps for the next poll. It stays on the session chosen (picked, asked
 * for by voice, or the first it showed) while the hub knows it; else it takes the hub's first, which the hub sorts by
 * need (an error, then waiting on you, then working) and then by the latest, and stays on that one. A session asked
 * for (`awaited`: { sessionId, until }) that the hub does not know yet is shown as soon as it does, until `until`.
 */
export function nextShown({ sessions, chosen, awaited, now }) {
  const isKnown = id => sessions.some(s => s.sessionId === id)
  if (awaited && isKnown(awaited.sessionId)) {
    chosen = awaited.sessionId
    awaited = undefined
  } else if (awaited && now > awaited.until) {
    awaited = undefined
  }
  const shown = sessions.find(s => s.sessionId === chosen) ?? sessions[0]
  return { shown, chosen: shown?.sessionId ?? chosen, awaited }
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
