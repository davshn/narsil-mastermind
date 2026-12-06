// The briefing when you come back («Mientras no estabas…»): what changed in the sessions between the snapshot taken
// when you left and the hub's sessions now. Plain templates, no model, no DOM: app.js shows it and reads it aloud.
import { planLimits } from './limits.js'
import { sessionName } from './view.js'
import { waitingSaid } from './warnings.js'

const hourOf = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' })

/** What the briefing compares of each session, small and plain enough to keep in localStorage. */
export function snapshotOf(sessions, at) {
  return {
    at,
    sessions: sessions.map(session => ({
      sessionId: session.sessionId,
      name: sessionName(session),
      status: session.status,
      ...(session.report ? { report: session.report } : {}),
      ...(session.ci ? { ci: { pr: session.ci.pr, failing: [...session.ci.failing], pending: session.ci.pending } } : {}),
    })),
  }
}

/** The snapshot of when you left: the newest taken at or before that time, else the oldest kept. */
export function pickSnapshot(snapshots, leftAt) {
  const before = snapshots.filter(snapshot => snapshot.at <= leftAt)
  return before.at(-1) ?? snapshots[0]
}

const isSnapshot = value => Boolean(value) && Number.isFinite(value.at) && Array.isArray(value.sessions)
const isReady = ci => Boolean(ci) && ci.failing.length === 0 && ci.pending === 0

/**
 * What changed since the snapshot, most urgent first: what waits on you, what finished, left the hub, failed or
 * opened, failing CI, pull requests ready for your review, and then the limits. { since, lines }, or undefined when
 * nothing changed: limits alone are no news.
 */
export function briefing(before, sessions, { formatTime = at => hourOf.format(new Date(at)) } = {}) {
  if (!isSnapshot(before)) return undefined
  const was = new Map(before.sessions.map(session => [session.sessionId, session]))
  const now = new Set(sessions.map(session => session.sessionId))
  const waits = []
  const done = []
  const errors = []
  const opened = []
  const ci = []
  const ready = []
  for (const session of sessions) {
    const name = sessionName(session)
    const prev = was.get(session.sessionId)
    const wait = waitingSaid(name, session)
    if (wait) {
      if (!prev || wait !== waitingSaid(name, prev)) waits.push(wait)
    } else if (session.status === 'done' && prev && prev.status !== 'done') done.push(`${name} terminó.`)
    else if (session.status === 'error' && prev?.status !== 'error') errors.push(`${name} tiene un error.`)
    else if (!prev) opened.push(`Se abrió ${name}.`)

    const pr = session.ci
    if (pr && pr.failing.length > 0 && !(prev?.ci && prev.ci.pr === pr.pr && prev.ci.failing.length > 0)) {
      ci.push(`${name}: falla el CI del PR #${pr.pr} (${pr.failing.join(', ')}).`)
    } else if (isReady(pr) && !(prev?.ci?.pr === pr.pr && isReady(prev.ci))) {
      ready.push(`${name}: el PR #${pr.pr} pasó el CI y espera tu revisión.`)
    }
  }
  const gone = before.sessions.filter(session => !now.has(session.sessionId)).map(session => `${session.name} ya no está en el hub: terminó o se cerró.`)
  const lines = [...waits, ...done, ...gone, ...errors, ...opened, ...ci, ...ready]
  if (lines.length === 0) return undefined
  const limits = planLimits(sessions).map(limit => limit.text)
  if (limits.length > 0) lines.push(`Límites: ${limits.join(', ')}.`)
  return { since: formatTime(before.at), lines }
}

/** The briefing as one text to read aloud. */
export const briefingText = ({ since, lines }) => `Mientras no estabas, desde las ${since}: ${lines.join(' ')}`
