// Narsil Mastermind's hub: one local server per computer that every session's
// mod reports to and the window reads from. It keeps the sessions, the events
// of the work map, and the asks (permissions and questions) waiting for your
// reply. It quits when nobody talks to it for its idle time.
import { timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { Refusal, SESSION_ID, createRegistry } from './registry.mjs'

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

const registry = createRegistry()
let lastContact = Date.now()

// Compared in constant time, so the answer's timing does not give the token away.
function hasToken(req) {
  const sent = req.headers['x-mastermind-token']
  if (token === '' || typeof sent !== 'string') return false
  const a = Buffer.from(sent)
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    const onData = chunk => {
      body += chunk
      if (body.length > MAX_BODY) {
        // Stop reading, answer 413, and close the connection once it is sent.
        req.off('data', onData)
        req.pause()
        reject(new Refusal(413, 'too large'))
      }
    }
    req.on('data', onData)
    req.on('end', () => resolve(body))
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

async function route(req, res, url) {
  const { pathname } = url
  const method = req.method
  if (method === 'GET' && pathname === '/sessions') return registry.listSessions()
  if (method === 'POST' && pathname === '/sessions') {
    registry.reportSession(await readJson(req))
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
    if (method === 'GET') return registry.takePrompts(promptPath[1])
    registry.queuePrompt(promptPath[1], await readJson(req))
    return undefined
  }
  if (method === 'GET' && pathname === '/events') return registry.eventsSince(Number(url.searchParams.get('since')) || 0)
  if (method === 'POST' && pathname === '/window') {
    registry.beatWindow()
    return undefined
  }
  if (method === 'GET' && pathname === '/window') return { open: registry.isWindowOpen(WINDOW_MS) }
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
  const send = (status, body) => {
    if (res.writableEnded) return
    if (body === undefined) {
      res.writeHead(status === 200 ? 204 : status, { 'cache-control': 'no-store' }).end()
      return
    }
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end(JSON.stringify(body))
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
  if (req.method === 'GET' && url.pathname === '/health') return send(200, { name: 'narsil-mastermind-hub', ok: true })
  if (!hasToken(req)) return send(403, { error: 'forbidden' })
  lastContact = Date.now()
  try {
    const body = await route(req, res, url)
    send(res.statusCode, body)
  } catch (error) {
    if (error instanceof Refusal && error.status === 413) {
      res.setHeader('connection', 'close')
      send(413, { error: error.message })
      res.on('finish', () => req.destroy())
    } else if (error instanceof Refusal) send(error.status, { error: error.message })
    else send(500, { error: 'internal error' })
  }
})

// Another hub already owns the port: this one is not needed.
server.on('error', () => process.exit(0))
server.listen(requestedPort, '127.0.0.1', () => {
  console.log(`listening ${server.address().port}`)
})

setInterval(() => {
  if (Date.now() - lastContact > IDLE_MS) process.exit(0)
}, Math.min(5000, Math.max(50, IDLE_MS / 2))).unref()
