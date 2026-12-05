// The plan's limits at the top of the window: how much of the 5-hour and the weekly limit is used, and when each
// resets. Every session reads them and sends them with its report. No DOM: app.js draws them.
import { BRAKE_PERCENT } from './warnings.js'

const NAMES = { five_hour: '5 h', seven_day: 'Semanal' }
// The 5-hour limit first, then the weekly one, then any other the plan has.
const ORDER = ['five_hour', 'seven_day']

// The 5-hour limit resets within the day: its hour says it. The weekly one says its day too.
const hourOf = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' })
const dayAndHourOf = new Intl.DateTimeFormat('es', { weekday: 'short', hour: '2-digit', minute: '2-digit' })
const timeOf = (iso, kind) => (kind === 'five_hour' ? hourOf : dayAndHourOf).format(new Date(iso))

/**
 * Each limit as shown: { kind, text, percent, isHigh }, at the spending brake or past it when high. Sessions read
 * the limits a little apart, so for each kind the highest reading of the current period (the latest reset time)
 * stands; a reading of a period that already reset does not.
 */
export function planLimits(sessions, { formatTime = timeOf } = {}) {
  const byKind = new Map()
  for (const limit of sessions.flatMap(session => (Array.isArray(session.limits) ? session.limits : []))) {
    const held = byKind.get(limit.kind)
    const period = limit.resetsAt ?? ''
    const heldPeriod = held?.resetsAt ?? ''
    if (!held || period > heldPeriod || (period === heldPeriod && limit.percentUsed > held.percentUsed)) byKind.set(limit.kind, limit)
  }
  const rank = kind => (ORDER.includes(kind) ? ORDER.indexOf(kind) : ORDER.length)
  return [...byKind.values()]
    .sort((a, b) => rank(a.kind) - rank(b.kind))
    .map(limit => {
      const resets = limit.resetsAt ? ` · se reinicia ${formatTime(limit.resetsAt, limit.kind)}` : ''
      return { kind: limit.kind, text: `${NAMES[limit.kind] ?? limit.kind}: ${limit.percentUsed} %${resets}`, percent: limit.percentUsed, isHigh: limit.percentUsed >= BRAKE_PERCENT }
    })
}
