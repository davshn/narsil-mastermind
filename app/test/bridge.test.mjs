import { test } from 'node:test'
import assert from 'node:assert/strict'

import bridgeModule from '../bridge.cjs'

const { createBridge } = bridgeModule

// A hub client that records what it is asked and answers ok.
function fakeHub(json = []) {
  const calls = []
  return {
    calls,
    request: async (method, path, body) => {
      calls.push(body === undefined ? [method, path] : [method, path, body])
      return { ok: true, status: 200, json }
    },
  }
}

const ASK = '2b1d5c3e-9a8f-4c1b-8d2e-6f7a8b9c0d1e'

test('each call goes to its hub request', async () => {
  const hub = fakeHub([{ seq: 1 }])
  const bridge = createBridge(hub)
  assert.deepEqual(await bridge.sessions(), [{ seq: 1 }])
  await bridge.events(41)
  await bridge.chat('local_a1')
  await bridge.asks()
  await bridge.prompt('local_a1', '  Run the tests  ')
  await bridge.reply(ASK, { decision: 'allow' })
  await bridge.reply(ASK, { decision: 'deny', reason: 'Not now' })
  await bridge.reply(ASK, { answers: { 'Which?': 'A' } })
  assert.deepEqual(hub.calls, [
    ['GET', '/sessions'],
    ['GET', '/events?since=41'],
    ['GET', '/sessions/local_a1/chat'],
    ['GET', '/asks'],
    ['POST', '/sessions/local_a1/prompts', { text: 'Run the tests' }],
    ['POST', `/asks/${ASK}/reply`, { decision: 'allow' }],
    ['POST', `/asks/${ASK}/reply`, { decision: 'deny', reason: 'Not now' }],
    ['POST', `/asks/${ASK}/reply`, { answers: { 'Which?': 'A' } }],
  ])
})

test('what the page sends is checked before it reaches the hub', async () => {
  const hub = fakeHub()
  const bridge = createBridge(hub)
  const refused = [
    bridge.events('1; DROP'),
    bridge.events(-3),
    bridge.chat('../asks'),
    bridge.prompt('local_a1', '   '),
    bridge.prompt('local_a1', 'x'.repeat(20_001)),
    bridge.prompt('bad id', 'hi'),
    bridge.reply('../quit', { decision: 'allow' }),
    bridge.reply(ASK, { decision: 'always' }),
    bridge.reply(ASK, { decision: 'allow', updatedPermissions: [{}] }),
    bridge.reply(ASK, { answers: { 'Which?': 3 } }),
    bridge.reply(ASK, { answers: [] }),
    bridge.reply(ASK, null),
  ]
  for (const call of refused) assert.equal(await call, null)
  assert.deepEqual(hub.calls, [])
})

test('a hub that is down answers null, which the page shows as such', async () => {
  const bridge = createBridge({ request: async () => ({ ok: false, status: 0, json: undefined }) })
  assert.equal(await bridge.sessions(), null)
  assert.equal(await bridge.prompt('local_a1', 'hi'), null)
})

test('a sent prompt or reply answers true', async () => {
  const bridge = createBridge({ request: async () => ({ ok: true, status: 204, json: undefined }) })
  assert.equal(await bridge.prompt('local_a1', 'hi'), true)
  assert.equal(await bridge.reply(ASK, { decision: 'allow' }), true)
})
