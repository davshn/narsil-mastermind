// What Warnings says about the orchestration, from the sessions the hub lists:
// the spending brake, sessions waiting on you, failing CI and branches behind.
// Plain text, no DOM; panels.js draws it beside what the project needs.
import { sessionName } from './view.js'

/** The 80 % of narsil-boss's spending brake, on any plan limit. */
export const BRAKE_PERCENT = 80

const LIMIT_NAMES = { five_hour: 'de 5 horas', seven_day: 'semanal' }

const timeOf = iso =>
  new Intl.DateTimeFormat('es', { weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

const commits = count => `${count} ${count === 1 ? 'commit' : 'commits'}`

function brake(sessions, formatTime) {
  // The limits are the account's: the newest reading any session sent stands for all.
  const newest = [...sessions].filter(s => Array.isArray(s.limits) && s.limits.length > 0).sort((a, b) => b.at - a.at)[0]
  return (newest?.limits ?? [])
    .filter(limit => limit.percentUsed >= BRAKE_PERCENT)
    .map(limit => {
      const name = LIMIT_NAMES[limit.kind] ?? limit.kind
      const resets = limit.resetsAt ? ` (se reinicia ${formatTime(limit.resetsAt)})` : ''
      return `Freno de gasto: el límite ${name} va al ${limit.percentUsed} %${resets}. No abras sesiones nuevas y pausa las que trabajan.`
    })
}

/** What a session waits on you for, in words; undefined when it waits on nothing. */
export function waitingSaid(name, { status, report, approval }) {
  // The app's own approval card: only a click in Claude answers it.
  if (approval) return `${name} espera que apruebes en la app de Claude: ${approval}.`
  if (status === 'waiting') return `${name} espera tu respuesta a un permiso o una pregunta.`
  if (report === 'needs-decision') return `${name} espera una decisión.`
  if (report === 'blocked') return `${name} está bloqueada.`
  return undefined
}

const waiting = session => waitingSaid(sessionName(session), session)

function failing(session) {
  const ci = session.ci
  if (!ci || ci.failing.length === 0) return undefined
  return `${sessionName(session)}: falla el CI del PR #${ci.pr} (${ci.failing.join(', ')}).`
}

function behind(session) {
  const branch = session.branch
  if (!branch || branch.behind === 0) return undefined
  const name = sessionName(session)
  if (branch.behind === null) return `${name}: la rama ${branch.name} no tiene lo último de ${branch.base}.`
  if (branch.name === branch.base) return `${name}: ${branch.base} va ${commits(branch.behind)} detrás de origin/${branch.base}.`
  return `${name}: la rama ${branch.name} va ${commits(branch.behind)} detrás de ${branch.base}.`
}

/** The orchestration's warnings, most urgent first: the brake, what waits on you, failing CI, branches behind. */
export function orchestrationWarnings(sessions, { formatTime = timeOf } = {}) {
  const each = read => sessions.map(read).filter(Boolean)
  return [...brake(sessions, formatTime), ...each(waiting), ...each(failing), ...each(behind)]
}
