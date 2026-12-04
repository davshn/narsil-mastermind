import { spawn } from 'node:child_process'
import { request } from 'node:http'
import { connect } from 'node:net'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const serverPath = fileURLToPath(new URL('./server.mjs', import.meta.url))
const TOKEN = 'test-token'

// Starts a hub and resolves once it says which port it listens on.
function startHub(t, env = {}) {
  const child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, MASTERMIND_PORT: '0', MASTERMIND_TOKEN: TOKEN, ...env },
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

// One request to the hub. The token is sent unless options.token says otherwise.
function call(port, method, path, options = {}) {
  const { body, token = TOKEN, host = `127.0.0.1:${port}`, raw } = options
  const headers = { host }
  if (token !== null) headers['x-mastermind-token'] = token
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
        resolve({ status: res.statusCode, text, json })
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
  assert.deepEqual(res.json, { name: 'narsil-mastermind-hub', ok: true })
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

test('a hub started without a token refuses every protected request', async t => {
  const { port } = await startHub(t, { MASTERMIND_TOKEN: '' })
  assert.equal((await call(port, 'GET', '/sessions', { token: '' })).status, 403)
  assert.equal((await call(port, 'POST', '/asks', { token: '', body: {} })).status, 403)
})

test('a session reports itself and the list puts what needs you first', async t => {
  const { port } = await startHub(t)
  const working = { sessionId: 'local_a1', cwd: 'E:/Proyectos/one', title: 'One', status: 'working' }
  const waiting = { sessionId: 'local_b2', cwd: 'E:/Proyectos/two', title: 'Two', status: 'waiting' }
  assert.equal((await call(port, 'POST', '/sessions', { body: working })).status, 204)
  assert.equal((await call(port, 'POST', '/sessions', { body: waiting })).status, 204)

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
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'done' } })
  const res = await call(port, 'GET', '/sessions')
  assert.deepEqual(res.json.map(s => [s.sessionId, s.status]), [['local_a1', 'done']])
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

test('a permission waits as pending until it is decided', async t => {
  const { port } = await startHub(t)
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
  const { json } = await call(port, 'POST', '/asks', { body: { sessionId: 'local_a1', kind: 'permission', tool: 'Bash', summary: 'ls' } })
  assert.equal((await call(port, 'POST', `/asks/${json.id}/reply`, { body: { decision: 'maybe' } })).status, 400)
  assert.equal((await call(port, 'POST', `/asks/${json.id}/reply`, { body: { decision: 'allow' } })).status, 204)
  assert.equal((await call(port, 'POST', `/asks/${json.id}/reply`, { body: { decision: 'deny' } })).status, 409)
})

test('a question is answered with its answers', async t => {
  const { port } = await startHub(t)
  const questions = [{ question: 'Which port?', options: ['47290', '47291'] }]
  const { json } = await call(port, 'POST', '/asks', { body: { sessionId: 'local_a1', kind: 'question', questions } })
  assert.deepEqual((await call(port, 'GET', '/asks')).json.map(a => [a.kind, a.questions]), [['question', questions]])

  assert.equal((await call(port, 'POST', `/asks/${json.id}/reply`, { body: { decision: 'allow' } })).status, 400)
  const answers = { 'Which port?': '47290' }
  assert.equal((await call(port, 'POST', `/asks/${json.id}/reply`, { body: { answers } })).status, 204)
  assert.deepEqual((await call(port, 'GET', `/asks/${json.id}`)).json, { status: 'answered', reply: { answers } })
})

test('an ask with an unknown kind or a bad session id is refused', async t => {
  const { port } = await startHub(t)
  assert.equal((await call(port, 'POST', '/asks', { body: { sessionId: 'local_a1', kind: 'wish' } })).status, 400)
  assert.equal((await call(port, 'POST', '/asks', { body: { sessionId: 'nope', kind: 'permission', tool: 'Bash' } })).status, 400)
})

test('a withdrawn ask is gone and wakes its readers', async t => {
  const { port } = await startHub(t)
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

test('dictated prompts wait in their session queue until the mod takes them', async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle' } })
  assert.equal((await call(port, 'POST', '/sessions/local_a1/prompts', { body: { text: 'run the tests' } })).status, 204)
  assert.equal((await call(port, 'POST', '/sessions/local_a1/prompts', { body: { text: 'then open the PR' } })).status, 204)

  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/prompts')).json, [{ text: 'run the tests' }, { text: 'then open the PR' }])
  assert.deepEqual((await call(port, 'GET', '/sessions/local_a1/prompts')).json, [])
})

test('a prompt needs text and a session the hub knows', async t => {
  const { port } = await startHub(t)
  await call(port, 'POST', '/sessions', { body: { sessionId: 'local_a1', cwd: 'E:/x', status: 'idle' } })
  assert.equal((await call(port, 'POST', '/sessions/local_a1/prompts', { body: { text: '  ' } })).status, 400)
  assert.equal((await call(port, 'POST', '/sessions/local_zz/prompts', { body: { text: 'hi' } })).status, 404)
  assert.equal((await call(port, 'POST', '/sessions/%E0/prompts', { body: { text: 'hi' } })).status, 400)
  assert.equal((await call(port, 'GET', '/sessions/local_zz/prompts')).status, 404)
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
  const second = spawn(process.execPath, [serverPath], { env: { ...process.env, MASTERMIND_PORT: String(port), MASTERMIND_TOKEN: TOKEN } })
  t.after(() => second.kill())
  assert.equal(await exited(second), 0)
})
