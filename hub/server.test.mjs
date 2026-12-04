import { spawn } from 'node:child_process'
import { request } from 'node:http'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const serverPath = fileURLToPath(new URL('./server.mjs', import.meta.url))

// Starts the hub on a free port and resolves with that port once it says it is listening.
function startHub(t) {
  const child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, MASTERMIND_PORT: '0' },
  })
  t.after(() => child.kill())
  return new Promise((resolve, reject) => {
    let output = ''
    child.stdout.on('data', chunk => {
      output += chunk
      const port = output.match(/listening (\d+)/)?.[1]
      if (port) resolve(Number(port))
    })
    child.on('exit', code => reject(new Error(`hub exited with ${code}: ${output}`)))
  })
}

function get(port, path, host = `127.0.0.1:${port}`) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers: { host } }, res => {
      let body = ''
      res.on('data', chunk => (body += chunk))
      res.on('end', () => resolve({ status: res.statusCode, body }))
    })
    req.on('error', reject)
    req.end()
  })
}

test('GET /health answers that the hub is up', async t => {
  const port = await startHub(t)
  const res = await get(port, '/health')
  assert.equal(res.status, 200)
  assert.deepEqual(JSON.parse(res.body), { name: 'narsil-mastermind-hub', ok: true })
})

test('a request under another host name is turned away', async t => {
  const port = await startHub(t)
  const res = await get(port, '/health', `evil.example:${port}`)
  assert.equal(res.status, 403)
})

test('an unknown path is not found', async t => {
  const port = await startHub(t)
  const res = await get(port, '/nothing')
  assert.equal(res.status, 404)
})
