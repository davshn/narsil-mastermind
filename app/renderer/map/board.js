// The board each session's map draws: the operations the mod sends through the
// hub (begin, finish, background, settle, skill, clear-faults, agent-done,
// turn-end, reset), applied as narsil-check's map applies them. Ported from
// narsil-check's hooks/map/board.ts and hooks.ts, themselves from lot-map's
// hooks/board.ts and hooks/feed.ts (https://github.com/alexeyw/lot-map, MIT,
// Copyright (c) 2026 Aleksei Volodin). Every function here is pure; the times
// are the hub's, from each event's `at`.
import { STATIONS } from './stations.js'

const KEEP = 80
/** Background tasks still running kept beyond the newest KEEP entries: the newest of them. */
const KEEP_BACKGROUND = 16
const CREW = 12
/** A background task that has not reported back in this long is closed at the end of a turn. */
export const BACKGROUND_MAX_MS = 60 * 60_000

const STATION_IDS = new Set(STATIONS.map(s => s.id))
const STATUSES = new Set(['run', 'ok', 'err', 'block'])
const FROM = new Set(['core', 'agents', 'inbound'])
const MARKS = new Set(['switch', 'done'])

export const emptyBoard = () => ({ entries: [], counts: {} })
/** The board of a session with no events yet: one shared value, so an idle map is not redrawn. */
const NONE = Object.freeze(emptyBoard())

const isBackground = e => e.status === 'run' && e.task !== undefined
const isFault = status => status === 'err' || status === 'block'
const oneMore = (faults, station) => ({ ...faults, [station]: (faults?.[station] ?? 0) + 1 })
const close = (e, status, at) => ({ ...e, status, endedAt: at })

/** The newest entries, and beside them the newest KEEP_BACKGROUND background tasks still going, however long ago they started. */
function kept(entries) {
  const from = entries.length - KEEP
  if (from <= 0) return entries
  const older = entries.slice(0, from).filter(isBackground).slice(-KEEP_BACKGROUND)
  return [...older, ...entries.slice(from)]
}

/** Closes the background tasks that have not reported back in BACKGROUND_MAX_MS: a notification that never came. */
const expired = (entries, at) => entries.map(e => (isBackground(e) && at - e.startedAt >= BACKGROUND_MAX_MS ? close(e, 'ok', at) : e))

function begin(b, op, at) {
  if (typeof op.id !== 'string' || !STATION_IDS.has(op.station) || typeof op.label !== 'string') return b
  if (b.entries.some(e => e.id === op.id)) return b
  const status = STATUSES.has(op.status) ? op.status : 'run'
  const entry = {
    id: op.id,
    station: op.station,
    label: op.label,
    from: FROM.has(op.from) ? op.from : 'core',
    startedAt: at,
    status,
    ...(status !== 'run' ? { endedAt: at } : {}),
    ...(typeof op.agentId === 'string' ? { agentId: op.agentId } : {}),
    ...(MARKS.has(op.mark) ? { mark: op.mark } : {}),
  }
  const counted = op.uncounted !== true
  return {
    ...b,
    ...(typeof op.model === 'string' ? { model: op.model } : {}),
    ...(typeof op.step === 'number' ? { step: op.step } : {}),
    ...(entry.mark === 'switch' ? { switchedAt: at } : {}),
    entries: kept([...b.entries, entry]),
    counts: counted ? { ...b.counts, [entry.station]: (b.counts[entry.station] ?? 0) + 1 } : b.counts,
    // What a hook brought to memory unasked is counted apart from what was asked for.
    ...(entry.station === 'memory' && entry.from === 'inbound' && counted ? { pushed: (b.pushed ?? 0) + 1 } : {}),
    // An interrupted turn lands on the person's own station and is no fault of anything.
    ...(isFault(status) && entry.station !== 'you' ? { faults: oneMore(b.faults, entry.station) } : {}),
    ...(entry.agentId !== undefined && !(b.agents ?? []).includes(entry.agentId)
      ? { agents: [...(b.agents ?? []), entry.agentId].slice(-CREW) }
      : {}),
  }
}

/** Closes the one open entry `match` finds, as a fault when the status is one. */
function closeOne(b, match, status, at, patch = {}) {
  const open = b.entries.find(e => e.status === 'run' && match(e))
  if (open === undefined || !STATUSES.has(status) || status === 'run') return b
  return {
    ...b,
    ...patch,
    entries: b.entries.map(e => (e === open ? close(e, status, at) : e)),
    ...(isFault(status) ? { faults: oneMore(b.faults, open.station) } : {}),
  }
}

function skill(b, op, at) {
  if (typeof op.label !== 'string') return b
  // A skill the model called is already on the map as its tool call; this one is a typed slash command.
  if (b.entries.some(e => e.station === 'skills' && e.status === 'run' && e.label === op.label)) return b
  const entry = { id: `skill-${at}-${b.entries.length}`, station: 'skills', label: op.label, from: 'core', startedAt: at, endedAt: at, status: 'ok' }
  return { ...b, entries: kept([...b.entries, entry]), counts: { ...b.counts, skills: (b.counts.skills ?? 0) + 1 } }
}

/** The board after one operation from the hub. What makes no sense leaves it as it was. */
export function apply(b, op) {
  const at = typeof op.at === 'number' ? op.at : Date.now()
  switch (op.kind) {
    case 'reset':
      return emptyBoard()
    case 'begin':
      return begin(b, op, at)
    case 'finish':
      return closeOne(b, e => e.id === op.id, op.status, at, typeof op.context === 'number' ? { context: op.context } : {})
    case 'background':
      if (typeof op.task !== 'string') return b
      return { ...b, entries: b.entries.map(e => (e.id === op.id && e.status === 'run' ? { ...e, task: op.task } : e)) }
    case 'settle':
      return typeof op.task === 'string' ? closeOne(b, e => e.task === op.task, op.status, at) : b
    case 'skill':
      return skill(b, op, at)
    case 'clear-faults':
      return b.faults === undefined ? b : { ...b, faults: {} }
    case 'agent-done': {
      const id = op.agentId
      if (typeof id !== 'string') return b
      return {
        ...b,
        agents: (b.agents ?? []).filter(a => a !== id),
        entries: b.entries.map(e => (e.status === 'run' && (e.agentId === id || e.task === id) ? close(e, 'ok', at) : e)),
      }
    }
    case 'turn-end':
      // An interrupted call never reports back; left alone its entry would pulse for the rest of the session.
      return { ...b, entries: expired(b.entries, at).map(e => (e.status === 'run' && e.from === 'core' && e.task === undefined ? close(e, 'ok', at) : e)) }
    default:
      return b
  }
}

/** A board per session, fed from the hub's events in order; `since` is the last event applied. */
export function createBoards() {
  let boards = new Map()
  let since = 0
  return {
    get since() {
      return since
    },
    take(events) {
      for (const event of events) {
        if (!(event.seq > since) || typeof event.sessionId !== 'string') continue
        since = event.seq
        boards.set(event.sessionId, apply(boards.get(event.sessionId) ?? emptyBoard(), event))
      }
    },
    of(sessionId) {
      return boards.get(sessionId) ?? NONE
    },
    /** A hub that started over numbers its events from 1 again: so must the window. */
    restart() {
      boards = new Map()
      since = 0
    },
  }
}
