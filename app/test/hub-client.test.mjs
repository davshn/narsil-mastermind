import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

import client from '../hub-client.cjs'

const { createHubClient } = client
const serverPath = fileURLToPath(new URL('../../hub/server.mjs', import.meta.url))

function stateDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mastermind-window-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function startHub(t, dir, token = 'window-token', port = '0') {
  const child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, MASTERMIND_PORT: port, MASTERMIND_TOKEN: token, MASTERMIND_STATE_DIR: dir },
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

test('the client finds the hub through hub.json and talks to it with its token', async t => {
  const dir = stateDir(t)
  await startHub(t, dir)
  const hub = createHubClient({ stateDir: dir })

  const reply = await hub.request('GET', '/sessions')
  assert.equal(reply.ok, true)
  assert.deepEqual(reply.json, [])
  assert.equal((await hub.request('POST', '/sessions', { sessionId: 'local_a1', cwd: 'E:/x', title: 'x', status: 'idle' })).ok, true)
  assert.equal((await hub.request('GET', '/sessions')).json.length, 1)
})

test('without hub.json there is no hub to talk to', async t => {
  const hub = createHubClient({ stateDir: stateDir(t) })
  assert.deepEqual(await hub.request('GET', '/sessions'), { ok: false, status: 0, json: undefined })
})

test('a hub.json left by a hub that is gone, or that is not one, is not trusted', async t => {
  const dir = stateDir(t)
  writeFileSync(join(dir, 'hub.json'), JSON.stringify({ port: 1, token: 'x', pid: 1 }))
  assert.equal((await createHubClient({ stateDir: dir }).request('GET', '/sessions')).ok, false)

  writeFileSync(join(dir, 'hub.json'), JSON.stringify({ port: 'eighty', token: 7 }))
  assert.equal((await createHubClient({ stateDir: dir }).request('GET', '/sessions')).ok, false)
})

test('a token the hub does not take is refused', async t => {
  const dir = stateDir(t)
  const { port } = await startHub(t, dir)
  writeFileSync(join(dir, 'hub.json'), JSON.stringify({ port, token: 'wrong', pid: 1 }))
  const reply = await createHubClient({ stateDir: dir }).request('GET', '/sessions')
  assert.equal(reply.ok, false)
  assert.equal(reply.status, 403)
})

const KEY = 'c'.repeat(64)
const OTHER_KEY = 'd'.repeat(64)

test("the window's beat makes the hub count it as open", async t => {
  const dir = stateDir(t)
  await startHub(t, dir)
  const hub = createHubClient({ stateDir: dir, windowKey: () => KEY })
  assert.deepEqual((await hub.request('GET', '/window')).json, { open: false })
  await hub.beat()
  assert.deepEqual((await hub.request('GET', '/window')).json, { open: true })
})

test('a client with the token and no window key reads the hub, and its beat and its messages are refused', async t => {
  const dir = stateDir(t)
  await startHub(t, dir)
  const hub = createHubClient({ stateDir: dir })

  assert.equal((await hub.request('GET', '/sessions')).ok, true)
  assert.equal((await hub.beat()).status, 403)
  assert.equal((await hub.request('POST', '/sessions/local_a1/prompts', { text: 'hola' })).status, 403)
})

test('a hub that started again with the same token gets the window key again, with no request lost', async t => {
  const dir = stateDir(t)
  const first = await startHub(t, dir)
  const hub = createHubClient({ stateDir: dir, windowKey: () => KEY })
  assert.equal((await hub.beat()).ok, true)

  // The same port and token, as the mod's hub has after a restart: nothing in hub.json tells the window it is a new one.
  first.child.kill()
  await new Promise(resolve => first.child.on('exit', resolve))
  await startHub(t, dir, 'window-token', String(first.port))

  assert.equal((await hub.beat()).ok, true)
  assert.deepEqual((await hub.request('GET', '/window')).json, { open: true })
})

test('when another program registered its key first, the window is told once, still reads, and takes over after a restart', async t => {
  const dir = stateDir(t)
  const first = await startHub(t, dir)
  const thief = createHubClient({ stateDir: dir, windowKey: () => OTHER_KEY })
  assert.equal((await thief.beat()).ok, true)

  let told = 0
  const hub = createHubClient({ stateDir: dir, windowKey: () => KEY, onDisplaced: () => told++ })
  assert.equal((await hub.beat()).status, 403)
  assert.equal((await hub.beat()).status, 403)
  assert.equal((await hub.request('GET', '/sessions')).ok, true)
  assert.equal(told, 1)

  first.child.kill()
  await new Promise(resolve => first.child.on('exit', resolve))
  await startHub(t, dir, 'next-token')
  assert.equal((await hub.beat()).ok, true)
  assert.equal(told, 1)
})

test('a new hub (a new hub.json) is found without restarting the window', async t => {
  const dir = stateDir(t)
  const first = await startHub(t, dir, 'first')
  const hub = createHubClient({ stateDir: dir })
  assert.equal((await hub.request('GET', '/sessions')).ok, true)
  first.child.kill()
  await new Promise(resolve => first.child.on('exit', resolve))
  await startHub(t, dir, 'second')
  assert.equal((await hub.request('GET', '/sessions')).ok, true)
})

// A local server that is not the hub, recording every request and its headers.
async function recorder(t, health = { name: 'something-else', ok: true }) {
  const { createServer } = await import('node:http')
  const seen = []
  const server = createServer((req, res) => {
    seen.push({ path: req.url, token: req.headers['x-mastermind-token'] })
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(req.url === '/health' ? health : []))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { port: server.address().port, seen }
}

test('a stale hub.json pointing at something that is not the hub never gets the token', async t => {
  const dir = stateDir(t)
  for (const health of [{ name: 'something-else', ok: true }, 'not json', null]) {
    const other = await recorder(t, health)
    writeFileSync(join(dir, 'hub.json'), JSON.stringify({ port: other.port, token: 'secret-token', pid: 1 }))
    const reply = await createHubClient({ stateDir: dir }).request('GET', '/sessions')
    assert.equal(reply.ok, false)
    assert.deepEqual(other.seen.map(r => r.path), ['/health'])
    assert.ok(other.seen.every(r => r.token === undefined))
  }
})

test('a malformed hub.json makes no request at all', async t => {
  const dir = stateDir(t)
  const other = await recorder(t, { name: 'narsil-mastermind-hub', ok: true })
  const files = [
    '',
    '{"port":',
    'null',
    '[]',
    '"x"',
    JSON.stringify({ port: String(other.port), token: 't' }),
    JSON.stringify({ port: 0, token: 't' }),
    JSON.stringify({ port: 70000, token: 't' }),
    JSON.stringify({ port: other.port + 0.5, token: 't' }),
    JSON.stringify({ port: other.port }),
    JSON.stringify({ port: other.port, token: '' }),
    JSON.stringify({ port: other.port, token: 7 }),
  ]
  for (const text of files) {
    writeFileSync(join(dir, 'hub.json'), text)
    assert.equal((await createHubClient({ stateDir: dir }).request('GET', '/sessions')).ok, false, text)
  }
  assert.deepEqual(other.seen, [])
})
