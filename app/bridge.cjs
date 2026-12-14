// What the page may ask of the hub, and nothing more: ten calls, each checking
// what the page sends before a request is made. The page runs sandboxed and
// is treated as untrusted input; the token stays in the main process.
// Each call answers the hub's JSON (or true for a send; for project, the
// record of the session's folder; for audit, its vulnerability audit), or null when the hub is down or the input
// is refused. forget removes a session from the list.
'use strict'

const { isLocalFolder } = require('./local-folder.cjs')

const SESSION_ID = /^local_[A-Za-z0-9-]{1,64}$/
const QUEUED_ID = /^q\d{1,12}$/
const IDEA_ID = /^[A-Za-z0-9-]{1,40}$/
const ASK_ID = /^[A-Za-z0-9-]{1,64}$/
const PROMPT_MAX = 20_000
// The longest picture name project.cjs gives the page, which the page sends back as `known`.
const PICTURE_MAX = 100
const REASON_MAX = 2000
// A model the page may choose for a session (a Claude model id), and the effort levels.
const MODEL_ID = /^claude-[a-z0-9-]{1,60}$/
const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max'])

// A choice is exactly { model, effort }, each a model or a level, or null for the session's own.
function checkedChoice(choice) {
  if (!isPlainObject(choice) || Object.keys(choice).sort().join(',') !== 'effort,model') return undefined
  const { model, effort } = choice
  if (model !== null && !(typeof model === 'string' && MODEL_ID.test(model))) return undefined
  if (effort !== null && !EFFORTS.has(effort)) return undefined
  return { model, effort }
}

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

// A reply is exactly an allow, a deny with an optional reason, or text answers.
function checkedReply(reply) {
  if (!isPlainObject(reply)) return undefined
  const keys = Object.keys(reply).sort().join(',')
  if (reply.decision === 'allow' && keys === 'decision') return { decision: 'allow' }
  if (reply.decision === 'deny' && (keys === 'decision' || keys === 'decision,reason')) {
    if (reply.reason === undefined) return { decision: 'deny' }
    if (typeof reply.reason === 'string' && reply.reason.length <= REASON_MAX) return { decision: 'deny', reason: reply.reason }
    return undefined
  }
  if (keys === 'answers' && isPlainObject(reply.answers)) {
    const entries = Object.entries(reply.answers)
    // The checked entries go on, not the page's object: what was checked is what is sent.
    if (entries.length > 0 && entries.every(([q, a]) => q.length <= 2000 && typeof a === 'string' && a.length <= PROMPT_MAX)) return { answers: Object.fromEntries(entries) }
  }
  return undefined
}

/**
 * `projects` reads a folder's project record (project.cjs) and `audits` its vulnerability audit (vulns/watch.cjs); the
 * folder is the one the hub knows for the session, only when it is a folder on this machine (local-folder.cjs).
 */
function createBridge(hub, projects = { read: async () => null }, audits = { read: () => null }, platform = process.platform) {
  const read = async (method, path, body) => {
    const reply = await hub.request(method, path, body)
    return reply.ok ? (reply.json ?? null) : null
  }
  const send = async (path, body) => ((await hub.request('POST', path, body)).ok ? true : null)

  // The page names a session, never a path: its folder comes from the hub. `known` names the concept picture
  // the page already holds, so it is not sent again.
  async function folderOf(sessionId) {
    if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return undefined
    const sessions = await read('GET', '/sessions')
    const session = Array.isArray(sessions) ? sessions.find(s => s?.sessionId === sessionId) : undefined
    return isLocalFolder(session?.cwd, platform) ? session.cwd : undefined
  }

  async function project(sessionId, known) {
    const cwd = await folderOf(sessionId)
    if (cwd === undefined) return null
    return projects.read(cwd, typeof known === 'string' && known.length <= PICTURE_MAX ? known : undefined)
  }

  // The repository's known vulnerabilities, as narsil-check finds them: the last audit at once, a new one when due.
  async function audit(sessionId) {
    const cwd = await folderOf(sessionId)
    return cwd === undefined ? null : audits.read(cwd)
  }

  return {
    project,
    audit,
    sessions: () => read('GET', '/sessions'),
    events: since => (Number.isInteger(since) && since >= 0 ? read('GET', `/events?since=${since}`) : Promise.resolve(null)),
    chat: sessionId => (SESSION_ID.test(String(sessionId)) ? read('GET', `/sessions/${sessionId}/chat`) : Promise.resolve(null)),
    asks: () => read('GET', '/asks'),
    prompt: (sessionId, text) => {
      const value = typeof text === 'string' ? text.trim() : ''
      if (!SESSION_ID.test(String(sessionId)) || !value || value.length > PROMPT_MAX) return Promise.resolve(null)
      return send(`/sessions/${sessionId}/prompts`, { text: value })
    },
    queue: sessionId => (SESSION_ID.test(String(sessionId)) ? read('GET', `/sessions/${sessionId}/queue`) : Promise.resolve(null)),
    // Takes back a message still waiting in the hub: true, false once the session's mod took it, null on failure.
    unqueue: async (sessionId, promptId) => {
      if (!SESSION_ID.test(String(sessionId)) || !QUEUED_ID.test(String(promptId))) return null
      const reply = await hub.request('DELETE', `/sessions/${sessionId}/prompts/${promptId}`)
      return reply.ok ? true : reply.status === 404 ? false : null
    },
    // The owner's approval (true) or discard (false) of an idea the session proposed, for its mod to take.
    decide: (sessionId, ideaId, approve) => {
      if (!SESSION_ID.test(String(sessionId)) || !IDEA_ID.test(String(ideaId)) || typeof approve !== 'boolean') return Promise.resolve(null)
      return send(`/sessions/${sessionId}/decisions`, { id: ideaId, approve })
    },
    // The window's Detener: the session's mod ends its running turn.
    live: sessionId => (SESSION_ID.test(String(sessionId)) ? read('GET', `/sessions/${sessionId}/live`) : Promise.resolve(null)),
    commands: sessionId => (SESSION_ID.test(String(sessionId)) ? read('GET', `/sessions/${sessionId}/commands`) : Promise.resolve(null)),
    stop: sessionId => (SESSION_ID.test(String(sessionId)) ? send(`/sessions/${sessionId}/stop`, {}) : Promise.resolve(null)),
    // Archiving a session in the Claude app: its own mod, or another's if its own is not running, calls the app's tool.
    archive: sessionId => (SESSION_ID.test(String(sessionId)) ? send('/archives', { sessionId }) : Promise.resolve(null)),
    forget: async sessionId => (SESSION_ID.test(String(sessionId)) && (await hub.request('DELETE', `/sessions/${sessionId}`)).ok ? true : null),
    // The model and effort the session's mod sends with each step of its main conversation; answers the choice held.
    choose: (sessionId, choice) => {
      const checked = checkedChoice(choice)
      if (!SESSION_ID.test(String(sessionId)) || checked === undefined) return Promise.resolve(null)
      return read('POST', `/sessions/${sessionId}/choice`, checked)
    },
    reply: (askId, reply) => {
      const checked = checkedReply(reply)
      if (!ASK_ID.test(String(askId)) || checked === undefined) return Promise.resolve(null)
      return send(`/asks/${askId}/reply`, checked)
    },
  }
}

module.exports = { createBridge }
