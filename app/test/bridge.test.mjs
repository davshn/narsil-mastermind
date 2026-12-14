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

test('decide sends the approval or discard of a proposed idea, and refuses anything else', async () => {
  const hub = fakeHub()
  const bridge = createBridge(hub)
  await bridge.decide('local_a1', 'i1-1', true)
  await bridge.decide('local_a1', 'i1-2', false)
  for (const refused of [bridge.decide('bad id', 'i1-1', true), bridge.decide('local_a1', '../quit', true), bridge.decide('local_a1', 'i1-1', 'yes')]) {
    assert.equal(await refused, null)
  }
  assert.deepEqual(hub.calls, [
    ['POST', '/sessions/local_a1/decisions', { id: 'i1-1', approve: true }],
    ['POST', '/sessions/local_a1/decisions', { id: 'i1-2', approve: false }],
  ])
})

test("live reads a session's reply as it is written, and refuses a malformed id", async () => {
  const hub = fakeHub({ text: 'Hola' })
  const bridge = createBridge(hub)
  assert.deepEqual(await bridge.live('local_a1'), { text: 'Hola' })
  assert.equal(await bridge.live('../quit'), null)
  assert.deepEqual(hub.calls, [['GET', '/sessions/local_a1/live']])
})

test("commands reads a session's slash commands, and refuses a malformed id", async () => {
  const hub = fakeHub([{ name: 'compact', description: 'd' }])
  const bridge = createBridge(hub)
  assert.deepEqual(await bridge.commands('local_a1'), [{ name: 'compact', description: 'd' }])
  assert.equal(await bridge.commands('../quit'), null)
  assert.deepEqual(hub.calls, [['GET', '/sessions/local_a1/commands']])
})

test('stop asks the hub to stop a session, and refuses a malformed id', async () => {
  const hub = fakeHub()
  const bridge = createBridge(hub)
  assert.equal(await bridge.stop('local_a1'), true)
  assert.equal(await bridge.stop('../quit'), null)
  assert.deepEqual(hub.calls, [['POST', '/sessions/local_a1/stop', {}]])
})

test('archive asks the hub to archive a session in the Claude app, and refuses a malformed id', async () => {
  const hub = fakeHub()
  const bridge = createBridge(hub)
  assert.equal(await bridge.archive('local_a1'), true)
  assert.equal(await bridge.archive('../quit'), null)
  assert.equal(await bridge.archive(undefined), null)
  assert.deepEqual(hub.calls, [['POST', '/archives', { sessionId: 'local_a1' }]])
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

test("choose sends a session's model and effort, each a Claude model or a level, or null for the session's own", async () => {
  const hub = fakeHub({ model: 'claude-mythos-5-2' })
  const bridge = createBridge(hub)
  assert.deepEqual(await bridge.choose('local_a1', { model: 'claude-mythos-5-2', effort: null }), { model: 'claude-mythos-5-2' })
  await bridge.choose('local_a1', { model: null, effort: 'xhigh' })
  assert.deepEqual(hub.calls, [
    ['POST', '/sessions/local_a1/choice', { model: 'claude-mythos-5-2', effort: null }],
    ['POST', '/sessions/local_a1/choice', { model: null, effort: 'xhigh' }],
  ])
  const refused = [
    bridge.choose('../quit', { model: null, effort: null }),
    bridge.choose('local_a1', { model: 'gpt-5', effort: null }),
    bridge.choose('local_a1', { model: null, effort: 'huge' }),
    bridge.choose('local_a1', { model: null }),
    bridge.choose('local_a1', { model: null, effort: null, extra: 1 }),
    bridge.choose('local_a1', null),
  ]
  for (const call of refused) assert.equal(await call, null)
  assert.equal(hub.calls.length, 2)
})

test("queue reads a session's messages waiting in the hub; unqueue takes one back, false once the mod took it", async () => {
  const hub = fakeHub([{ id: 'q1', text: 'hola' }])
  const bridge = createBridge(hub)
  assert.deepEqual(await bridge.queue('local_a1'), [{ id: 'q1', text: 'hola' }])
  assert.equal(await bridge.queue('../quit'), null)
  assert.equal(await bridge.unqueue('local_a1', 'q1'), true)
  assert.equal(await bridge.unqueue('local_a1', '../x'), null)
  assert.equal(await bridge.unqueue('nope id', 'q1'), null)
  assert.deepEqual(hub.calls, [['GET', '/sessions/local_a1/queue'], ['DELETE', '/sessions/local_a1/prompts/q1']])

  const gone = createBridge({ request: async () => ({ ok: false, status: 404, json: null }) })
  assert.equal(await gone.unqueue('local_a1', 'q1'), false)
  const down = createBridge({ request: async () => ({ ok: false, status: 503, json: null }) })
  assert.equal(await down.unqueue('local_a1', 'q1'), null)
})

test('forget removes a session from the hub, only by a well-formed id', async () => {
  const hub = fakeHub()
  const bridge = createBridge(hub)
  assert.equal(await bridge.forget('local_a1'), true)
  assert.equal(await bridge.forget('../asks'), null)
  assert.equal(await bridge.forget(undefined), null)
  assert.deepEqual(hub.calls, [['DELETE', '/sessions/local_a1']])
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

test('no reply shape the page could make widens a permission or reaches a hub path it should not', async () => {
  const hub = fakeHub()
  const bridge = createBridge(hub)
  const hostile = [
    { decision: 'allow', updatedInput: { command: 'rm -rf /' } },
    { decision: 'allow', reason: 'because' },
    { behavior: 'allow' },
    { decision: 'deny', reason: 5 },
    { decision: 'deny', reason: 'x'.repeat(2001) },
    { decision: 'deny', reason: 'no', updatedPermissions: [{}] },
    'allow',
    [{ decision: 'allow' }],
    { answers: {} },
    { answers: { 'Which?': ['A'] } },
    { answers: { 'Which?': 'x'.repeat(20_001) } },
    { answers: { 'Which?': 'A' }, decision: 'allow' },
  ]
  for (const reply of hostile) assert.equal(await bridge.reply(ASK, reply), null, JSON.stringify(reply).slice(0, 80))
  for (const id of ['a/b', 'a?b', '../asks', 'x'.repeat(65), '']) assert.equal(await bridge.reply(id, { decision: 'allow' }), null, id)
  assert.deepEqual(hub.calls, [])
})

test("project reads the record of the session's own folder, as the hub knows it", async () => {
  const hub = fakeHub([{ sessionId: 'local_a1', cwd: 'E:\\Proyectos\\shelf' }])
  const asked = []
  const reader = { read: async cwd => (asked.push(cwd), { project: { name: 'Desk Shelf' } }) }
  const bridge = createBridge(hub, reader)
  assert.deepEqual(await bridge.project('local_a1'), { project: { name: 'Desk Shelf' } })
  assert.deepEqual(asked, ['E:\\Proyectos\\shelf'])
  assert.deepEqual(hub.calls, [['GET', '/sessions']])
})

test('project takes no path from the page, and answers null for a session it does not know', async () => {
  const hub = fakeHub([{ sessionId: 'local_a1', cwd: 'E:\\Proyectos\\shelf' }])
  const asked = []
  const bridge = createBridge(hub, { read: async cwd => (asked.push(cwd), { project: null }) })
  const ids = ['../etc', 'E:\\Proyectos\\shelf', 'local_a1/../x', '', 5, 'local_', `local_${'a'.repeat(65)}`, 'local_a\n', 'LOCAL_x', null, {}, ['local_a1']]
  for (const id of ids) assert.equal(await bridge.project(id), null, JSON.stringify(id))
  // An id of the wrong kind never reaches the hub.
  assert.deepEqual(hub.calls, [])
  assert.equal(await bridge.project('local_b2'), null)
  assert.deepEqual(asked, [])
  const down = createBridge({ request: async () => ({ ok: false, status: 0, json: undefined }) }, { read: async () => ({ project: null }) })
  assert.equal(await down.project('local_a1'), null)
  for (const json of [{ a: 1 }, null, 'x', [{ sessionId: 'local_a1' }], [{ sessionId: 'local_a1', cwd: 5 }], [null, 7]]) {
    assert.equal(await createBridge(fakeHub(json), { read: async cwd => (asked.push(cwd), { project: null }) }).project('local_a1'), null)
  }
  assert.deepEqual(asked, [])
})

test('project passes on the picture the page holds, only as short text', async () => {
  const known = []
  const reader = { read: async (_, picture) => (known.push(picture), { project: null }) }
  const bridge = createBridge(fakeHub([{ sessionId: 'local_a1', cwd: 'E:\\Proyectos\\shelf' }]), reader)
  for (const picture of ['png:1:2', 5, { a: 1 }, 'x'.repeat(101), undefined]) await bridge.project('local_a1', picture)
  assert.deepEqual(known, ['png:1:2', undefined, undefined, undefined, undefined])
})

test('answers go on as checked, a question named __proto__ included', async () => {
  const hub = fakeHub()
  const answers = Object.fromEntries([['__proto__', 'p'], ['Which?', 'A']])
  assert.equal(await createBridge(hub).reply(ASK, { answers }), true)
  const sent = hub.calls[0][2].answers
  assert.notEqual(sent, answers)
  assert.equal(JSON.stringify(sent), '{"__proto__":"p","Which?":"A"}')
})

test("audit reads the vulnerability audit of the session's own folder, as the hub knows it", async () => {
  const hub = fakeHub([{ sessionId: 'local_a1', cwd: 'E:/Proyectos/landing' }])
  const asked = []
  const audits = { read: cwd => (asked.push(cwd), { state: 'scanning' }) }
  const bridge = createBridge(hub, undefined, audits)
  assert.deepEqual(await bridge.audit('local_a1'), { state: 'scanning' })
  assert.deepEqual(asked, ['E:/Proyectos/landing'])
  // No path from the page, and nothing for a session the hub does not know.
  for (const id of ['E:/Proyectos', '../x', 'local_a1/..', 5, undefined]) assert.equal(await bridge.audit(id), null, JSON.stringify(id))
  assert.equal(await bridge.audit('local_b2'), null)
  assert.deepEqual(asked, ['E:/Proyectos/landing'])
})

test("a session whose folder is a network share, or has no drive, has no project and no audit: the folder is never used", async () => {
  const folders = ['\\\\server\\share\\repo', '//server/share/repo', '\\\\?\\UNC\\server\\share', '\\\\?\\C:\\repo', 'repo', 'C:repo', 'C:\\repo\0', '']
  for (const cwd of folders) {
    const asked = []
    const hub = fakeHub([{ sessionId: 'local_a1', cwd, title: 'x', status: 'idle' }])
    const projects = { read: async folder => (asked.push(folder), { project: null }) }
    const audits = { read: folder => (asked.push(folder), { state: 'scanning' }) }
    const bridge = createBridge(hub, projects, audits, 'win32')

    assert.equal(await bridge.project('local_a1'), null, cwd)
    assert.equal(await bridge.audit('local_a1'), null, cwd)
    assert.deepEqual(asked, [], cwd)
  }

  const asked = []
  const hub = fakeHub([{ sessionId: 'local_a1', cwd: 'E:\\Proyectos\\anduril', title: 'x', status: 'idle' }])
  const bridge = createBridge(hub, undefined, { read: folder => (asked.push(folder), { state: 'scanning' }) }, 'win32')
  assert.deepEqual(await bridge.audit('local_a1'), { state: 'scanning' })
  assert.deepEqual(asked, ['E:\\Proyectos\\anduril'])
})
