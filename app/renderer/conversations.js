// The window's Conversaciones: every session the hub knows, as narsil-pet lists them. Its state (TRABAJANDO,
// TE NECESITA, TERMINADA, PARADA, ERROR), its name, how full its context window is and how long its prompt cache
// lasts. The session shown goes first; the rest by need. No DOM: app.js draws the rows.
import { sessionName } from './view.js'

export const STATES = {
  error: 'ERROR',
  waiting: 'TE NECESITA',
  working: 'TRABAJANDO',
  done: 'TERMINADA',
  idle: 'PARADA',
}
const RANK = { error: 0, waiting: 1, working: 2, done: 3, idle: 4 }
// narsil-pet's context colors: amber from 60 %, red from 85 %.
const HIGH_AT = 60
const FULL_AT = 85

/**
 * What a session waits on you for counts as TE NECESITA: a permission or a question, a report that needs a decision
 * or is blocked, a question its last wrap_up left, or a card of the Claude app waiting for your click.
 */
export function stateOf(session) {
  if (session.status === 'error') return 'error'
  const isWaiting =
    session.status === 'waiting' ||
    session.report === 'needs-decision' ||
    session.report === 'blocked' ||
    Boolean(session.next?.ask) ||
    Boolean(session.approval)
  if (isWaiting) return 'waiting'
  return STATES[session.status] ? session.status : 'idle'
}

/** 82k, 1M, 1.2M. */
export function tokensLabel(tokens) {
  if (tokens >= 1_000_000) return `${Number((tokens / 1_000_000).toFixed(1))}M`
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}k`
  return String(tokens)
}

/** The context's fill, its color level and its tokens over the window, when the session reported it. */
export function contextOf(context) {
  if (!context || typeof context.percent !== 'number') return undefined
  const level = context.percent >= FULL_AT ? 'full' : context.percent >= HIGH_AT ? 'high' : 'ok'
  const note = typeof context.tokens === 'number' && context.window > 0 ? `${tokensLabel(context.tokens)} / ${tokensLabel(context.window)}` : undefined
  return { percent: context.percent, level, ...(note ? { note } : {}) }
}

/** «Caché: 42 min» while the prompt cache lasts, «Caché fría» once it went cold; nothing while none is kept. */
export function cacheText(cache, now) {
  if (!cache || typeof cache.endsAt !== 'number') return undefined
  const left = Math.ceil((cache.endsAt - now) / 60_000)
  return left > 0 ? `Caché: ${left} min` : 'Caché fría'
}

/** The cache as a row has room for it: «🧊 42 min», «🧊 fría». */
export function cacheShort(text) {
  return text === 'Caché fría' ? '🧊 fría' : text.replace(/^Caché: /, '🧊 ')
}

/** The rows, the session shown first and then by need, each keeping the hub's order among its equals. */
export function conversationRows(sessions, shownId, now) {
  const rows = sessions.map((session, at) => {
    const state = stateOf(session)
    const context = contextOf(session.context)
    const cache = cacheText(session.cache, now)
    return {
      sessionId: session.sessionId,
      name: sessionName(session, sessions),
      isShown: session.sessionId === shownId,
      isOrchestrator: session.role === 'orchestrator',
      state,
      label: STATES[state],
      ...(context ? { context } : {}),
      ...(cache ? { cache } : {}),
      at,
    }
  })
  rows.sort((a, b) => Number(b.isShown) - Number(a.isShown) || RANK[a.state] - RANK[b.state] || a.at - b.at)
  return rows.map(({ at, ...row }) => row)
}
