import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

type On = Parameters<TestBody>[1]
type Post = { path: string; token: string | undefined; body: Record<string, unknown> }

const TOKEN = 'stored-token'
// The engine stamps origin and presentation on a typed command; a test leaves them out.
const mastermind = (args: string) => ({ command: 'mastermind', args }) as never

// What the engine and the hub do for the mod in every test. The hub is up
// unless options.isUp is false; starting it (the PowerShell run) brings it up.
function engine(on: On, options: { isUp?: boolean; token?: string } = {}) {
  const hub = { isUp: options.isUp ?? true }
  const posts: Post[] = []
  const runs: { argv: readonly string[]; env: Record<string, string> }[] = []
  const store: Record<string, unknown> = options.token === undefined ? { hubToken: TOKEN } : options.token ? { hubToken: options.token } : {}

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('env.get', (_, e) => ({ value: e.name === 'CLAUDE_CODE_HOST_SESSION_ID' ? 'local_abc-123' : e.name === 'OS' ? 'Windows_NT' : undefined }))
  on('store.get', (_, e) => ({ value: store[e.key] }))
  on('store.set', (_, e) => {
    store[e.key] = e.value
    return { value: undefined }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }) as never)
  on('turn.complete', () => ({ text: '' }) as never)
  on('process.run', (_, e) => {
    runs.push({ argv: e.argv, env: (e.init?.env ?? {}) as Record<string, string> })
    if (e.init?.env?.MASTERMIND_SERVER) hub.isUp = true
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('http.fetch', (_, e) => {
    const path = e.url.replace('http://127.0.0.1:47290', '')
    if (!hub.isUp) return { value: { status: 503, ok: false, headers: {}, text: '' } }
    if (path === '/health') return { value: { status: 200, ok: true, headers: {}, text: '{"name":"narsil-mastermind-hub","ok":true}' } }
    const token = e.init?.headers?.['x-mastermind-token']
    if (e.init?.method === 'POST') posts.push({ path, token, body: typeof e.init.body === 'string' ? JSON.parse(e.init.body) : {} })
    return { value: { status: 204, ok: true, headers: {}, text: '' } }
  })
  return { hub, posts, runs, store }
}

const start = ($: Parameters<TestBody>[0]) => $.session.start({ cwd: 'E:/Proyectos/landing', surface: 'desktop', isInteractive: true })
const reports = (posts: Post[]) => posts.filter(p => p.path === '/sessions').map(p => p.body.status)

test('a new session reports itself to the hub as idle, with the stored token', async ($, on) => {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  await start($)
  await clock.settle()

  expect(mod.runs).toEqual([])
  expect(mod.posts[0]).toEqual({
    path: '/sessions',
    token: TOKEN,
    body: { sessionId: 'local_abc-123', cwd: 'E:/Proyectos/landing', title: 'landing', status: 'idle' },
  })
})

test('with the hub down, the session starts it detached with a new token and then reports', async ($, on) => {
  const mod = engine(on, { isUp: false, token: '' })
  const clock = mock.clock(on, { now: 1_000_000 })
  await start($)
  await clock.settle()

  expect(mod.runs.length).toBe(1)
  expect(mod.runs[0]?.argv[0]).toBe('powershell.exe')
  expect(mod.runs[0]?.argv.join(' ')).toContain('Start-Process')
  expect(mod.runs[0]?.env.MASTERMIND_SERVER?.replace(/\\/g, '/').endsWith('/hub/server.mjs')).toBe(true)
  const token = mod.runs[0]?.env.MASTERMIND_TOKEN
  expect(typeof token === 'string' && token.length > 0).toBe(true)
  expect(mod.store.hubToken).toBe(token)
  expect(mod.posts[0]?.token).toBe(token)
})

const complete = (reason: string, agentId?: string) =>
  ({ reason, durationMs: 10, isAborted: reason === 'aborted', answer: '', turnId: 't', ...(agentId ? { agentId } : {}) }) as never

test('the status follows the turns: working, then done, error or idle', async ($, on) => {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  await start($)
  await clock.settle()

  for (const reason of ['answer', 'error', 'refusal', 'aborted']) {
    await $.turn.start({ text: 'go', turnId: 't' } as never)
    await $.turn.complete(complete(reason))
  }
  await clock.settle()

  expect(reports(mod.posts)).toEqual(['idle', 'working', 'done', 'working', 'error', 'working', 'error', 'working', 'idle'])
})

test("a subagent's turn does not change the session's status", async ($, on) => {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  await start($)
  await $.turn.start({ text: 'go', turnId: 't' } as never)
  await $.turn.complete(complete('error', 'agent-1'))
  await clock.settle()

  expect(reports(mod.posts).at(-1)).toBe('working')
})

test('the session beats every 5 seconds', async ($, on) => {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  await start($)
  await clock.settle()
  const before = reports(mod.posts).length
  await clock.advance(5000)
  await clock.advance(5000)

  expect(reports(mod.posts).length).toBe(before + 2)
})

test('a hub that went away is started again at the next beat', async ($, on) => {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  await start($)
  await clock.settle()
  mod.hub.isUp = false
  await clock.advance(5000)

  expect(mod.runs.length).toBe(1)
  expect(reports(mod.posts).length).toBe(2)
})

test('/mastermind says whether the hub is up', async ($, on) => {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  await start($)
  await clock.settle()
  expect((await $.command.run(mastermind(''))).text).toBe('Narsil Mastermind: the hub is up at 127.0.0.1:47290.')

  mod.hub.isUp = false
  expect((await $.command.run(mastermind(''))).text).toBe('Narsil Mastermind: the hub is down; it starts again at the next beat.')
})
