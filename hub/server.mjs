// Narsil Mastermind's hub: one local server per computer that every session's
// mod reports to and the window reads from. It keeps the sessions, the events
// of the work map, and the asks (permissions and questions) waiting for your
// reply. It quits when nobody talks to it for its idle time.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Refusal, SESSION_ID, createRegistry, folderHash } from './registry.mjs'

// The code this hub runs, for /health: a hash of the plugin folder it runs from (never its path: /health asks for no
// token), and a hash of its files as they read with LF ends. A session whose plugin is that folder restarts the hub once the files there differ (hooks/hub.ts).
const HUB_DIR = dirname(fileURLToPath(import.meta.url))
const hubText = name => readFileSync(join(HUB_DIR, name), 'utf8').replace(/\r\n/g, '\n')
const CODE = {
  version: createHash('sha256').update(`${hubText('server.mjs')}\n\0\n${hubText('registry.mjs')}`).digest('hex').slice(0, 16),
  folder: folderHash(dirname(HUB_DIR)),
}

const requestedPort = Number(process.env.MASTERMIND_PORT ?? 47290)
// Whoever starts the hub picks the token and hands it to the mods and the
// window. Without one the hub answers only /health: an open hub would let any
// local program approve a permission.
const token = process.env.MASTERMIND_TOKEN ?? ''
const IDLE_MS = Number(process.env.MASTERMIND_IDLE_MS ?? 60_000)
// The window counts as open this long after its last beat.
const WINDOW_MS = Number(process.env.MASTERMIND_WINDOW_MS ?? 10_000)
// The longest a reader may wait for an ask to settle in one request.
const MAX_WAIT_MS = 30_000
const MAX_BODY = 1_000_000
// What the hub reads and drops of a body over the limit before it answers 413; a client that sends more, or for longer, is cut off.
const DRAIN_MAX = 8_000_000
const DRAIN_MS = 5000
// Where the hub leaves hub.json ({ port, token, pid }) for the window: a folder
// of the user's own, so only they (and what runs as them) can read the token.
const STATE_DIR =
  process.env.MASTERMIND_STATE_DIR ||
  (process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'narsil-mastermind') : join(homedir(), '.narsil-mastermind'))
const STATE_FILE = join(STATE_DIR, 'hub.json')

// Written whole (a temporary file renamed over it), so a reader never sees half.
function writeState(port) {
  mkdirSync(STATE_DIR, { recursive: true })
  const temporary = `${STATE_FILE}.${process.pid}.tmp`
  writeFileSync(temporary, JSON.stringify({ port, token, pid: process.pid }), { mode: 0o600 })
  renameSync(temporary, STATE_FILE)
}

// Removed only while it is still this hub's: a newer hub may have written it.
function removeState() {
  try {
    if (JSON.parse(readFileSync(STATE_FILE, 'utf8')).pid === process.pid) unlinkSync(STATE_FILE)
  } catch {
    // Gone already, or never written.
  }
}

const registry = createRegistry()
let lastContact = Date.now()

// Compared in constant time, so the answer's timing does not give the secret away.
function isSame(sent, secret) {
  const a = Buffer.from(sent)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

function hasToken(req) {
  const sent = req.headers['x-mastermind-token']
  return token !== '' && typeof sent === 'string' && isSame(sent, token)
}

// A session's mod never sends the token to the port: it signs each request with it (x-mastermind-nonce and
// x-mastermind-sign), and takes an answer only with the proof made from the same nonce (x-mastermind-proof). A
// program that took the hub's port learns no token and cannot answer for the hub.
const NONCE = /^[0-9a-f]{32}$/
const mac = text => createHmac('sha256', token).update(text).digest('hex')
const signedBodies = new WeakMap()

// The nonce of a request signed with the token, once its body is read; undefined for a request that sent no
// signature. A signature that does not match is refused.
async function signedNonce(req) {
  const nonce = req.headers['x-mastermind-nonce']
  const sign = req.headers['x-mastermind-sign']
  if (typeof sign !== 'string') return undefined
  if (token === '' || typeof nonce !== 'string' || !NONCE.test(nonce)) throw new Refusal(403, 'forbidden')
  const body = await readBody(req)
  if (!isSame(sign, mac(`request\n${nonce}\n${req.method}\n${req.url}\n${body}`))) throw new Refusal(403, 'forbidden')
  signedBodies.set(req, body)
  return nonce
}

function readBody(req) {
  if (signedBodies.has(req)) return Promise.resolve(signedBodies.get(req))
  return new Promise((resolve, reject) => {
    let body = ''
    let dropped = 0
    let timer
    const cut = () => req.destroy()
    req.on('data', chunk => {
      if (timer) {
        dropped += chunk.length
        if (dropped > DRAIN_MAX) cut()
        return
      }
      body += chunk
      if (body.length <= MAX_BODY) return
      // Read the rest without keeping it, so the 413 is not lost to a reset when the connection closes.
      body = ''
      timer = setTimeout(cut, DRAIN_MS)
      timer.unref()
    })
    req.on('close', () => {
      clearTimeout(timer)
      if (timer && !req.complete) reject(new Refusal(413, 'too large'))
    })
    req.on('end', () => (timer ? reject(new Refusal(413, 'too large')) : resolve(body)))
  })
}

async function readJson(req) {
  const body = await readBody(req)
  try {
    return body ? JSON.parse(body) : null
  } catch {
    throw new Refusal(400, 'bad json')
  }
}

// The window's own key, registered once (POST /window/key) and kept for the life of the hub. The token is every
// session's too, so it does not answer a permission or send a session anything: that takes this key as well, which
// the window keeps where a session's Read does not find it (app/window-key.cjs). Only its hash is held.
const WINDOW_KEY = /^[0-9a-f]{64}$/
const WINDOW_ONLY = /^\/(?:window|archives|asks\/[^/]+\/reply|sessions\/[^/]+\/(?:prompts|decisions|stop|choice))$/
const hashOf = key => createHash('sha256').update(key).digest()
let windowKeyHash

function hasWindowKey(req) {
  const sent = req.headers['x-mastermind-window']
  return windowKeyHash !== undefined && typeof sent === 'string' && timingSafeEqual(hashOf(sent), windowKeyHash)
}

function registerWindowKey(data) {
  const key = data && typeof data === 'object' ? data.key : undefined
  if (typeof key !== 'string' || !WINDOW_KEY.test(key)) throw new Refusal(400, 'bad window key')
  const hash = hashOf(key)
  if (windowKeyHash === undefined) windowKeyHash = hash
  else if (!timingSafeEqual(hash, windowKeyHash)) throw new Refusal(409, 'window key taken')
}

async function route(req, res, url) {
  const { pathname } = url
  const method = req.method
  if (method === 'POST' && WINDOW_ONLY.test(pathname) && !hasWindowKey(req)) throw new Refusal(403, 'forbidden')
  if (method === 'POST' && pathname === '/window/key') {
    registerWindowKey(await readJson(req))
    return undefined
  }
  if (method === 'GET' && pathname === '/sessions') return registry.listSessions()
  if (method === 'POST' && pathname === '/sessions') {
    // 201 for a session the hub did not know: it may rebuild its chat (POST /sessions/<id>/chat/seed).
    if (registry.reportSession(await readJson(req)).isNew) res.statusCode = 201
    return undefined
  }
  const sessionPath = pathname.match(/^\/sessions\/([^/]+)$/)
  if (method === 'DELETE' && sessionPath) {
    if (!SESSION_ID.test(sessionPath[1])) throw new Refusal(400, 'bad session id')
    registry.forgetSession(sessionPath[1])
    return undefined
  }
  const eventPath = pathname.match(/^\/sessions\/([^/]+)\/events$/)
  if (method === 'POST' && eventPath) {
    // A session id has nothing to decode: anything else is not one.
    if (!SESSION_ID.test(eventPath[1])) throw new Refusal(400, 'bad session id')
    const event = registry.addEvent(eventPath[1], await readJson(req))
    return { seq: event.seq }
  }
  const promptPath = pathname.match(/^\/sessions\/([^/]+)\/prompts$/)
  if (promptPath && (method === 'POST' || method === 'GET')) {
    if (!SESSION_ID.test(promptPath[1])) throw new Refusal(400, 'bad session id')
    if (method === 'GET') return registry.takePrompts(promptPath[1], { keepSlash: url.searchParams.get('slash') === 'keep' })
    registry.queuePrompt(promptPath[1], await readJson(req))
    return undefined
  }
  const queuedPath = pathname.match(/^\/sessions\/([^/]+)\/prompts\/([^/]+)$/)
  if (method === 'DELETE' && queuedPath) {
    if (!SESSION_ID.test(queuedPath[1]) || !/^q\d{1,12}$/.test(queuedPath[2])) throw new Refusal(400, 'bad session or message id')
    registry.unqueuePrompt(queuedPath[1], queuedPath[2])
    return undefined
  }
  const queuePath = pathname.match(/^\/sessions\/([^/]+)\/queue$/)
  if (method === 'GET' && queuePath) {
    if (!SESSION_ID.test(queuePath[1])) throw new Refusal(400, 'bad session id')
    return registry.readQueue(queuePath[1])
  }
  const decisionPath = pathname.match(/^\/sessions\/([^/]+)\/decisions$/)
  if (decisionPath && (method === 'POST' || method === 'GET')) {
    if (!SESSION_ID.test(decisionPath[1])) throw new Refusal(400, 'bad session id')
    if (method === 'GET') return registry.takeDecisions(decisionPath[1])
    registry.queueDecision(decisionPath[1], await readJson(req))
    return undefined
  }
  if (pathname === '/archives' && method === 'POST') {
    registry.queueArchive(await readJson(req))
    return undefined
  }
  if (pathname === '/archives' && method === 'GET') return registry.takeArchives(url.searchParams.get('session') ?? '')
  const stopPath = pathname.match(/^\/sessions\/([^/]+)\/stop$/)
  if (stopPath && (method === 'POST' || method === 'GET')) {
    if (!SESSION_ID.test(stopPath[1])) throw new Refusal(400, 'bad session id')
    if (method === 'GET') return registry.takeStop(stopPath[1])
    registry.queueStop(stopPath[1])
    return undefined
  }
  const choicePath = pathname.match(/^\/sessions\/([^/]+)\/choice$/)
  if (choicePath && (method === 'POST' || method === 'GET')) {
    if (!SESSION_ID.test(choicePath[1])) throw new Refusal(400, 'bad session id')
    if (method === 'GET') return registry.readChoice(choicePath[1])
    return registry.choose(choicePath[1], await readJson(req))
  }
  const seedPath = pathname.match(/^\/sessions\/([^/]+)\/chat\/seed$/)
  if (method === 'POST' && seedPath) {
    if (!SESSION_ID.test(seedPath[1])) throw new Refusal(400, 'bad session id')
    return registry.seedChat(seedPath[1], await readJson(req))
  }
  const spokenPath = pathname.match(/^\/sessions\/([^/]+)\/chat\/spoken$/)
  if (method === 'POST' && spokenPath) {
    if (!SESSION_ID.test(spokenPath[1])) throw new Refusal(400, 'bad session id')
    registry.setSpoken(spokenPath[1], await readJson(req))
    return undefined
  }
  const chatPath = pathname.match(/^\/sessions\/([^/]+)\/chat$/)
  if (chatPath && (method === 'POST' || method === 'GET')) {
    if (!SESSION_ID.test(chatPath[1])) throw new Refusal(400, 'bad session id')
    if (method === 'GET') return registry.readChat(chatPath[1])
    return registry.addChat(chatPath[1], await readJson(req))
  }
  const commandsPath = pathname.match(/^\/sessions\/([^/]+)\/commands$/)
  if (commandsPath && (method === 'POST' || method === 'GET')) {
    if (!SESSION_ID.test(commandsPath[1])) throw new Refusal(400, 'bad session id')
    if (method === 'GET') return registry.readCommands(commandsPath[1])
    registry.setCommands(commandsPath[1], await readJson(req))
    return undefined
  }
  const livePath = pathname.match(/^\/sessions\/([^/]+)\/live$/)
  if (livePath && (method === 'POST' || method === 'GET')) {
    if (!SESSION_ID.test(livePath[1])) throw new Refusal(400, 'bad session id')
    if (method === 'GET') return registry.readLive(livePath[1])
    registry.setLive(livePath[1], await readJson(req))
    return undefined
  }
  if (method === 'GET' && pathname === '/events') return registry.eventsSince(Number(url.searchParams.get('since')) || 0)
  if (method === 'POST' && pathname === '/window') {
    registry.beatWindow()
    return undefined
  }
  if (method === 'GET' && pathname === '/window') return { open: registry.isWindowOpen(WINDOW_MS) }
  if (method === 'POST' && pathname === '/focus') {
    registry.focusOn(await readJson(req))
    return undefined
  }
  if (method === 'GET' && pathname === '/focus') return registry.readFocus()
  if (method === 'GET' && pathname === '/asks') return registry.pendingAsks()
  if (method === 'POST' && pathname === '/asks') {
    const ask = registry.openAsk(await readJson(req))
    res.statusCode = 201
    return { id: ask.id }
  }
  const askPath = pathname.match(/^\/asks\/([^/]+)$/)
  if (method === 'GET' && askPath) {
    const wait = Math.min(Math.max(Number(url.searchParams.get('wait')) || 0, 0), MAX_WAIT_MS)
    return registry.readAsk(askPath[1], wait, cancel => res.on('close', cancel))
  }
  if (method === 'DELETE' && askPath) {
    registry.withdrawAsk(askPath[1])
    return undefined
  }
  const replyPath = pathname.match(/^\/asks\/([^/]+)\/reply$/)
  if (method === 'POST' && replyPath) {
    registry.replyAsk(replyPath[1], await readJson(req))
    return undefined
  }
  if (method === 'POST' && pathname === '/quit') {
    res.on('finish', () => process.exit(0))
    return undefined
  }
  throw new Refusal(404, 'not found')
}

const server = createServer(async (req, res) => {
  let nonce
  const send = (status, body) => {
    if (res.writableEnded) return
    const sent = body === undefined && status === 200 ? 204 : status
    const text = body === undefined ? '' : JSON.stringify(body)
    const headers = { 'cache-control': 'no-store' }
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (nonce !== undefined) headers['x-mastermind-proof'] = mac(`response\n${nonce}\n${sent}\n${text}`)
    res.writeHead(sent, headers).end(body === undefined ? undefined : text)
  }
  const { port } = server.address()
  // Only this address: a site that points its own name at 127.0.0.1 (DNS
  // rebinding) reaches the server under that name, and is turned away.
  if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) return send(403, { error: 'forbidden' })
  // A request line such as "GET // HTTP/1.1" makes no URL.
  let url
  try {
    url = new URL(req.url, `http://127.0.0.1:${port}`)
  } catch {
    return send(400, { error: 'bad request' })
  }
  try {
    nonce = await signedNonce(req)
    if (req.method === 'GET' && url.pathname === '/health') return send(200, { name: 'narsil-mastermind-hub', ok: true, ...CODE })
    if (nonce === undefined && !hasToken(req)) return send(403, { error: 'forbidden' })
    lastContact = Date.now()
    const body = await route(req, res, url)
    send(res.statusCode, body)
  } catch (error) {
    if (error instanceof Refusal && error.status === 413) {
      res.setHeader('connection', 'close')
      send(413, { error: error.message })
    } else if (error instanceof Refusal) send(error.status, { error: error.message })
    else send(500, { error: 'internal error' })
  }
})

// Another hub already owns the port: this one is not needed.
server.on('error', () => process.exit(0))
server.listen(requestedPort, '127.0.0.1', () => {
  const { port } = server.address()
  // Without a token there is nothing the window could use.
  if (token) {
    try {
      writeState(port)
      process.on('exit', removeState)
    } catch (error) {
      console.error(`hub.json not written: ${error.message}`)
    }
  }
  console.log(`listening ${port}`)
})

setInterval(() => {
  if (Date.now() - lastContact > IDLE_MS) process.exit(0)
}, Math.min(5000, Math.max(50, IDLE_MS / 2))).unref()
