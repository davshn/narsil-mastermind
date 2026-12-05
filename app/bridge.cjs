// What the page may ask of the hub, and nothing more: eight calls, each checking
// what the page sends before a request is made. The page runs sandboxed and
// is treated as untrusted input; the token stays in the main process.
// Each call answers the hub's JSON (or true for a send; for project, the
// record of the session's folder), or null when the hub is down or the input
// is refused.
'use strict'

const SESSION_ID = /^local_[A-Za-z0-9-]{1,64}$/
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

/** `projects` reads a folder's project record (project.cjs); the folder is the one the hub knows for the session. */
function createBridge(hub, projects = { read: async () => null }) {
  const read = async (method, path, body) => {
    const reply = await hub.request(method, path, body)
    return reply.ok ? (reply.json ?? null) : null
  }
  const send = async (path, body) => ((await hub.request('POST', path, body)).ok ? true : null)

  // The page names a session, never a path: its folder comes from the hub. `known` names the concept picture
  // the page already holds, so it is not sent again.
  async function project(sessionId, known) {
    if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return null
    const sessions = await read('GET', '/sessions')
    const session = Array.isArray(sessions) ? sessions.find(s => s?.sessionId === sessionId) : undefined
    if (typeof session?.cwd !== 'string') return null
    return projects.read(session.cwd, typeof known === 'string' && known.length <= PICTURE_MAX ? known : undefined)
  }

  return {
    project,
    sessions: () => read('GET', '/sessions'),
    events: since => (Number.isInteger(since) && since >= 0 ? read('GET', `/events?since=${since}`) : Promise.resolve(null)),
    chat: sessionId => (SESSION_ID.test(String(sessionId)) ? read('GET', `/sessions/${sessionId}/chat`) : Promise.resolve(null)),
    asks: () => read('GET', '/asks'),
    prompt: (sessionId, text) => {
      const value = typeof text === 'string' ? text.trim() : ''
      if (!SESSION_ID.test(String(sessionId)) || !value || value.length > PROMPT_MAX) return Promise.resolve(null)
      return send(`/sessions/${sessionId}/prompts`, { text: value })
    },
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
