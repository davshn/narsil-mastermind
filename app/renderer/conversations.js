// The window's Conversaciones: every session the hub knows, as narsil-pet lists them. Its state (TRABAJANDO,
// TE NECESITA, TERMINADA, PARADA, ERROR), its name, how full its context window is and how long its prompt cache
// lasts. Each row keeps its place, the order the sessions first came in. No DOM: app.js draws the rows.
import { sessionName } from './view.js'

export const STATES = {
  error: 'ERROR',
  waiting: 'TE NECESITA',
  working: 'TRABAJANDO',
  done: 'TERMINADA',
  idle: 'PARADA',
}
// The places kept, more than the conversations of a long day.
const ORDER_KEPT = 200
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

/** The order the rows keep: the places already given, then each new session at the end, in the hub's order. */
export function keptOrder(order, sessions) {
  const placed = new Set(order)
  const added = sessions.map(session => session.sessionId).filter(id => !placed.has(id))
  return [...order, ...added].slice(-ORDER_KEPT)
}

/** The rows, each in its kept place, so a change of state or of the session shown moves none. */
export function conversationRows(sessions, shownId, now, order = []) {
  const placeOf = new Map(keptOrder(order, sessions).map((id, at) => [id, at]))
  return sessions
    .map(session => {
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
      }
    })
    .sort((a, b) => placeOf.get(a.sessionId) - placeOf.get(b.sessionId))
}

/**
 * The conversation a swipe goes to: the one after the shown one in the list as it shows ('next') or before it
 * ('previous'); the first with none shown; undefined past the list's ends.
 */
export function neighborOf(rows, direction) {
  if (!Array.isArray(rows) || rows.length === 0 || (direction !== 'next' && direction !== 'previous')) return undefined
  const shown = rows.findIndex(row => row.isShown)
  if (shown < 0) return rows[0].sessionId
  return rows[shown + (direction === 'next' ? 1 : -1)]?.sessionId
}
