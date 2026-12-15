import { spawn } from 'node:child_process'
import { createHash, createHmac } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

import { createRegistry, folderHash } from './registry.mjs'

const serverPath = fileURLToPath(new URL('./server.mjs', import.meta.url))
const TOKEN = 'test-token'

// A state folder of the test's own, so no test writes the real hub.json.
function stateDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mastermind-hub-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const WINDOW_KEY = 'a'.repeat(64)
const OTHER_KEY = 'b'.repeat(64)

// Starts a hub and resolves once it says which port it listens on, with the window's key registered unless
// options.windowKey is null.
async function startHub(t, env = {}, options = {}) {
  const hub = await spawnHub(t, env)
  const { windowKey = WINDOW_KEY } = options
  if (windowKey !== null) await call(hub.port, 'POST', '/window/key', { body: { key: windowKey } })
  return hub
}

function spawnHub(t, env) {
  const child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, MASTERMIND_PORT: '0', MASTERMIND_TOKEN: TOKEN, MASTERMIND_STATE_DIR: stateDir(t), ...env },
  })
  t.after(() => child.kill())
  return new Promise((resolve, reject) => {
    let output = ''
    child.stdout.on('data', chunk => {
      output += chunk
      const port = output.match(/listening (\d+)/)?.[1]
      if (port) resolve({ port: Number(port), child })
    })
    child.on('exit', code => reject(new Error(`hub exited with ${code}: ${output}`)))
  })
}

// One request to the hub. The token and the window's key are sent unless options say otherwise.
function call(port, method, path, options = {}) {
  const { body, token = TOKEN, windowKey = WINDOW_KEY, host = `127.0.0.1:${port}`, raw } = options
  const headers = { host, ...options.headers }
  if (token !== null) headers['x-mastermind-token'] = token
  if (windowKey !== null) headers['x-mastermind-window'] = windowKey
  const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body))
  if (payload !== undefined) headers['content-type'] = 'application/json'
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers }, res => {
      let text = ''
      res.on('data', chunk => (text += chunk))
      res.on('end', () => {
        let json
        try {
          json = text ? JSON.parse(text) : undefined
        } catch {
          json = undefined
        }
        resolve({ status: res.statusCode, text, json, headers: res.headers })
      })
    })
    req.on('error', reject)
    if (payload !== undefined) req.write(payload)
    req.end()
  })
}

const exited = child => new Promise(resolve => child.on('exit', code => resolve(code)))

// A request written by hand, for headers an HTTP client will not send; resolves with the status line.
function rawStatus(port, lines) {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => socket.write(lines.join('\r\n') + '\r\n\r\n'))
    let text = ''
    socket.on('data', chunk => {
      text += chunk
      const status = text.match(/^HTTP\/1\.1 (\d{3})/)?.[1]
      if (status) {
        socket.destroy()
        resolve(Number(status))
      }
    })
    socket.on('error', reject)
  })
}

test('GET /health answers that the hub is up, without a token', async t => {
  const { port } = await startHub(t)
  const res = await call(port, 'GET', '/health', { token: null })
  assert.equal(res.status, 200)
  assert.deepEqual(Object.keys(res.json), ['name', 'ok', 'version', 'folder'])
  assert.equal(res.json.name, 'narsil-mastermind-hub')
  assert.equal(res.json.ok, true)
})

test('/health says which code the hub runs: a hash of its folder, and a hash of its files as their text with LF ends', async t => {
  const { port } = await startHub(t)
  const res = await call(port, 'GET', '/health', { token: null })
  const hubDir = dirname(serverPath)
  const text = name => readFileSync(join(hubDir, name), 'utf8').replace(/\r\n/g, '\n')
  const version = createHash('sha256').update(`${text('server.mjs')}\n\0\n${text('registry.mjs')}`).digest('hex').slice(0, 16)
  assert.equal(res.json.version, version)
  assert.equal(res.json.folder, folderHash(dirname(hubDir)))
})

test('/health never gives the path of the folder the hub runs from, only its hash', async t => {
  const { port } = await startHub(t)
  const res = await call(port, 'GET', '/health', { token: null })
  const root = dirname(dirname(serverPath))
  assert.match(res.json.folder, /^[0-9a-f]{16}$/)
  const answer = JSON.stringify(res.json).toLowerCase()
  for (const path of [root, root.replace(/\\/g, '/')]) assert.equal(answer.includes(path.toLowerCase()), false, path)
})

test("a folder's hash is the same however its path is written: slashes, case and a trailing slash aside", () => {
  const hash = '29924b4521e6924f'
  for (const path of ['e:/proyectos/narsil-mastermind', 'E:\\Proyectos\\narsil-mastermind', 'E:/Proyectos/narsil-mastermind/', 'E:\\PROYECTOS\\NARSIL-MASTERMIND\\']) {
    assert.equal(folderHash(path), hash, path)
  }
  assert.notEqual(folderHash('E:/Proyectos/narsil-mastermind-worktrees/try'), hash)
})

test('a request under another host name is turned away', async t => {
  const { port } = await startHub(t)
  const res = await call(port, 'GET', '/health', { host: `evil.example:${port}` })
  assert.equal(res.status, 403)
})

test('an unknown path is not found', async t => {
  const { port } = await startHub(t)
  const res = await call(port, 'GET', '/nothing')
  assert.equal(res.status, 404)
})

test('everything but /health needs the token', async t => {
  const { port } = await startHub(t)
  assert.equal((await call(port, 'GET', '/sessions', { token: null })).status, 403)
  assert.equal((await call(port, 'GET', '/sessions', { token: 'wrong' })).status, 403)
  assert.equal((await call(port, 'GET', '/sessions')).status, 200)
})

const mac = (text, key = TOKEN) => createHmac('sha256', key).update(text).digest('hex')
const NONCE = '0123456789abcdef0123456789abcdef'
// A request signed as a session's mod signs it: no token on it.
function signedCall(port, method, path, { body, key = TOKEN, nonce = NONCE, signedPath = path } = {}) {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const sign = mac(`request\n${nonce}\n${method}\n${signedPath}\n${payload}`, key)
  return call(port, method, path, { body, token: null, headers: { 'x-mastermind-nonce': nonce, 'x-mastermind-sign': sign } })
}
const proofOf = (res, nonce = NONCE) => mac(`response\n${nonce}\n${res.status}\n${res.text}`)

test('a signed request needs no token, and its answer proves the hub knows the token', async t => {
  const { port } = await startHub(t)
  const listed = await signedCall(port, 'GET', '/sessions')
  assert.equal(listed.status, 200)
  assert.equal(listed.headers['x-mastermind-proof'], proofOf(listed))
  const reported = await signedCall(port, 'POST', '/sessions', { body: { sessionId: 'local_a', cwd: 'C:\\a', title: 'a', status: 'idle' } })
  assert.equal(reported.status, 201)
  assert.equal(reported.headers['x-mastermind-proof'], proofOf(reported))
  assert.equal((await call(port, 'GET', '/sessions')).json.length, 1)
  const missing = await signedCall(port, 'GET', '/nothing')
  assert.equal(missing.status, 404)
  assert.equal(missing.headers['x-mastermind-proof'], proofOf(missing))
  const health = await signedCall(port, 'GET', '/health')
  assert.equal(health.headers['x-mastermind-proof'], proofOf(health))
})

test('a signature made with another token, for another path or body, or with a bad nonce is refused without a proof', async t => {
  const { port } = await startHub(t)
  const refused = [
    await signedCall(port, 'GET', '/sessions', { key: 'wrong' }),
    await signedCall(port, 'GET', '/sessions', { signedPath: '/window' }),
    await signedCall(port, 'GET', '/sessions', { nonce: 'short' }),
    await signedCall(port, 'GET', '/health', { key: 'wrong' }),
    await call(port, 'POST', '/sessions', { body: { sessionId: 'local_b' }, token: null, headers: { 'x-mastermind-nonce': NONCE, 'x-mastermind-sign': mac(`request\n${NONCE}\nPOST\n/sessions\n{}`) } }),
  ]
  for (const res of refused) {
    assert.equal(res.status, 403)
    assert.equal(res.headers['x-mastermind-proof'], undefined)
  }
})

test('an answer carries no proof for a request that only sent the token or nothing', async t => {
  const { port } = await startHub(t)
  assert.equal((await call(port, 'GET', '/sessions')).headers['x-mastermind-proof'], undefined)
  assert.equal((await call(port, 'GET', '/sessions', { headers: { 'x-mastermind-nonce': NONCE } })).headers['x-mastermind-proof'], undefined)
  assert.equal((await call(port, 'GET', '/health', { token: null, headers: { 'x-mastermind-nonce': NONCE } })).headers['x-mastermind-proof'], undefined)
})

test('a hub without a token takes no signature', async t => {
  const { port } = await startHub(t, { MASTERMIND_TOKEN: '' })
  const res = await signedCall(port, 'GET', '/sessions', { key: '' })
  assert.equal(res.status, 403)
  assert.equal(res.headers['x-mastermind-proof'], undefined)
})

test('a token sent twice is refused, whichever comes first', async t => {
  const { port } = await startHub(t)
  for (const pair of [[TOKEN, 'wrong'], ['wrong', TOKEN]]) {
    const status = await rawStatus(port, [
      'GET /sessions HTTP/1.1',
      `Host: 127.0.0.1:${port}`,
      `x-mastermind-token: ${pair[0]}`,
      `x-mastermind-token: ${pair[1]}`,
      'Connection: close',
    ])
    assert.equal(status, 403)
  }
})

test('POST /quit without the token is refused and the hub stays up', async t => {
  const { port } = await startHub(t)
  assert.equal((await call(port, 'POST', '/quit', { token: null })).status, 403)
  assert.equal((await call(port, 'GET', '/health')).status, 200)
})

test('requests without the token do not keep the hub alive', async t => {
  const { port, child } = await startHub(t, { MASTERMIND_IDLE_MS: '600' })
  const stopping = exited(child)
  const pokes = setInterval(() => call(port, 'GET', '/sessions', { token: null }).catch(() => undefined), 100)
  t.after(() => clearInterval(pokes))
  assert.equal(await stopping, 0)
})

test('a body over the size limit is refused and the hub stays up', async t => {
  const { port } = await startHub(t)
  const res = await call(port, 'POST', '/sessions', { raw: JSON.stringify({ title: 'x'.repeat(1_100_000) }) })
  assert.equal(res.status, 413)
  assert.equal((await call(port, 'GET', '/sessions')).status, 200)
})

// Sends a body of `size` bytes over a raw connection and reads nothing for a moment, as a busy client does: what
// the hub answered, the connection error the client met, and whether the connection closed.
function sendOversized(port, size) {
  return new Promise(resolve => {
    let text = ''
    let error
    const socket = connect(port, '127.0.0.1')
    socket.pause()
    socket.on('data', chunk => (text += chunk))
    socket.on('error', e => (error = e.code))
    socket.on('close', () => resolve({ status: Number(/^HTTP\/1\.1 (\d+)/.exec(text)?.[1]) || undefined, error, isClosed: true }))
    socket.write(`POST /sessions HTTP/1.1\r\nhost: 127.0.0.1:${port}\r\nx-mastermind-token: ${TOKEN}\r\ncontent-type: application/json\r\ncontent-length: ${size}\r\n\r\n`)
    for (let sent = 0; sent < size; sent += 1_000_000) socket.write('x'.repeat(Math.min(1_000_000, size - sent)))
    setTimeout(() => socket.resume(), 300)
    setTimeout(() => resolve({ status: undefined, error: 'timeout', isClosed: false }), 10_000)
  })
}

test('a client still sending a refused body gets its 413 once it reads, and the hub then closes the connection', async t => {
  const { port } = await startHub(t)
  for (let i = 0; i < 5; i++) assert.deepEqual(await sendOversized(port, 3_000_000), { status: 413, error: undefined, isClosed: true })
  assert.equal((await call(port, 'GET', '/sessions')).status, 200)
})

test('a client that keeps sending a refused body past what the hub drains is cut off, and the hub stays up', async t => {
  const { port } = await startHub(t)
  const outcome = await sendOversized(port, 30_000_000)
  assert.equal(outcome.isClosed, true)
  assert.equal((await call(port, 'GET', '/sessions')).status, 200)
})

test('a hub started without a token refuses every protected request', async t => {
  const { port } = await startHub(t, { MASTERMIND_TOKEN: '' })
  assert.equal((await call(port, 'GET', '/sessions', { token: '' })).status, 403)
  assert.equal((await call(port, 'POST', '/asks', { token: '', body: {} })).status, 403)
})

test('a session reports itself and the list puts what needs you first', async t => {
  const { port } = await startHub(t)
  const working = { sessionId: 'local_a1', cwd: 'E:/Proyectos/one', title: 'One', status: 'working' }
  const waiting = { sessionId: 'local_b2', cwd: 'E:/Proyectos/two', title: 'Two', status: 'waiting' }
  assert.equal((await call(port, 'POST', '/sessions', { body: working })).status, 201)
  assert.equal((await call(port, 'POST', '/sessions', { body: waiting })).status, 201)

  const res = await call(port, 'GET', '/sessions')
  assert.equal(res.status, 200)
  assert.deepEqual(
    res.json.map(s => [s.sessionId, s.status, s.title, s.cwd]),
    [
      ['local_b2', 'waiting', 'Two', 'E:/Proyectos/two'],
      ['local_a1', 'working', 'One', 'E:/Proyectos/one'],
    ],
  )
  assert.equal(typeof res.json[0].at, 'number')
})

test('a second report of the same session replaces the first', async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working' } })
  assert.equal((await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'done' } })).status, 204)
  const res = await call(port, 'GET', '/sessions')
  assert.deepEqual(res.json.map(s => [s.sessionId, s.status]), [['local_a1', 'done']])
})

test('a session the window removes is forgotten with what was chosen and queued for it, until it reports again', async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle' } })
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_b2', cwd: 'E:/y', status: 'idle' } })
  await call(port, 'POST', '/sessions/local_a1/choice', { body: { model: 'opus' } })
  await call(port, 'POST', '/sessions/local_a1/prompts', { body: { text: 'hola' } })
  assert.equal((await call(port, 'DELETE', '/sessions/local_a1')).status, 204)
  assert.deepEqual((await call(port, 'GET', '/sessions')).json.map(s => s.sessionId), ['local_b2'])
  assert.equal((await call(port, 'DELETE', '/sessions/local_a1')).status, 404)
  assert.equal((await call(port, 'DELETE', '/sessions/nope')).status, 400)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle' } })
  const back = (await call(port, 'GET', '/sessions')).json.find(s => s.sessionId === 'local_a1')
  assert.equal(back.choice, undefined)
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/prompts')).json, [])
})

test('a session report keeps what Warnings reads: role, plan limits, report status, checks and branch', async t => {
  const { port } = await startHub(t)
  const body = {
    sessionId: 'local_a1',
    cwd: 'E:/Proyectos/one',
    title: 'one',
    status: 'done',
    role: 'orchestrator',
    limits: [
      { kind: 'five_hour', percentUsed: 82.5, resetsAt: '2026-12-04T15:00:00Z' },
      { kind: 'seven_day', percentUsed: 40 },
    ],
    report: 'needs-decision',
    ci: { pr: 12, failing: ['build', 'test'], pending: 1 },
    branch: { name: 'feat/x', base: 'main', behind: 3 },
  }
  assert.equal((await call(port, 'POST', '/sessions', { body })).status, 201)

  const [session] = (await call(port, 'GET', '/sessions')).json
  const { at, ...kept } = session
  assert.deepEqual(kept, body)
})

test('a branch behind by an unknown count keeps behind as null', async t => {
  const { port } = await startHub(t)
  const branch = { name: 'main', base: 'main', behind: null }
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle', branch } })
  assert.deepEqual((await call(port, 'GET', '/sessions')).json[0].branch, branch)
})

test("a malformed Warnings field is dropped and the session kept", async t => {
  const { port } = await startHub(t)
  const body = {
    sessionId: 'local_a1',
    cwd: 'E:/x',
    status: 'working',
    role: 'admin',
    limits: [{ kind: 'five_hour', percentUsed: 'lots' }, { kind: '<b>', percentUsed: 5 }, { kind: 'seven_day', percentUsed: 12 }],
    report: 'sleeping',
    ci: { pr: 'twelve', failing: [], pending: 0 },
    branch: { name: 'x', base: 'main', behind: -1 },
  }
  assert.equal((await call(port, 'POST', '/sessions', { body })).status, 201)
  const [session] = (await call(port, 'GET', '/sessions')).json
  assert.deepEqual(Object.keys(session).sort(), ['at', 'cwd', 'limits', 'sessionId', 'status', 'title'])
  assert.deepEqual(session.limits, [{ kind: 'seven_day', percentUsed: 12 }])
})

test("a session's open pull requests keep a web address each, and an empty list says none is open", async t => {
  const { port } = await startHub(t)
  const prs = [
    { number: 59, title: 'feat: one', url: 'https://github.com/o/r/pull/59', isDraft: false },
    { number: 60, title: 'x'.repeat(300), url: 'https://github.com/o/r/pull/60', isDraft: true },
    { number: 61, title: 'script', url: 'javascript:alert(1)', isDraft: false },
    { number: 0, title: 'zero', url: 'https://github.com/o/r/pull/0', isDraft: false },
  ]
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle', prs } })
  assert.deepEqual((await call(port, 'GET', '/sessions')).json[0].prs, [prs[0], { ...prs[1], title: 'x'.repeat(200) }])

  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle', prs: [] } })
  assert.deepEqual((await call(port, 'GET', '/sessions')).json[0].prs, [])

  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle', prs: 'many' } })
  assert.equal((await call(port, 'GET', '/sessions')).json[0].prs, undefined)
})

test("a session report keeps Narsil's mood; one she does not have is dropped", async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working', mood: 'searching' } })
  assert.equal((await call(port, 'GET', '/sessions')).json[0].mood, 'searching')

  for (const bad of ['dancing', 7, null]) {
    await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working', mood: bad } })
    assert.equal((await call(port, 'GET', '/sessions')).json[0].mood, undefined)
  }
})

test("a session report keeps Narsil's experience; a malformed one is dropped", async t => {
  const { port } = await startHub(t)
  const xp = { total: 1100, level: 5, into: 100, needed: 500, stage: 2 }
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle', xp } })
  assert.deepEqual((await call(port, 'GET', '/sessions')).json[0].xp, xp)

  for (const bad of [{ ...xp, stage: 6 }, { ...xp, level: 0 }, { ...xp, total: -1 }, { ...xp, into: 1.5 }, 'lots', null]) {
    await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle', xp: bad } })
    assert.equal((await call(port, 'GET', '/sessions')).json[0].xp, undefined)
  }
})

test("a session report keeps the context's fill and the prompt cache; a malformed one is dropped", async t => {
  const { port } = await startHub(t)
  const context = { percent: 41, tokens: 82000, window: 200000 }
  const cache = { endsAt: 1_800_000_000_000, minutes: 60 }
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'done', context, cache } })
  const [session] = (await call(port, 'GET', '/sessions')).json
  assert.deepEqual([session.context, session.cache], [context, cache])

  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'done', context: { percent: 7, window: 200000 } } })
  assert.deepEqual((await call(port, 'GET', '/sessions')).json[0].context, { percent: 7, window: 200000 })

  for (const [badContext, badCache] of [
    [{ ...context, percent: 101 }, { ...cache, minutes: 0 }],
    [{ ...context, window: 0 }, { ...cache, endsAt: -1 }],
    [{ percent: 41.5, window: 200000 }, { endsAt: 1.5, minutes: 60 }],
    ['full', 'warm'],
  ]) {
    await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'done', context: badContext, cache: badCache } })
    const [kept] = (await call(port, 'GET', '/sessions')).json
    assert.deepEqual([kept.context, kept.cache], [undefined, undefined])
  }
})

test("a session report keeps the conversation's task list, with who runs each step, and Claude's warnings", async t => {
  const { port } = await startHub(t)
  const steps = [
    { text: 'Update main', status: 'completed', runner: 'main' },
    { text: 'Port the scanner', status: 'in_progress', runner: 'subagent', by: 'Port narsil-check audit' },
    { text: 'Review', status: 'pending', runner: 'session', by: 'review-pr' },
  ]
  const notes = ['Falta probar en vivo', 'OSV.dev no respondió']
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working', steps, notes } })
  const [session] = (await call(port, 'GET', '/sessions')).json
  assert.deepEqual(session.steps, steps)
  assert.deepEqual(session.notes, notes)
})

test('a malformed step or warning is dropped; long ones are cut and the lists capped', async t => {
  const { port } = await startHub(t)
  const steps = [
    { text: 'x'.repeat(300), status: 'pending', runner: 'main', by: 'y'.repeat(150) },
    { text: 'Bad status', status: 'done', runner: 'main' },
    { text: 'Bad runner', status: 'pending', runner: 'robot' },
    { status: 'pending', runner: 'main' },
    ...Array.from({ length: 14 }, (_, i) => ({ text: `step ${i}`, status: 'pending', runner: 'main' })),
  ]
  const notes = ['n'.repeat(400), 7, '', ...Array.from({ length: 12 }, (_, i) => `note ${i}`)]
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working', steps, notes } })
  const [session] = (await call(port, 'GET', '/sessions')).json
  assert.equal(session.steps.length, 12)
  assert.deepEqual(session.steps[0], { text: 'x'.repeat(200), status: 'pending', runner: 'main', by: 'y'.repeat(100) })
  assert.equal(session.steps[1].text, 'step 0')
  assert.equal(session.notes.length, 10)
  assert.equal(session.notes[0], 'n'.repeat(300))
  assert.equal(session.notes[1], 'note 0')
})

test('a session report keeps the files it wrote or sent, each with its path, when and how', async t => {
  const { port } = await startHub(t)
  const files = [
    { path: 'E:\\x\\report.html', at: 1_700_000_000_000, via: 'sent' },
    { path: 'E:\\x\\src\\app.ts', at: 1_699_999_999_000, via: 'written' },
  ]
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working', files } })
  const [session] = (await call(port, 'GET', '/sessions')).json
  assert.deepEqual(session.files, files)
})

test('a malformed file is dropped, and the list keeps the first 100', async t => {
  const { port } = await startHub(t)
  const files = [
    { path: 'p'.repeat(1001), at: 1, via: 'written' },
    { path: 'E:\\x\\a.md', at: -1, via: 'written' },
    { path: 'E:\\x\\b.md', at: 1, via: 'read' },
    { path: '', at: 1, via: 'sent' },
    { path: 'E:\\x\\c\0.md', at: 1, via: 'sent' },
    7,
    ...Array.from({ length: 105 }, (_, i) => ({ path: `E:\\x\\f${i}.md`, at: i, via: 'written', extra: true })),
  ]
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working', files } })
  const [session] = (await call(port, 'GET', '/sessions')).json
  assert.equal(session.files.length, 100)
  assert.deepEqual(session.files[0], { path: 'E:\\x\\f0.md', at: 0, via: 'written' })
  assert.equal(session.files[99].path, 'E:\\x\\f99.md')
})

test("a session report keeps the question its last wrap_up left you, with its reply buttons", async t => {
  const { port } = await startHub(t)
  const next = { ask: '¿Apruebas el plan?', replies: ['Sí, hazlo', 'Cambiar algo'] }
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'done', next } })
  const [session] = (await call(port, 'GET', '/sessions')).json
  assert.deepEqual(session.next, next)
})

test('a session report says what waits for your approval in the Claude app, cut short; a blank one is dropped', async t => {
  const { port } = await startHub(t)
  const report = async approval => {
    await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working', approval } })
    return (await call(port, 'GET', '/sessions')).json[0].approval
  }
  assert.equal(await report('iniciar una sesión en narsil-check'), 'iniciar una sesión en narsil-check')
  assert.equal(await report('a'.repeat(300)), 'a'.repeat(200))
  assert.equal(await report('  '), undefined)
  assert.equal(await report(7), undefined)
})

test("a session report keeps Claude's suggested next prompt, cut short; a blank one is dropped", async t => {
  const { port } = await startHub(t)
  const report = async suggestion => {
    await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'done', suggestion } })
    return (await call(port, 'GET', '/sessions')).json[0].suggestion
  }
  assert.equal(await report('  corre las pruebas  '), 'corre las pruebas')
  assert.equal(await report('a'.repeat(400)), 'a'.repeat(300))
  assert.equal(await report('  '), undefined)
  assert.equal(await report(7), undefined)
})

test('a malformed question is dropped; a long one is cut, and so are its replies', async t => {
  const { port } = await startHub(t)
  const report = async next => {
    await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'done', next } })
    return (await call(port, 'GET', '/sessions')).json[0].next
  }
  assert.equal(await report({ ask: '', replies: [] }), undefined)
  assert.equal(await report({ replies: ['Sí'] }), undefined)
  assert.equal(await report('¿Sí?'), undefined)
  assert.deepEqual(await report({ ask: '¿Sí?' }), { ask: '¿Sí?', replies: [] })
  assert.deepEqual(await report({ ask: 'q'.repeat(400), replies: ['r'.repeat(60), 7, '', 'b', 'c'] }), { ask: 'q'.repeat(300), replies: ['r'.repeat(40), 'b'] })
})

test('the checks keep at most ten failing names, each text', async t => {
  const { port } = await startHub(t)
  const failing = [...Array.from({ length: 12 }, (_, i) => `check ${i}`), 7]
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle', ci: { pr: 3, failing, pending: 0 } } })
  const { ci } = (await call(port, 'GET', '/sessions')).json[0]
  assert.deepEqual(ci, { pr: 3, failing: failing.slice(0, 10), pending: 0 })
})

test('a session report with a bad id or status is refused', async t => {
  const { port } = await startHub(t)
  const badId = await call(port, 'POST', '/sessions', { body: { sessionId: '../etc', cwd: 'E:/x', status: 'working' } })
  const badStatus = await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'sleeping' } })
  assert.equal(badId.status, 400)
  assert.equal(badStatus.status, 400)
  assert.deepEqual((await call(port, 'GET', '/sessions')).json, [])
})

test('a body that is not JSON is refused', async t => {
  const { port } = await startHub(t)
  const res = await call(port, 'POST', '/sessions', { raw: '{not json' })
  assert.equal(res.status, 400)
})

test('the hub keeps the newest 2000 events', async t => {
  const { port } = await startHub(t)
  await session(port)
  for (let i = 0; i < 2002; i += 50) {
    await Promise.all(Array.from({ length: Math.min(50, 2002 - i) }, () => call(port, 'POST', '/sessions/local_a1/events', { body: { kind: 'turn-end' } })))
  }
  const all = (await call(port, 'GET', '/events?since=0')).json
  assert.equal(all.length, 2000)
  assert.equal(all[0].seq, 3)
})

test('events are numbered and read from a given number on', async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working' } })
  const first = await call(port, 'POST', '/sessions/local_a1/events', { body: { kind: 'tool', tool: 'Read', label: 'hub/server.mjs' } })
  const second = await call(port, 'POST', '/sessions/local_a1/events', { body: { kind: 'tool', tool: 'Bash', label: 'Run tests' } })
  assert.equal(first.status, 200)
  assert.equal(second.json.seq, first.json.seq + 1)

  const all = await call(port, 'GET', '/events?since=0')
  assert.deepEqual(
    all.json.map(e => [e.seq, e.sessionId, e.kind, e.tool, e.label]),
    [
      [first.json.seq, 'local_a1', 'tool', 'Read', 'hub/server.mjs'],
      [second.json.seq, 'local_a1', 'tool', 'Bash', 'Run tests'],
    ],
  )
  const newer = await call(port, 'GET', `/events?since=${first.json.seq}`)
  assert.deepEqual(newer.json.map(e => e.seq), [second.json.seq])
})

test('an event under a malformed session id is refused and the hub stays up', async t => {
  const { port } = await startHub(t)
  const res = await call(port, 'POST', '/sessions/%E0/events', { body: { kind: 'tool', tool: 'Read' } })
  assert.equal(res.status, 400)
  assert.equal((await call(port, 'GET', '/sessions')).status, 200)
})

test('an event for a session the hub does not know is not found', async t => {
  const { port } = await startHub(t)
  const res = await call(port, 'POST', '/sessions/local_zz/events', { body: { kind: 'tool', tool: 'Read' } })
  assert.equal(res.status, 404)
})

// The session every ask below is of: the hub takes an ask only from a session it knows.
const known = port => call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle' } })

test('a permission waits as pending until it is decided', async t => {
  const { port } = await startHub(t)
  await known(port)
  const ask = { sessionId: 'local_a1', kind: 'permission', tool: 'Bash', summary: 'npm test' }
  const opened = await call(port, 'POST', '/asks', { body: ask })
  assert.equal(opened.status, 201)
  const { id } = opened.json

  const pending = await call(port, 'GET', '/asks')
  assert.deepEqual(pending.json.map(a => [a.id, a.sessionId, a.kind, a.tool, a.summary]), [[id, 'local_a1', 'permission', 'Bash', 'npm test']])
  assert.deepEqual((await call(port, 'GET', `/asks/${id}?wait=50`)).json, { status: 'pending' })

  const replied = await call(port, 'POST', `/asks/${id}/reply`, { body: { decision: 'allow' } })
  assert.equal(replied.status, 204)
  assert.deepEqual((await call(port, 'GET', `/asks/${id}`)).json, { status: 'answered', reply: { decision: 'allow' } })
  assert.deepEqual((await call(port, 'GET', '/asks')).json, [])
})

test('a waiting reader gets the reply as soon as it arrives', async t => {
  const { port } = await startHub(t)
  await known(port)
  const { json } = await call(port, 'POST', '/asks', { body: { sessionId: 'local_a1', kind: 'permission', tool: 'Edit', summary: 'README.md' } })
  const started = Date.now()
  const waiting = call(port, 'GET', `/asks/${json.id}?wait=5000`)
  setTimeout(() => call(port, 'POST', `/asks/${json.id}/reply`, { body: { decision: 'deny', reason: 'not now' } }), 100)

  const res = await waiting
  assert.deepEqual(res.json, { status: 'answered', reply: { decision: 'deny', reason: 'not now' } })
  assert.ok(Date.now() - started < 4000)
})

test('a permission reply must allow or deny, and only once', async t => {
  const { port } = await startHub(t)
  await known(port)
  const { json } = await call(port, 'POST', '/asks', { body: { sessionId: 'local_a1', kind: 'permission', tool: 'Bash', summary: 'ls' } })
  assert.equal((await call(port, 'POST', `/asks/${json.id}/reply`, { body: { decision: 'maybe' } })).status, 400)
  assert.equal((await call(port, 'POST', `/asks/${json.id}/reply`, { body: { decision: 'allow' } })).status, 204)
  assert.equal((await call(port, 'POST', `/asks/${json.id}/reply`, { body: { decision: 'deny' } })).status, 409)
})

test('a question is answered with its answers', async t => {
  const { port } = await startHub(t)
  await known(port)
  const questions = [{ question: 'Which port?', header: '', multiSelect: false, options: [{ label: '47290', description: '' }, { label: '47291', description: '' }] }]
  const { json } = await call(port, 'POST', '/asks', { body: { sessionId: 'local_a1', kind: 'question', questions } })
  assert.deepEqual((await call(port, 'GET', '/asks')).json.map(a => [a.kind, a.questions]), [['question', questions]])

  assert.equal((await call(port, 'POST', `/asks/${json.id}/reply`, { body: { decision: 'allow' } })).status, 400)
  const answers = { 'Which port?': '47290' }
  assert.equal((await call(port, 'POST', `/asks/${json.id}/reply`, { body: { answers } })).status, 204)
  assert.deepEqual((await call(port, 'GET', `/asks/${json.id}`)).json, { status: 'answered', reply: { answers } })
})

test('an ask opened open-ended says so to the window', async t => {
  const { port } = await startHub(t)
  await known(port)
  const questions = [{ question: 'Which port?', header: '', multiSelect: false, options: [{ label: '47290', description: '' }, { label: '47291', description: '' }] }]
  await call(port, 'POST', '/asks', { body: { sessionId: 'local_a1', kind: 'question', questions, openEnded: true } })
  await call(port, 'POST', '/asks', { body: { sessionId: 'local_a1', kind: 'question', questions, openEnded: 'yes' } })
  await call(port, 'POST', '/asks', { body: { sessionId: 'local_a1', kind: 'permission', tool: 'Bash', openEnded: true } })
  await call(port, 'POST', '/asks', { body: { sessionId: 'local_a1', kind: 'permission', tool: 'Bash' } })
  assert.deepEqual((await call(port, 'GET', '/asks')).json.map(a => [a.kind, a.openEnded]), [
    ['question', true],
    ['question', undefined],
    ['permission', true],
    ['permission', undefined],
  ])
})

test('an ask with an unknown kind or a bad session id is refused', async t => {
  const { port } = await startHub(t)
  await known(port)
  assert.equal((await call(port, 'POST', '/asks', { body: { sessionId: 'local_a1', kind: 'wish' } })).status, 400)
  assert.equal((await call(port, 'POST', '/asks', { body: { sessionId: 'nope', kind: 'permission', tool: 'Bash' } })).status, 400)
})

test('a withdrawn ask is gone and wakes its readers', async t => {
  const { port } = await startHub(t)
  await known(port)
  const { json } = await call(port, 'POST', '/asks', { body: { sessionId: 'local_a1', kind: 'permission', tool: 'Bash', summary: 'ls' } })
  const waiting = call(port, 'GET', `/asks/${json.id}?wait=5000`)
  setTimeout(() => call(port, 'DELETE', `/asks/${json.id}`), 100)

  assert.deepEqual((await waiting).json, { status: 'withdrawn' })
  assert.equal((await call(port, 'GET', `/asks/${json.id}`)).status, 404)
  assert.deepEqual((await call(port, 'GET', '/asks')).json, [])
})

test('the window is open while it beats, and closed once its beats stop', async t => {
  const { port } = await startHub(t, { MASTERMIND_WINDOW_MS: '300' })
  assert.deepEqual((await call(port, 'GET', '/window')).json, { open: false })
  assert.equal((await call(port, 'POST', '/window')).status, 204)
  assert.deepEqual((await call(port, 'GET', '/window')).json, { open: true })
  await new Promise(resolve => setTimeout(resolve, 450))
  assert.deepEqual((await call(port, 'GET', '/window')).json, { open: false })
})

test('a session asks the window to show it: the latest ask is read, with its own id and its age', async t => {
  const { port } = await startHub(t)
  assert.equal((await call(port, 'GET', '/focus')).json, null)
  assert.equal((await call(port, 'POST', '/focus', { body: { sessionId: 'local_a1' } })).status, 204)
  const first = (await call(port, 'GET', '/focus')).json
  assert.equal(first.sessionId, 'local_a1')
  assert.equal(typeof first.id, 'string')
  assert.ok(first.ageMs >= 0 && first.ageMs < 5000)
  await call(port, 'POST', '/focus', { body: { sessionId: 'local_b2' } })
  const second = (await call(port, 'GET', '/focus')).json
  assert.equal(second.sessionId, 'local_b2')
  assert.notEqual(second.id, first.id)
  // Any well-formed session id may ask, known to the hub or not (it reports itself soon after); others are refused.
  assert.equal((await call(port, 'POST', '/focus', { body: { sessionId: 'nope' } })).status, 400)
  assert.equal((await call(port, 'POST', '/focus', { body: {} })).status, 400)
  assert.equal((await call(port, 'GET', '/focus', { token: null })).status, 403)
})

test('dictated prompts wait in their session queue until the mod takes them', async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle' } })
  assert.equal((await call(port, 'POST', '/sessions/local_a1/prompts', { body: { text: 'run the tests' } })).status, 204)
  assert.equal((await call(port, 'POST', '/sessions/local_a1/prompts', { body: { text: 'then open the PR' } })).status, 204)

  const taken = (await call(port, 'GET', '/sessions/local_a1/prompts')).json
  assert.deepEqual(taken.map(p => p.text), ['run the tests', 'then open the PR'])
  assert.ok(taken.every(p => /^q\d+$/.test(p.id)) && taken[0].id !== taken[1].id)
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/prompts')).json, [])
})

test('the window reads the queue without taking it, and takes back a message the mod has not taken', async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working' } })
  await call(port, 'POST', '/sessions/local_a1/prompts', { body: { text: 'first' } })
  await call(port, 'POST', '/sessions/local_a1/prompts', { body: { text: 'second' } })
  const queued = (await call(port, 'GET', '/sessions/local_a1/queue')).json
  assert.deepEqual(queued.map(p => p.text), ['first', 'second'])
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/queue')).json, queued)

  assert.equal((await call(port, 'DELETE', `/sessions/local_a1/prompts/${queued[0].id}`)).status, 204)
  assert.equal((await call(port, 'DELETE', `/sessions/local_a1/prompts/${queued[0].id}`)).status, 404)
  assert.equal((await call(port, 'DELETE', '/sessions/local_a1/prompts/nope')).status, 400)
  assert.equal((await call(port, 'DELETE', `/sessions/local_zz/prompts/${queued[1].id}`)).status, 404)
  assert.equal((await call(port, 'GET', '/sessions/local_zz/queue')).status, 404)
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/prompts')).json.map(p => p.text), ['second'])
  assert.equal((await call(port, 'DELETE', `/sessions/local_a1/prompts/${queued[1].id}`)).status, 404)
})

test('while a turn runs the mod takes the messages and leaves the slash commands queued, in their order', async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working' } })
  for (const text of ['/compact', 'skip the docs', '/etc/hosts is wrong', '/review the diff']) {
    await call(port, 'POST', '/sessions/local_a1/prompts', { body: { text } })
  }
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/prompts?slash=keep')).json.map(p => p.text), ['skip the docs', '/etc/hosts is wrong'])
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/queue')).json.map(p => p.text), ['/compact', '/review the diff'])
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/prompts')).json.map(p => p.text), ['/compact', '/review the diff'])
})

test("a session's proposed ideas and the project's tasks in Anduril show in the list, malformed ones dropped", async t => {
  const { port } = await startHub(t)
  const proposals = [
    { id: 'i1-1', name: 'Cache the audit', description: 'In app/main.cjs.' },
    { id: 'i1-2', name: 'Retry', description: '', project: 'anduril-bot', error: 'Anduril is closed' },
    { id: '<b>', name: 'Bad id', description: '' },
    { id: 'i1-3', name: '', description: 'No name' },
  ]
  const anduril = { tasks: [{ name: 'Fix the header', description: 'On mobile.', status: 'todo' }, { name: '', description: '', status: 'todo' }] }
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle', proposals, anduril } })
  const [session] = (await call(port, 'GET', '/sessions')).json
  assert.deepEqual(session.proposals, proposals.slice(0, 2))
  assert.deepEqual(session.anduril, { tasks: [anduril.tasks[0]] })

  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle', anduril: { isDown: true } } })
  assert.deepEqual((await call(port, 'GET', '/sessions')).json[0].anduril, { isDown: true })
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle', anduril: { tasks: 'many' } } })
  assert.equal((await call(port, 'GET', '/sessions')).json[0].anduril, undefined)
})

test("the window's decisions on proposed ideas wait in the hub until the mod takes them", async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle' } })
  assert.equal((await call(port, 'POST', '/sessions/local_a1/decisions', { body: { id: 'i1-1', approve: true } })).status, 204)
  assert.equal((await call(port, 'POST', '/sessions/local_a1/decisions', { body: { id: 'i1-2', approve: false } })).status, 204)
  assert.equal((await call(port, 'POST', '/sessions/local_a1/decisions', { body: { id: 'i1-3', approve: 'yes' } })).status, 400)
  assert.equal((await call(port, 'POST', '/sessions/local_a1/decisions', { body: { id: '<b>', approve: true } })).status, 400)
  assert.equal((await call(port, 'POST', '/sessions/local_zz/decisions', { body: { id: 'i1-1', approve: true } })).status, 404)

  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/decisions')).json, [
    { id: 'i1-1', approve: true },
    { id: 'i1-2', approve: false },
  ])
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/decisions')).json, [])
})

test("the window's stop waits in the hub until the mod takes it, once", async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working', running: true } })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/stop')).json, { stop: false })
  assert.equal((await call(port, 'POST', '/sessions/local_a1/stop')).status, 204)
  assert.equal((await call(port, 'POST', '/sessions/local_a1/stop')).status, 204)
  assert.equal((await call(port, 'POST', '/sessions/local_zz/stop')).status, 404)
  assert.equal((await call(port, 'POST', '/sessions/nope/stop')).status, 400)
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/stop')).json, { stop: true })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/stop')).json, { stop: false })

  await call(port, 'POST', '/sessions/local_a1/stop')
  await call(port, 'DELETE', '/sessions/local_a1')
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working', running: true } })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/stop')).json, { stop: false })
})

test("a session's live reply is kept until Claude's answer, an empty text, its turn's end or the session's removal", async t => {
  const { port } = await startHub(t)
  const running = { sessionId: 'local_a1', cwd: 'E:/x', status: 'working', running: true }
  await call(port, 'POST', '/sessions', { body: running })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/live')).json, { text: '' })
  assert.equal((await call(port, 'POST', '/sessions/local_a1/live', { body: { text: 'Hola' } })).status, 204)
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/live')).json, { text: 'Hola' })
  assert.equal((await call(port, 'POST', '/sessions/local_a1/live', { body: { text: 5 } })).status, 400)
  assert.equal((await call(port, 'POST', '/sessions/local_zz/live', { body: { text: 'x' } })).status, 404)
  assert.equal((await call(port, 'GET', '/sessions/nope/live')).status, 400)

  await call(port, 'POST', '/sessions/local_a1/chat', { body: { from: 'claude', text: 'Hola de nuevo' } })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/live')).json, { text: '' })

  await call(port, 'POST', '/sessions/local_a1/live', { body: { text: 'otra' } })
  await call(port, 'POST', '/sessions/local_a1/live', { body: { text: '' } })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/live')).json, { text: '' })

  await call(port, 'POST', '/sessions/local_a1/live', { body: { text: 'x' } })
  await call(port, 'POST', '/sessions', { body: { ...running, status: 'done', running: undefined } })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/live')).json, { text: '' })

  await call(port, 'POST', '/sessions', { body: running })
  await call(port, 'POST', '/sessions/local_a1/live', { body: { text: 'y'.repeat(100_010) } })
  assert.equal((await call(port, 'GET', '/sessions/local_a1/live')).json.text.length, 100_000)
  await call(port, 'DELETE', '/sessions/local_a1')
  await call(port, 'POST', '/sessions', { body: running })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/live')).json, { text: '' })
})

test("a session's slash commands are kept for the window, checked, capped, and forgotten with the session", async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle' } })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/commands')).json, [])
  const commands = [
    { name: 'compact', description: 'Clear history but keep a summary' },
    { name: 'plugin:skill', description: 'd'.repeat(300) },
    { name: 'bad name', description: 'x' },
    { name: 'nodesc' },
    'junk',
  ]
  assert.equal((await call(port, 'POST', '/sessions/local_a1/commands', { body: { commands } })).status, 204)
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/commands')).json, [
    { name: 'compact', description: 'Clear history but keep a summary' },
    { name: 'plugin:skill', description: 'd'.repeat(200) },
    { name: 'nodesc', description: '' },
  ])
  assert.equal((await call(port, 'POST', '/sessions/local_a1/commands', { body: { commands: 'x' } })).status, 400)
  assert.equal((await call(port, 'POST', '/sessions/local_zz/commands', { body: { commands: [] } })).status, 404)
  assert.equal((await call(port, 'GET', '/sessions/nope/commands')).status, 400)

  const many = Array.from({ length: 510 }, (_, i) => ({ name: `c${i}`, description: '' }))
  await call(port, 'POST', '/sessions/local_a1/commands', { body: { commands: many } })
  assert.equal((await call(port, 'GET', '/sessions/local_a1/commands')).json.length, 500)
  await call(port, 'DELETE', '/sessions/local_a1')
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle' } })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/commands')).json, [])
})

test('a stop needs a turn running: refused without one, and dropped once the session reports its turn ended', async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working' } })
  assert.equal((await call(port, 'POST', '/sessions/local_a1/stop')).status, 409)

  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working', running: true } })
  assert.equal((await call(port, 'GET', '/sessions')).json[0].running, true)
  assert.equal((await call(port, 'POST', '/sessions/local_a1/stop')).status, 204)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'done', running: 'yes' } })
  assert.equal((await call(port, 'GET', '/sessions')).json[0].running, undefined)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'working', running: true } })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/stop')).json, { stop: false })
})

test('only the window asks to archive a session, and the session itself takes it once', async t => {
  const { port } = await startHub(t)
  assert.equal((await call(port, 'POST', '/archives', { body: { sessionId: 'local_a1' }, windowKey: null })).status, 403)
  assert.equal((await call(port, 'POST', '/archives', { body: { sessionId: '../a1' } })).status, 400)
  assert.equal((await call(port, 'GET', '/archives?session=../a1')).status, 400)
  assert.equal((await call(port, 'POST', '/archives', { body: { sessionId: 'local_a1' } })).status, 204)

  assert.deepEqual((await call(port, 'GET', '/archives?session=local_b2')).json, [])
  assert.deepEqual((await call(port, 'GET', '/archives?session=local_a1')).json, [{ sessionId: 'local_a1' }])
  assert.deepEqual((await call(port, 'GET', '/archives?session=local_a1')).json, [])
})

test('an archive its own session has not taken goes to any session after 15 seconds, and is dropped after 5 minutes', () => {
  let at = 1_000_000
  const registry = createRegistry(() => at)
  registry.queueArchive({ sessionId: 'local_a1' })
  at += 14_999
  assert.deepEqual(registry.takeArchives('local_b2'), [])
  at += 1
  assert.deepEqual(registry.takeArchives('local_b2'), [{ sessionId: 'local_a1' }])
  assert.deepEqual(registry.takeArchives('local_a1'), [])

  registry.queueArchive({ sessionId: 'local_c3' })
  at += 5 * 60_000 + 1
  assert.deepEqual(registry.takeArchives('local_c3'), [])
})

test('another session does not take the archive of a session running a turn, which waits for its own mod', () => {
  let at = 1_000_000
  const registry = createRegistry(() => at)
  registry.reportSession({ sessionId: 'local_a1', cwd: 'E:/x', status: 'working', running: true })
  registry.queueArchive({ sessionId: 'local_a1' })
  at += 60_000
  assert.deepEqual(registry.takeArchives('local_b2'), [])
  registry.reportSession({ sessionId: 'local_a1', cwd: 'E:/x', status: 'idle' })
  assert.deepEqual(registry.takeArchives('local_b2'), [{ sessionId: 'local_a1' }])
})

test('the hub holds up to 50 archives waiting; asking again for one waiting is no new one', () => {
  const registry = createRegistry(() => 1_000_000)
  for (let i = 0; i < 50; i++) registry.queueArchive({ sessionId: `local_s${i}` })
  registry.queueArchive({ sessionId: 'local_s0' })
  assert.throws(() => registry.queueArchive({ sessionId: 'local_s50' }), { status: 429 })
})

test('a session report says whether its last turn was stopped; anything but true is dropped', async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle', paused: true } })
  assert.equal((await call(port, 'GET', '/sessions')).json[0].paused, true)

  for (const bad of [false, 'yes', 1]) {
    await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle', paused: bad } })
    assert.equal((await call(port, 'GET', '/sessions')).json[0].paused, undefined)
  }
})

test('a prompt needs text and a session the hub knows', async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle' } })
  assert.equal((await call(port, 'POST', '/sessions/local_a1/prompts', { body: { text: '  ' } })).status, 400)
  assert.equal((await call(port, 'POST', '/sessions/local_zz/prompts', { body: { text: 'hi' } })).status, 404)
  assert.equal((await call(port, 'POST', '/sessions/%E0/prompts', { body: { text: 'hi' } })).status, 400)
  assert.equal((await call(port, 'GET', '/sessions/local_zz/prompts')).status, 404)
})

test("a session's model and effort chosen in the window wait in the hub for its mod, and show in the list", async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle', model: 'claude-opus-5-5', effort: 'high' } })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/choice')).json, {})
  const chosen = await call(port, 'POST', '/sessions/local_a1/choice', { body: { model: 'claude-mythos-5-2', effort: 'max' } })
  assert.equal(chosen.status, 200)
  assert.deepEqual(chosen.json, { model: 'claude-mythos-5-2', effort: 'max' })
  // The mod reads it at every beat: it stays until the window changes it.
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/choice')).json, { model: 'claude-mythos-5-2', effort: 'max' })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/choice')).json, { model: 'claude-mythos-5-2', effort: 'max' })
  const [session] = (await call(port, 'GET', '/sessions')).json
  assert.equal(session.model, 'claude-opus-5-5')
  assert.equal(session.effort, 'high')
  assert.deepEqual(session.choice, { model: 'claude-mythos-5-2', effort: 'max' })
  // Back to the session's own: one field, then the other.
  assert.deepEqual((await call(port, 'POST', '/sessions/local_a1/choice', { body: { model: null, effort: 'low' } })).json, { effort: 'low' })
  assert.deepEqual((await call(port, 'POST', '/sessions/local_a1/choice', { body: { model: null, effort: null } })).json, {})
  assert.equal((await call(port, 'GET', '/sessions')).json[0].choice, undefined)
})

test('a choice names a Claude model and an effort level, for a session the hub knows', async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle', model: 'not a model!', effort: 'huge' } })
  const [session] = (await call(port, 'GET', '/sessions')).json
  assert.equal(session.model, undefined)
  assert.equal(session.effort, undefined)
  for (const body of [{ model: 'gpt-5' }, { model: 'claude-opus 5' }, { effort: 'huge' }, { effort: 3 }, [], 'x']) {
    assert.equal((await call(port, 'POST', '/sessions/local_a1/choice', { body })).status, 400, JSON.stringify(body))
  }
  assert.equal((await call(port, 'POST', '/sessions/local_zz/choice', { body: { effort: 'low' } })).status, 404)
  assert.equal((await call(port, 'GET', '/sessions/local_zz/choice')).status, 404)
  assert.equal((await call(port, 'GET', '/sessions/%E0/choice')).status, 400)
  assert.equal((await call(port, 'POST', '/sessions/local_a1/choice', { body: { effort: 'low' }, token: null })).status, 403)
})

test('the hub quits when nobody talks to it for its idle time', async t => {
  const { child } = await startHub(t, { MASTERMIND_IDLE_MS: '300' })
  const code = await exited(child)
  assert.equal(code, 0)
})

test('POST /quit stops the hub', async t => {
  const { port, child } = await startHub(t)
  const stopping = exited(child)
  assert.equal((await call(port, 'POST', '/quit')).status, 204)
  assert.equal(await stopping, 0)
})

test('a second hub on a busy port leaves quietly', async t => {
  const { port } = await startHub(t)
  const second = spawn(process.execPath, [serverPath], { env: { ...process.env, MASTERMIND_PORT: String(port), MASTERMIND_TOKEN: TOKEN, MASTERMIND_STATE_DIR: stateDir(t) } })
  t.after(() => second.kill())
  assert.equal(await exited(second), 0)
})

const session = (port, sessionId = 'local_a1') => call(port, 'POST', '/sessions', { body: { sessionId, cwd: 'E:/x', status: 'working' } })

test('a map event keeps the board fields it carries, each checked, and drops the rest', async t => {
  const { port } = await startHub(t)
  await session(port)
  const body = {
    kind: 'begin',
    tool: 'Bash',
    id: 'toolu_01AbC-9',
    station: 'shell',
    label: 'Run the tests',
    from: 'agents',
    status: 'run',
    agentId: 'a3765dafb99c09c43',
    task: 'bqooi6xnw',
    mark: 'switch',
    uncounted: true,
    model: 'claude-opus-5-5',
    step: 3,
    context: 41.5,
    command: 'echo TOKEN=abc',
  }
  await call(port, 'POST', '/sessions/local_a1/events', { body })
  const [event] = (await call(port, 'GET', '/events?since=0')).json
  const { seq, at, ...kept } = event
  assert.equal(typeof seq, 'number')
  assert.equal(typeof at, 'number')
  const { command, ...expected } = body
  assert.deepEqual(kept, { sessionId: 'local_a1', ...expected })
})

test('a map field of the wrong shape is dropped, the event kept', async t => {
  const { port } = await startHub(t)
  await session(port)
  const body = {
    kind: 'begin',
    id: 'has space',
    station: 'kitchen',
    from: 'nowhere',
    status: 'maybe',
    agentId: '../x',
    task: 'a/b',
    mark: 'big',
    uncounted: 'yes',
    model: 42,
    step: -1,
    context: 140,
  }
  assert.equal((await call(port, 'POST', '/sessions/local_a1/events', { body })).status, 200)
  const [event] = (await call(port, 'GET', '/events?since=0')).json
  assert.deepEqual(Object.keys(event).sort(), ['at', 'kind', 'seq', 'sessionId'])
})

test('the chat keeps a session\'s prompts and answers, oldest first, the newest 200', async t => {
  const { port } = await startHub(t)
  await session(port)
  for (let i = 1; i <= 202; i++) {
    const from = i % 2 ? 'you' : 'claude'
    assert.equal((await call(port, 'POST', '/sessions/local_a1/chat', { body: { from, text: `message ${i}` } })).status, 200)
  }
  const chat = (await call(port, 'GET', '/sessions/local_a1/chat')).json
  assert.equal(chat.length, 200)
  assert.deepEqual(chat[0], { from: 'you', text: 'message 3', at: chat[0].at })
  assert.equal(chat.at(-1).text, 'message 202')
  assert.equal(chat.at(-1).from, 'claude')
})

test('a seed sets the chat from the conversation, keeps its order and the newest 200, and replaces what the hub held', async t => {
  const { port } = await startHub(t)
  await session(port)
  const entries = Array.from({ length: 202 }, (_, i) => ({ from: i % 2 ? 'claude' : 'you', text: `old ${i + 1}` }))
  const seeded = await call(port, 'POST', '/sessions/local_a1/chat/seed', { body: { entries } })
  assert.equal(seeded.status, 200)
  assert.deepEqual(seeded.json, { seeded: true })
  const chat = (await call(port, 'GET', '/sessions/local_a1/chat')).json
  assert.equal(chat.length, 200)
  assert.deepEqual([chat[0].text, chat.at(-1).text], ['old 3', 'old 202'])
  assert.ok(chat.every((entry, i) => i === 0 || entry.at > chat[i - 1].at))
  await call(port, 'POST', '/sessions/local_a1/chat', { body: { from: 'you', text: 'live' } })
  const again = await call(port, 'POST', '/sessions/local_a1/chat/seed', { body: { entries: [{ from: 'you', text: 'live' }, { from: 'claude', text: 'answer' }] } })
  assert.deepEqual(again.json, { seeded: true })
  const replaced = (await call(port, 'GET', '/sessions/local_a1/chat')).json
  assert.deepEqual(replaced.map(entry => entry.text), ['live', 'answer'])
  await call(port, 'POST', '/sessions/local_a1/chat', { body: { from: 'you', text: 'next' } })
  const after = (await call(port, 'GET', '/sessions/local_a1/chat')).json
  assert.equal(after.at(-1).text, 'next')
  assert.ok(after.at(-1).at > after.at(-2).at)
})

test('a seed drops entries without text or a speaker, and is refused for a session the hub does not know', async t => {
  const { port } = await startHub(t)
  await session(port)
  const entries = [{ from: 'you', text: 'hola' }, { from: 'robot', text: 'x' }, { from: 'claude', text: ' ' }, 'nope', { from: 'claude', text: 'listo' }]
  await call(port, 'POST', '/sessions/local_a1/chat/seed', { body: { entries } })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/chat')).json.map(e => [e.from, e.text]), [['you', 'hola'], ['claude', 'listo']])
  assert.equal((await call(port, 'POST', '/sessions/local_a1/chat/seed', { body: { entries: 'x' } })).status, 400)
  assert.equal((await call(port, 'POST', '/sessions/local_zz/chat/seed', { body: { entries: [] } })).status, 404)
})

test('a seeded entry is marked as seeded, and keeps the spoken summary the hub held for the same answer', async t => {
  const { port } = await startHub(t)
  await session(port)
  const sent = await call(port, 'POST', '/sessions/local_a1/chat', { body: { from: 'claude', text: 'Una respuesta larga', summarizing: true } })
  await call(port, 'POST', '/sessions/local_a1/chat/spoken', { body: { at: sent.json.at, spoken: 'Un resumen.' } })
  const entries = [{ from: 'you', text: 'hola' }, { from: 'claude', text: 'Una respuesta larga' }]
  await call(port, 'POST', '/sessions/local_a1/chat/seed', { body: { entries } })
  const chat = (await call(port, 'GET', '/sessions/local_a1/chat')).json
  assert.deepEqual(
    chat.map(({ at, ...entry }) => entry),
    [
      { from: 'you', text: 'hola', seeded: true },
      { from: 'claude', text: 'Una respuesta larga', seeded: true, spoken: 'Un resumen.' },
    ],
  )
})

test('an answer sent as being summarized waits for its spoken summary, which an empty one gives up', async t => {
  const { port } = await startHub(t)
  await session(port)
  const sent = await call(port, 'POST', '/sessions/local_a1/chat', { body: { from: 'claude', text: 'Respuesta', summarizing: true } })
  assert.equal(sent.status, 200)
  assert.equal(typeof sent.json.at, 'number')
  const [waiting] = (await call(port, 'GET', '/sessions/local_a1/chat')).json
  assert.deepEqual(waiting, { from: 'claude', text: 'Respuesta', at: sent.json.at, summarizing: true })
  assert.equal((await call(port, 'POST', '/sessions/local_a1/chat/spoken', { body: { at: sent.json.at, spoken: 'Resumen.' } })).status, 204)
  const [summarized] = (await call(port, 'GET', '/sessions/local_a1/chat')).json
  assert.deepEqual(summarized, { from: 'claude', text: 'Respuesta', at: sent.json.at, spoken: 'Resumen.' })

  const other = await call(port, 'POST', '/sessions/local_a1/chat', { body: { from: 'claude', text: 'Otra', summarizing: true } })
  await call(port, 'POST', '/sessions/local_a1/chat/spoken', { body: { at: other.json.at, spoken: '' } })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/chat')).json.at(-1), { from: 'claude', text: 'Otra', at: other.json.at })
})

test('a spoken summary needs an answer of the session at that time, and a session the hub knows', async t => {
  const { port } = await startHub(t)
  await session(port)
  const said = await call(port, 'POST', '/sessions/local_a1/chat', { body: { from: 'you', text: 'hola' } })
  assert.equal((await call(port, 'POST', '/sessions/local_a1/chat/spoken', { body: { at: said.json.at, spoken: 'x' } })).status, 404)
  assert.equal((await call(port, 'POST', '/sessions/local_a1/chat/spoken', { body: { at: 1, spoken: 'x' } })).status, 404)
  assert.equal((await call(port, 'POST', '/sessions/local_a1/chat/spoken', { body: { at: 'x', spoken: 'x' } })).status, 400)
  assert.equal((await call(port, 'POST', '/sessions/local_a1/chat/spoken', { body: { at: said.json.at, spoken: 3 } })).status, 400)
  assert.equal((await call(port, 'POST', '/sessions/local_zz/chat/spoken', { body: { at: 1, spoken: 'x' } })).status, 404)
})

test('a chat entry needs text, a speaker and a session the hub knows', async t => {
  const { port } = await startHub(t)
  await session(port)
  assert.equal((await call(port, 'POST', '/sessions/local_a1/chat', { body: { from: 'you', text: ' ' } })).status, 400)
  assert.equal((await call(port, 'POST', '/sessions/local_a1/chat', { body: { from: 'robot', text: 'hi' } })).status, 400)
  assert.equal((await call(port, 'POST', '/sessions/local_zz/chat', { body: { from: 'you', text: 'hi' } })).status, 404)
  assert.equal((await call(port, 'GET', '/sessions/%E0/chat')).status, 400)
  assert.equal((await call(port, 'GET', '/sessions/local_zz/chat')).status, 404)
})

test('once listening, the hub writes its port and token to hub.json, and removes it when it quits', async t => {
  const dir = stateDir(t)
  const { port, child } = await startHub(t, { MASTERMIND_STATE_DIR: dir })
  const file = join(dir, 'hub.json')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { port, token: TOKEN, pid: child.pid })

  const stopping = exited(child)
  await call(port, 'POST', '/quit')
  await stopping
  assert.equal(existsSync(file), false)
})

test("a second hub on a busy port leaves the first one's hub.json alone", async t => {
  const dir = stateDir(t)
  const { port, child } = await startHub(t, { MASTERMIND_STATE_DIR: dir })
  const second = spawn(process.execPath, [serverPath], { env: { ...process.env, MASTERMIND_PORT: String(port), MASTERMIND_TOKEN: 'other', MASTERMIND_STATE_DIR: dir } })
  t.after(() => second.kill())
  await exited(second)
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'hub.json'), 'utf8')), { port, token: TOKEN, pid: child.pid })
})

const WINDOW_ONLY = [
  '/window',
  '/asks/any/reply',
  '/sessions/local_a1/prompts',
  '/sessions/local_a1/decisions',
  '/sessions/local_a1/stop',
  '/sessions/local_a1/choice',
]

test("the token alone answers no ask and sends a session nothing: that takes the window's key", async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle' } })
  const { json } = await call(port, 'POST', '/asks', { body: { sessionId: 'local_a1', kind: 'permission', tool: 'Bash', summary: 'ls' }, windowKey: null })

  for (const windowKey of [null, OTHER_KEY, '', WINDOW_KEY.slice(1)]) {
    for (const path of WINDOW_ONLY) assert.equal((await call(port, 'POST', path, { body: {}, windowKey })).status, 403, `${path} ${windowKey}`)
    assert.equal((await call(port, 'POST', `/asks/${json.id}/reply`, { body: { decision: 'allow' }, windowKey })).status, 403)
  }
  assert.deepEqual((await call(port, 'GET', `/asks/${json.id}`, { windowKey: null })).json, { status: 'pending' })
  assert.deepEqual((await call(port, 'GET', '/window', { windowKey: null })).json, { open: false })
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/prompts', { windowKey: null })).json, [])

  assert.equal((await call(port, 'POST', `/asks/${json.id}/reply`, { body: { decision: 'allow' } })).status, 204)
  assert.equal((await call(port, 'POST', '/sessions/local_a1/prompts', { body: { text: 'hola' } })).status, 204)
  assert.equal((await call(port, 'POST', '/window')).status, 204)
})

test("the window's key alone, without the token, opens nothing", async t => {
  const { port } = await startHub(t)
  for (const path of WINDOW_ONLY) assert.equal((await call(port, 'POST', path, { body: {}, token: null })).status, 403, path)
})

test('the first key registered is the window for the life of the hub: the same again is taken, another is refused', async t => {
  const { port } = await startHub(t, {}, { windowKey: null })
  assert.equal((await call(port, 'POST', '/window')).status, 403)

  assert.equal((await call(port, 'POST', '/window/key', { body: { key: WINDOW_KEY }, token: null })).status, 403)
  for (const key of [undefined, 7, '', 'short', 'A'.repeat(64), 'a'.repeat(65), [WINDOW_KEY]]) {
    assert.equal((await call(port, 'POST', '/window/key', { body: { key } })).status, 400, String(key))
  }
  assert.equal((await call(port, 'POST', '/window')).status, 403)

  assert.equal((await call(port, 'POST', '/window/key', { body: { key: WINDOW_KEY } })).status, 204)
  assert.equal((await call(port, 'POST', '/window/key', { body: { key: WINDOW_KEY } })).status, 204)
  const other = await call(port, 'POST', '/window/key', { body: { key: OTHER_KEY }, windowKey: OTHER_KEY })
  assert.equal(other.status, 409)
  assert.equal((await call(port, 'POST', '/window', { windowKey: OTHER_KEY })).status, 403)
  assert.equal((await call(port, 'POST', '/window')).status, 204)
})

test('a session id that is not text is refused, in a report and in an ask, and nothing is kept', async t => {
  const { port } = await startHub(t)
  for (const sessionId of [['local_a1'], { toString: 'local_a1' }, 7, true, null]) {
    assert.equal((await call(port, 'POST', '/sessions', { body: { sessionId, cwd: 'E:/x', status: 'idle' } })).status, 400, JSON.stringify(sessionId))
    assert.equal((await call(port, 'POST', '/asks', { body: { sessionId, kind: 'permission', tool: 'Bash', summary: 'ls' } })).status, 400, JSON.stringify(sessionId))
  }
  assert.deepEqual((await call(port, 'GET', '/sessions')).json, [])
  assert.deepEqual((await call(port, 'GET', '/asks')).json, [])
})

test('an ask of a session the hub does not know is refused', async t => {
  const { port } = await startHub(t)
  const ask = { sessionId: 'local_ghost', kind: 'permission', tool: 'Bash', summary: 'ls' }

  assert.equal((await call(port, 'POST', '/asks', { body: ask })).status, 404)
  assert.deepEqual((await call(port, 'GET', '/asks')).json, [])

  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_ghost', cwd: 'E:/x', status: 'idle' } })
  assert.equal((await call(port, 'POST', '/asks', { body: ask })).status, 201)
})

test('a session holds up to 50 queued prompts: the next is refused until the mod takes them', async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle' } })
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_b2', cwd: 'E:/y', status: 'idle' } })
  for (let n = 1; n <= 50; n++) assert.equal((await call(port, 'POST', '/sessions/local_a1/prompts', { body: { text: `message ${n}` } })).status, 204, String(n))

  assert.equal((await call(port, 'POST', '/sessions/local_a1/prompts', { body: { text: 'one too many' } })).status, 429)
  assert.equal((await call(port, 'POST', '/sessions/local_b2/prompts', { body: { text: 'another session' } })).status, 204)
  assert.equal((await call(port, 'GET', '/sessions/local_a1/prompts')).json.length, 50)
  assert.equal((await call(port, 'POST', '/sessions/local_a1/prompts', { body: { text: 'room again' } })).status, 204)
})

test('a session holds up to 20 pending asks: the next is refused until one is answered or withdrawn', async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle' } })
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_b2', cwd: 'E:/y', status: 'idle' } })
  const ask = sessionId => call(port, 'POST', '/asks', { body: { sessionId, kind: 'permission', tool: 'Bash', summary: 'ls' } })
  const ids = []
  for (let n = 1; n <= 20; n++) ids.push((await ask('local_a1')).json.id)

  assert.equal((await ask('local_a1')).status, 429)
  assert.equal((await ask('local_b2')).status, 201)
  await call(port, 'POST', `/asks/${ids[0]}/reply`, { body: { decision: 'deny', reason: 'no' } })
  assert.equal((await ask('local_a1')).status, 201)
  assert.equal((await ask('local_a1')).status, 429)
  await call(port, 'DELETE', `/asks/${ids[1]}`)
  assert.equal((await ask('local_a1')).status, 201)
})

test("a question's ask keeps only the shape the window shows, cut to size", async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle' } })
  const option = n => ({ label: `Option ${n}`, description: 'd'.repeat(3000), extra: 'dropped' })
  const questions = [
    { question: 'Which one?', header: 'Pick', multiSelect: true, options: [option(1), { label: 7 }, null, option(2)], secret: 'x'.repeat(5000) },
    { question: 'q'.repeat(5000), options: Array.from({ length: 15 }, (_, n) => option(n)) },
    { question: 7, options: [option(1)] },
    { question: 'No options', options: 'none' },
    'not a question',
    ...Array.from({ length: 12 }, (_, n) => ({ question: `Extra ${n}`, options: [option(n)] })),
  ]
  const opened = await call(port, 'POST', '/asks', { body: { sessionId: 'local_a1', kind: 'question', questions } })
  assert.equal(opened.status, 201)

  const [kept] = (await call(port, 'GET', '/asks')).json
  assert.equal(kept.questions.length, 10)
  assert.deepEqual(kept.questions[0], {
    question: 'Which one?',
    header: 'Pick',
    multiSelect: true,
    options: [
      { label: 'Option 1', description: 'd'.repeat(1000) },
      { label: 'Option 2', description: 'd'.repeat(1000) },
    ],
  })
  assert.equal(kept.questions[1].question.length, 2000)
  assert.equal(kept.questions[1].options.length, 10)
  assert.deepEqual(kept.questions[1].header, '')
  assert.equal(kept.questions[1].multiSelect, false)
  assert.equal(kept.questions[2].question, 'Extra 0')

  for (const bad of [[{ question: 7 }], ['x'], [{ question: 'No options' }]]) {
    assert.equal((await call(port, 'POST', '/asks', { body: { sessionId: 'local_a1', kind: 'question', questions: bad } })).status, 400, JSON.stringify(bad))
  }
})
