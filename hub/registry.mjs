// What the hub knows: the sessions the mods report, the events that draw the
// work map, and the asks (permissions and questions) waiting for a reply.
// Plain state and rules, no HTTP: server.mjs turns requests into these calls.
import { createHash, randomUUID } from 'node:crypto'

// A folder named without giving its path: a hash of the path with forward slashes, no trailing slash, in lowercase.
// hooks/hub.ts makes it the same way.
export const folderHash = path =>
  createHash('sha256')
    .update(String(path).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase())
    .digest('hex')
    .slice(0, 16)

export const SESSION_ID = /^local_[A-Za-z0-9-]{1,64}$/
// What one session may leave waiting in the hub: messages its mod has not taken, and asks nobody answered.
const PROMPTS_MAX = 50
const ASKS_MAX = 20
const QUESTIONS_MAX = 10
const OPTIONS_MAX = 10
const STATUSES = new Set(['error', 'waiting', 'working', 'done', 'idle'])
// What comes first in the list: an error, then what needs you, then what works.
const PRIORITY = { error: 0, waiting: 1, working: 2, done: 3, idle: 4 }
// A session silent this long is dropped: long enough for one the app put to sleep.
const SESSION_FORGET_MS = 60 * 60_000
// The newest events kept for the map; older ones are not needed to draw it.
const EVENT_LIMIT = 2000
// How long an answered ask stays readable for the mod that opened it.
const ANSWERED_FORGET_MS = 60 * 60_000

const text = (value, max = 2000) => (typeof value === 'string' ? value.slice(0, max) : undefined)

// The fields a map event may carry: the board operations of narsil-check's map
// (begin, finish, settle...), already classified by the mod. Each is checked on
// its own; one of the wrong shape is dropped and the event kept.
const ID = /^[A-Za-z0-9_.:-]{1,100}$/
const oneOf = values => value => (values.includes(value) ? value : undefined)
const matching = pattern => value => (typeof value === 'string' && pattern.test(value) ? value : undefined)
const between = (min, max) => value => (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : undefined)
export const STATIONS = ['you', 'model', 'memory', 'files', 'shell', 'web', 'browser', 'agents', 'skills', 'hooks']
const EVENT_FIELDS = {
  tool: value => text(value, 200),
  id: matching(ID),
  station: oneOf(STATIONS),
  label: value => text(value, 500),
  from: oneOf(['core', 'agents', 'inbound']),
  status: oneOf(['run', 'ok', 'err', 'block']),
  agentId: matching(ID),
  task: matching(/^[A-Za-z0-9_-]{1,64}$/),
  mark: oneOf(['switch', 'done']),
  uncounted: value => (value === true ? true : undefined),
  model: value => text(value, 100),
  step: value => (Number.isInteger(value) ? between(0, 1_000_000)(value) : undefined),
  context: between(0, 100),
}
// What a session reports for Warnings, each field checked on its own and dropped
// when malformed: whether it is the orchestrator, the plan's limits, its last
// report's status, its pull request's checks, how far its branch is behind, and the
// question its last wrap_up left you, with the reply buttons the window shows, and
// what waits for your approval on a card of the Claude app.
const REPORTS = ['plan', 'working', 'needs-decision', 'blocked', 'done']
const FAILING_KEPT = 10
const count = max => value => (Number.isInteger(value) ? between(0, max)(value) : undefined)
const limitOf = value => {
  if (!value || typeof value !== 'object') return undefined
  const kind = matching(/^[a-z_]{1,40}$/)(value.kind)
  const percentUsed = between(0, 1000)(value.percentUsed)
  if (kind === undefined || percentUsed === undefined) return undefined
  const resetsAt = matching(/^[0-9T:.+Z-]{1,40}$/)(value.resetsAt)
  return { kind, percentUsed, ...(resetsAt === undefined ? {} : { resetsAt }) }
}
// The model a session runs on as the engine names it (an id or an alias), and the effort levels it takes.
const MODEL_NAME = /^[A-Za-z0-9._:[\]-]{1,100}$/
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
// A model the window may choose for a session: a Claude model id.
const MODEL_ID = /^claude-[a-z0-9-]{1,60}$/
// The conversation's task list (update_plan's steps, up to 12) with who runs each step, and Claude's own warnings.
const STEPS_MAX = 12
const NOTES_MAX = 10
const STEP_STATUSES = ['pending', 'in_progress', 'completed']
const RUNNERS = ['main', 'session', 'subagent']
const stepOf = value => {
  if (!value || typeof value !== 'object') return undefined
  const stepText = typeof value.text === 'string' && value.text.trim() ? value.text.slice(0, 200) : undefined
  const status = oneOf(STEP_STATUSES)(value.status)
  const runner = oneOf(RUNNERS)(value.runner)
  if (stepText === undefined || status === undefined || runner === undefined) return undefined
  const by = text(value.by, 100)
  return { text: stepText, status, runner, ...(by ? { by } : {}) }
}
// The files the session wrote or sent, the newest first: the window lists them in Archivos and checks each path itself.
const FILES_MAX = 100
const FILE_VIAS = ['written', 'sent']
const fileOf = value => {
  if (!value || typeof value !== 'object') return undefined
  const path = typeof value.path === 'string' && value.path && value.path.length <= 1000 && !value.path.includes('\0') ? value.path : undefined
  const at = count(1e15)(value.at)
  const via = oneOf(FILE_VIAS)(value.via)
  return path === undefined || at === undefined || via === undefined ? undefined : { path, at, via }
}
// The repository's open pull requests, each with a web address the window opens in the browser; [] when none is open.
const PRS_MAX = 10
const prOf = value => {
  if (!value || typeof value !== 'object') return undefined
  const number = Number.isInteger(value.number) ? between(1, 1e9)(value.number) : undefined
  const url = typeof value.url === 'string' && value.url.length <= 500 && /^https:\/\/\S+$/.test(value.url) ? value.url : undefined
  if (number === undefined || url === undefined) return undefined
  return { number, title: typeof value.title === 'string' ? value.title.slice(0, 200) : '', url, isDraft: value.isDraft === true }
}
// Ideas Claude proposed for the owner, by the id the window decides them by, and the project's open tasks in Anduril
// (or that Anduril could not be read).
const IDEA_ID = /^[A-Za-z0-9-]{1,40}$/
const PROPOSALS_MAX = 20
const TASKS_MAX = 30
const proposalOf = value => {
  if (!value || typeof value !== 'object' || !IDEA_ID.test(value.id ?? '')) return undefined
  const name = text(value.name, 120)?.trim()
  if (!name) return undefined
  const error = text(value.error, 200)?.trim()
  const project = typeof value.project === 'string' && /^[A-Za-z0-9._ -]{1,80}$/.test(value.project) ? value.project : undefined
  return { id: value.id, name, description: text(value.description, 1000) ?? '', ...(project ? { project } : {}), ...(error ? { error } : {}) }
}
const taskOf = value => {
  if (!value || typeof value !== 'object') return undefined
  const name = text(value.name, 120)?.trim()
  if (!name) return undefined
  return { name, description: text(value.description, 1000) ?? '', status: text(value.status, 20) ?? 'todo' }
}
const SESSION_FIELDS = {
  role: oneOf(['orchestrator']),
  model: matching(MODEL_NAME),
  effort: oneOf(EFFORTS),
  limits: value => {
    const kept = Array.isArray(value) ? value.slice(0, 5).map(limitOf).filter(Boolean) : []
    return kept.length > 0 ? kept : undefined
  },
  report: oneOf(REPORTS),
  paused: value => (value === true ? true : undefined),
  running: value => (value === true ? true : undefined),
  ci: value => {
    if (!value || typeof value !== 'object') return undefined
    const pr = Number.isInteger(value.pr) ? between(1, 1e9)(value.pr) : undefined
    const pending = count(1000)(value.pending)
    if (pr === undefined || pending === undefined || !Array.isArray(value.failing)) return undefined
    return { pr, failing: value.failing.filter(name => typeof name === 'string').slice(0, FAILING_KEPT).map(name => name.slice(0, 200)), pending }
  },
  branch: value => {
    if (!value || typeof value !== 'object') return undefined
    const name = text(value.name, 200)
    const base = text(value.base, 200)
    const behind = value.behind === null ? null : count(1_000_000)(value.behind)
    return name && base && behind !== undefined ? { name, base, behind } : undefined
  },
  proposals: value => {
    const kept = Array.isArray(value) ? value.slice(0, PROPOSALS_MAX).map(proposalOf).filter(Boolean) : []
    return kept.length > 0 ? kept : undefined
  },
  anduril: value => {
    if (!value || typeof value !== 'object') return undefined
    if (value.isDown === true) return { isDown: true }
    return Array.isArray(value.tasks) ? { tasks: value.tasks.slice(0, TASKS_MAX).map(taskOf).filter(Boolean) } : undefined
  },
  prs: value => (Array.isArray(value) ? value.slice(0, PRS_MAX).map(prOf).filter(Boolean) : undefined),
  steps: value => {
    const kept = Array.isArray(value) ? value.map(stepOf).filter(Boolean).slice(0, STEPS_MAX) : []
    return kept.length > 0 ? kept : undefined
  },
  approval: value => {
    const said = typeof value === 'string' ? value.trim().slice(0, 200) : ''
    return said || undefined
  },
  suggestion: value => {
    const said = typeof value === 'string' ? value.trim().slice(0, 300) : ''
    return said || undefined
  },
  next: value => {
    if (!value || typeof value !== 'object') return undefined
    const ask = typeof value.ask === 'string' ? value.ask.trim().slice(0, 300) : ''
    if (!ask) return undefined
    const replies = Array.isArray(value.replies) ? value.replies.filter(reply => typeof reply === 'string' && reply.trim()).map(reply => reply.trim().slice(0, 40)).slice(0, 2) : []
    return { ask, replies }
  },
  // How full the context window is (a whole percent, with its tokens and the window), and when the prompt cache the
  // last request left goes cold (ms since the epoch) with how many minutes it lasts.
  context: value => {
    if (!value || typeof value !== 'object') return undefined
    const percent = count(100)(value.percent)
    const window = Number.isInteger(value.window) ? between(1, 1e9)(value.window) : undefined
    if (percent === undefined || window === undefined) return undefined
    const tokens = count(1e9)(value.tokens)
    return { percent, ...(tokens === undefined ? {} : { tokens }), window }
  },
  cache: value => {
    if (!value || typeof value !== 'object') return undefined
    const endsAt = count(1e15)(value.endsAt)
    const minutes = Number.isInteger(value.minutes) ? between(1, 1440)(value.minutes) : undefined
    return endsAt === undefined || minutes === undefined ? undefined : { endsAt, minutes }
  },
  mood: oneOf(['greeting', 'idle', 'thinking', 'talking', 'reading', 'searching', 'writing', 'running', 'asking', 'scared', 'celebrating', 'failed']),
  xp: value => {
    if (!value || typeof value !== 'object') return undefined
    const total = count(1e12)(value.total)
    const level = Number.isInteger(value.level) ? between(1, 1e6)(value.level) : undefined
    const into = count(1e9)(value.into)
    const needed = Number.isInteger(value.needed) ? between(100, 1e9)(value.needed) : undefined
    const stage = Number.isInteger(value.stage) ? between(1, 5)(value.stage) : undefined
    if ([total, level, into, needed, stage].includes(undefined)) return undefined
    return { total, level, into, needed, stage }
  },
  notes: value => {
    const kept = Array.isArray(value) ? value.filter(note => typeof note === 'string' && note.trim()).map(note => note.slice(0, 300)).slice(0, NOTES_MAX) : []
    return kept.length > 0 ? kept : undefined
  },
  files: value => {
    const kept = Array.isArray(value) ? value.map(fileOf).filter(Boolean).slice(0, FILES_MAX) : []
    return kept.length > 0 ? kept : undefined
  },
}
// A session's chat: what you said and what Claude answered, the newest kept.
const CHAT_LIMIT = 200
const CHAT_TEXT_LIMIT = 100_000
const SPOKEN_LIMIT = 2000

// A refusal the server answers with its status code.
export class Refusal extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export function createRegistry(now = () => Date.now()) {
  const sessions = new Map()
  const events = []
  let lastSeq = 0
  const asks = new Map()
  // Readers waiting for an ask to settle, by ask id.
  const waiters = new Map()

  // The model and effort chosen in the window for a session, by id: { model?, effort? }, kept until changed.
  const choices = new Map()

  function forgetSilent() {
    for (const [id, entry] of sessions) {
      if (now() - entry.at <= SESSION_FORGET_MS) continue
      sessions.delete(id)
      choices.delete(id)
    }
  }

  function reportSession(data) {
    if (!data || typeof data !== 'object') throw new Refusal(400, 'bad session')
    if (typeof data.sessionId !== 'string' || !SESSION_ID.test(data.sessionId)) throw new Refusal(400, 'bad session id')
    if (!STATUSES.has(data.status)) throw new Refusal(400, 'bad status')
    const session = {
      sessionId: data.sessionId,
      cwd: text(data.cwd, 500) ?? '',
      title: text(data.title, 200) ?? '',
      status: data.status,
      at: now(),
    }
    for (const [key, check] of Object.entries(SESSION_FIELDS)) {
      const value = check(data[key])
      if (value !== undefined) session[key] = value
    }
    const isNew = !sessions.has(data.sessionId)
    sessions.set(data.sessionId, session)
    // A stop the turn did not live to take would end the next one.
    if (session.running !== true) {
      stops.delete(data.sessionId)
      lives.delete(data.sessionId)
    }
    return { isNew }
  }

  function listSessions() {
    forgetSilent()
    return [...sessions.values()]
      .sort((a, b) => PRIORITY[a.status] - PRIORITY[b.status] || b.at - a.at)
      .map(session => (choices.has(session.sessionId) ? { ...session, choice: choices.get(session.sessionId) } : session))
  }

  // A choice: { model, effort }, each a value or null for the session's own; one left out stays as it was.
  function choose(sessionId, data) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Refusal(400, 'bad choice')
    const choice = { ...(choices.get(sessionId) ?? {}) }
    for (const [key, check] of [['model', matching(MODEL_ID)], ['effort', oneOf(EFFORTS)]]) {
      if (!(key in data)) continue
      if (data[key] === null) {
        delete choice[key]
        continue
      }
      const value = check(data[key])
      if (value === undefined) throw new Refusal(400, `bad ${key}`)
      choice[key] = value
    }
    if (Object.keys(choice).length > 0) choices.set(sessionId, choice)
    else choices.delete(sessionId)
    return choice
  }

  function readChoice(sessionId) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    return choices.get(sessionId) ?? {}
  }

  function addEvent(sessionId, data) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    if (!data || typeof data !== 'object' || !text(data.kind, 40)) throw new Refusal(400, 'bad event')
    const event = { seq: ++lastSeq, sessionId, kind: text(data.kind, 40), at: now() }
    for (const [key, check] of Object.entries(EVENT_FIELDS)) {
      const value = check(data[key])
      if (value !== undefined) event[key] = value
    }
    events.push(event)
    if (events.length > EVENT_LIMIT) events.splice(0, events.length - EVENT_LIMIT)
    return event
  }

  function eventsSince(seq) {
    return events.filter(e => e.seq > seq)
  }

  // Prompts dictated for a session, kept until its mod takes them, each with an id the window can take it back by.
  const prompts = new Map()
  let promptSeq = 0
  // A message that reads as a slash command: while a turn runs it waits for the session to be idle.
  const SLASH = /^\/[^\s/]+(?:\s|$)/

  function queuePrompt(sessionId, data) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    const value = text(data?.text, 20_000)?.trim()
    if (!value) throw new Refusal(400, 'a prompt has text')
    if ((prompts.get(sessionId) ?? []).length >= PROMPTS_MAX) throw new Refusal(429, 'too many prompts')
    prompts.set(sessionId, [...(prompts.get(sessionId) ?? []), { id: `q${++promptSeq}`, text: value }])
  }

  /** Forgets a session the window removed, with what was chosen and queued for it; a new report brings it back. */
  function forgetSession(sessionId) {
    if (!sessions.delete(sessionId)) throw new Refusal(404, 'unknown session')
    choices.delete(sessionId)
    prompts.delete(sessionId)
    decisions.delete(sessionId)
    stops.delete(sessionId)
    lives.delete(sessionId)
    commandLists.delete(sessionId)
  }

  // The sessions the window asked to stop, until their mod takes it.
  const stops = new Set()

  function queueStop(sessionId) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    if (sessions.get(sessionId).running !== true) throw new Refusal(409, 'the session runs no turn')
    stops.add(sessionId)
  }

  function takeStop(sessionId) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    return { stop: stops.delete(sessionId) }
  }

  // The sessions the window asked to archive in the Claude app, until a mod takes one: the session's own at once, any
  // other once it waited ARCHIVE_ANY_MS (its own may not be running) and only while the session runs no turn, which the
  // app would refuse to archive; none once ARCHIVE_TTL_MS went by.
  const archives = new Map()
  const ARCHIVES_MAX = 50
  const ARCHIVE_ANY_MS = 15_000
  const ARCHIVE_TTL_MS = 5 * 60_000

  function queueArchive(data) {
    const sessionId = data?.sessionId
    if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) throw new Refusal(400, 'bad session id')
    if (!archives.has(sessionId) && archives.size >= ARCHIVES_MAX) throw new Refusal(429, 'too many archives waiting')
    archives.set(sessionId, now())
  }

  function takeArchives(sessionId) {
    if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) throw new Refusal(400, 'bad session id')
    const taken = []
    for (const [target, at] of archives) {
      const waited = now() - at
      if (waited > ARCHIVE_TTL_MS) archives.delete(target)
      else if (target === sessionId || (waited >= ARCHIVE_ANY_MS && sessions.get(target)?.running !== true)) {
        archives.delete(target)
        taken.push({ sessionId: target })
      }
    }
    return taken
  }

  // The window's decisions on proposed ideas, until the session's mod takes them.
  const decisions = new Map()
  const DECISIONS_MAX = 50

  function queueDecision(sessionId, data) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    if (!IDEA_ID.test(data?.id ?? '') || typeof data.approve !== 'boolean') throw new Refusal(400, 'a decision is an idea id and approve true or false')
    decisions.set(sessionId, [...(decisions.get(sessionId) ?? []), { id: data.id, approve: data.approve }].slice(-DECISIONS_MAX))
  }

  function takeDecisions(sessionId) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    const queued = decisions.get(sessionId) ?? []
    decisions.delete(sessionId)
    return queued
  }

  function takePrompts(sessionId, { keepSlash = false } = {}) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    const queued = prompts.get(sessionId) ?? []
    const kept = keepSlash ? queued.filter(p => SLASH.test(p.text)) : []
    if (kept.length > 0) prompts.set(sessionId, kept)
    else prompts.delete(sessionId)
    return queued.filter(p => !kept.includes(p))
  }

  function readQueue(sessionId) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    return prompts.get(sessionId) ?? []
  }

  function unqueuePrompt(sessionId, promptId) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    const queued = prompts.get(sessionId) ?? []
    if (!queued.some(p => p.id === promptId)) throw new Refusal(404, 'the mod already took it')
    const left = queued.filter(p => p.id !== promptId)
    if (left.length > 0) prompts.set(sessionId, left)
    else prompts.delete(sessionId)
  }

  const chats = new Map()
  // Each session's slash commands, in memory alone, for the window to offer as you type a slash.
  const commandLists = new Map()
  const COMMANDS_MAX = 500
  const COMMAND_NAME = /^[A-Za-z0-9][\w:.-]{0,63}$/

  function setCommands(sessionId, data) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    if (!Array.isArray(data?.commands)) throw new Refusal(400, 'commands is a list')
    const kept = data.commands
      .filter(c => c && typeof c === 'object' && COMMAND_NAME.test(c.name ?? ''))
      .map(c => ({ name: c.name, description: text(c.description, 200) ?? '' }))
      .slice(0, COMMANDS_MAX)
    commandLists.set(sessionId, kept)
  }

  function readCommands(sessionId) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    return commandLists.get(sessionId) ?? []
  }
  // Each running session's reply as written so far, in memory alone: Claude's answer in the chat replaces it.
  const lives = new Map()

  function setLive(sessionId, data) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    const value = text(data?.text, CHAT_TEXT_LIMIT)
    if (value === undefined) throw new Refusal(400, 'a live reply has text')
    if (value.trim()) lives.set(sessionId, value)
    else lives.delete(sessionId)
  }

  function readLive(sessionId) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    return { text: lives.get(sessionId) ?? '' }
  }

  function addChat(sessionId, data) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    if (data?.from !== 'you' && data?.from !== 'claude') throw new Refusal(400, 'from is you or claude')
    const value = text(data.text, CHAT_TEXT_LIMIT)
    if (!value?.trim()) throw new Refusal(400, 'a chat entry has text')
    const at = now()
    // An answer the session is summarizing for the window to read waits for that summary (setSpoken).
    const entry = { from: data.from, text: value, at, ...(data.from === 'claude' && data.summarizing === true ? { summarizing: true } : {}) }
    const chat = [...(chats.get(sessionId) ?? []), entry]
    chats.set(sessionId, chat.slice(-CHAT_LIMIT))
    if (data.from === 'claude') lives.delete(sessionId)
    return { at }
  }

  // The spoken summary of the answer sent at `at`; an empty one says there is none.
  function setSpoken(sessionId, data) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    if (typeof data?.at !== 'number' || typeof data.spoken !== 'string') throw new Refusal(400, 'a summary has at and spoken')
    const entry = (chats.get(sessionId) ?? []).find(item => item.at === data.at && item.from === 'claude')
    if (!entry) throw new Refusal(404, 'no answer at that time')
    delete entry.summarizing
    const spoken = text(data.spoken, SPOKEN_LIMIT)?.trim()
    if (spoken) entry.spoken = spoken
  }

  // The chat a session rebuilt from its own conversation, which holds everything the hub was sent: it replaces what
  // the hub held, so nothing shows twice. Its entries keep their order, one millisecond apart, before any sent later.
  // They are marked seeded, which the window does not read aloud, and keep the summary of an answer the hub held.
  function seedChat(sessionId, data) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    if (!Array.isArray(data?.entries)) throw new Refusal(400, 'a seed has entries')
    const kept = data.entries
      .filter(entry => (entry?.from === 'you' || entry?.from === 'claude') && text(entry.text, CHAT_TEXT_LIMIT)?.trim())
      .slice(-CHAT_LIMIT)
    const summaries = new Map((chats.get(sessionId) ?? []).filter(entry => entry.spoken).map(entry => [entry.text, entry.spoken]))
    const start = now() - kept.length
    chats.set(
      sessionId,
      kept.map((entry, i) => {
        const value = text(entry.text, CHAT_TEXT_LIMIT)
        const spoken = entry.from === 'claude' ? summaries.get(value) : undefined
        return { from: entry.from, text: value, at: start + i, seeded: true, ...(spoken ? { spoken } : {}) }
      }),
    )
    return { seeded: true }
  }

  function readChat(sessionId) {
    if (!sessions.has(sessionId)) throw new Refusal(404, 'unknown session')
    return chats.get(sessionId) ?? []
  }

  // The window beats while it is open; the mods wait for a voice reply only then.
  let windowBeat = -Infinity

  function beatWindow() {
    windowBeat = now()
  }

  function isWindowOpen(staleMs) {
    return now() - windowBeat <= staleMs
  }

  // The session the window is asked to show: the one that opened idea or orchestrator mode. Each ask has its own
  // id, so the window applies it once, even across a hub restart; it reads only the latest.
  let focus = null

  function focusOn(data) {
    if (typeof data?.sessionId !== 'string' || !SESSION_ID.test(data.sessionId)) throw new Refusal(400, 'bad session id')
    focus = { sessionId: data.sessionId, id: randomUUID(), at: now() }
  }

  function readFocus() {
    return focus && { sessionId: focus.sessionId, id: focus.id, ageMs: now() - focus.at }
  }

  function forgetAnswered() {
    for (const [id, entry] of asks) if (entry.state.status === 'answered' && now() - entry.answeredAt > ANSWERED_FORGET_MS) asks.delete(id)
  }

  // Open-ended: the session waits while the window is open, so the window shows no countdown.
  const openEnded = data => (data.openEnded === true ? { openEnded: true } : {})

  // The questions of an ask as the window shows them (app/renderer/asks.js): what has no text or no options is left
  // out, and the rest is cut to size.
  function questionsOf(value) {
    if (!Array.isArray(value)) return []
    return value
      .flatMap(q => {
        const question = text(q?.question)
        if (!question || !Array.isArray(q.options)) return []
        const options = q.options
          .flatMap(o => (text(o?.label, 500) ? [{ label: text(o.label, 500), description: text(o.description, 1000) ?? '' }] : []))
          .slice(0, OPTIONS_MAX)
        return [{ question, header: text(q.header, 200) ?? '', multiSelect: q.multiSelect === true, options }]
      })
      .slice(0, QUESTIONS_MAX)
  }

  function openAsk(data) {
    forgetAnswered()
    if (!data || typeof data !== 'object') throw new Refusal(400, 'bad ask')
    if (typeof data.sessionId !== 'string' || !SESSION_ID.test(data.sessionId)) throw new Refusal(400, 'bad session id')
    if (!sessions.has(data.sessionId)) throw new Refusal(404, 'unknown session')
    if (pendingAsks().filter(ask => ask.sessionId === data.sessionId).length >= ASKS_MAX) throw new Refusal(429, 'too many asks')
    const base = { id: randomUUID(), sessionId: data.sessionId, kind: data.kind, openedAt: now() }
    let ask
    if (data.kind === 'permission') {
      if (!text(data.tool, 200)) throw new Refusal(400, 'a permission names its tool')
      ask = { ...base, tool: text(data.tool, 200), summary: text(data.summary) ?? '', ...openEnded(data) }
    } else if (data.kind === 'question') {
      const questions = questionsOf(data.questions)
      if (questions.length === 0) throw new Refusal(400, 'a question carries its questions')
      ask = { ...base, questions, ...openEnded(data) }
    } else {
      throw new Refusal(400, 'unknown ask kind')
    }
    asks.set(ask.id, { ask, state: { status: 'pending' } })
    return ask
  }

  function pendingAsks() {
    return [...asks.values()].filter(entry => entry.state.status === 'pending').map(entry => entry.ask)
  }

  function settle(id, state) {
    for (const wake of waiters.get(id) ?? []) wake(state)
    waiters.delete(id)
  }

  function replyAsk(id, data) {
    const entry = asks.get(id)
    if (!entry) throw new Refusal(404, 'unknown ask')
    if (entry.state.status !== 'pending') throw new Refusal(409, 'already answered')
    let reply
    if (entry.ask.kind === 'permission') {
      if (data?.decision !== 'allow' && data?.decision !== 'deny') throw new Refusal(400, 'decision is allow or deny')
      reply = { decision: data.decision, ...(text(data.reason) ? { reason: text(data.reason) } : {}) }
    } else {
      if (!data?.answers || typeof data.answers !== 'object' || Array.isArray(data.answers)) throw new Refusal(400, 'answers is an object')
      reply = { answers: data.answers }
    }
    entry.state = { status: 'answered', reply }
    entry.answeredAt = now()
    settle(id, entry.state)
  }

  function withdrawAsk(id) {
    if (!asks.delete(id)) throw new Refusal(404, 'unknown ask')
    settle(id, { status: 'withdrawn' })
  }

  // The ask's state now, or once it settles within waitMs. onCancel lets the
  // caller drop the wait when its reader goes away.
  function readAsk(id, waitMs, onCancel) {
    const entry = asks.get(id)
    if (!entry) throw new Refusal(404, 'unknown ask')
    if (entry.state.status !== 'pending' || waitMs <= 0) return Promise.resolve(entry.state)
    return new Promise(resolve => {
      const set = waiters.get(id) ?? new Set()
      waiters.set(id, set)
      const done = state => {
        clearTimeout(timer)
        set.delete(done)
        resolve(state)
      }
      const timer = setTimeout(() => done({ status: 'pending' }), waitMs)
      set.add(done)
      onCancel(() => {
        clearTimeout(timer)
        set.delete(done)
      })
    })
  }

  return {
    reportSession,
    listSessions,
    forgetSession,
    addEvent,
    eventsSince,
    queuePrompt,
    takePrompts,
    readQueue,
    unqueuePrompt,
    queueDecision,
    takeDecisions,
    queueStop,
    takeStop,
    queueArchive,
    takeArchives,
    choose,
    readChoice,
    addChat,
    seedChat,
    setSpoken,
    readChat,
    setLive,
    setCommands,
    readCommands,
    readLive,
    beatWindow,
    isWindowOpen,
    focusOn,
    readFocus,
    openAsk,
    pendingAsks,
    replyAsk,
    withdrawAsk,
    readAsk,
  }
}
