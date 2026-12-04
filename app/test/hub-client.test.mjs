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

function startHub(t, dir, token = 'window-token') {
  const child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, MASTERMIND_PORT: '0', MASTERMIND_TOKEN: token, MASTERMIND_STATE_DIR: dir },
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

test("the window's beat makes the hub count it as open", async t => {
  const dir = stateDir(t)
  await startHub(t, dir)
  const hub = createHubClient({ stateDir: dir })
  assert.deepEqual((await hub.request('GET', '/window')).json, { open: false })
  await hub.beat()
  assert.deepEqual((await hub.request('GET', '/window')).json, { open: true })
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
