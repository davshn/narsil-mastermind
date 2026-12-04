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
  // isWindowOpen: GET /window. askState: what GET /asks/<id> answers.
  // prompts: the session's dictated prompts queued in the hub.
  const hub = { isUp: options.isUp ?? true, isWindowOpen: false, askState: { status: 'pending' } as unknown, prompts: [] as unknown[] }
  const posts: Post[] = []
  const calls: string[] = []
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
    const method = e.init?.method ?? 'GET'
    calls.push(`${method} ${path}`)
    if (method === 'POST') posts.push({ path, token, body: typeof e.init?.body === 'string' ? JSON.parse(e.init.body) : {} })
    const json = (status: number, value: unknown) => ({ value: { status, ok: true, headers: {}, text: JSON.stringify(value) } })
    if (method === 'GET' && path === '/window') return json(200, { open: hub.isWindowOpen })
    if (method === 'POST' && path === '/asks') return json(201, { id: 'ask-1' })
    if (method === 'GET' && path.startsWith('/asks/ask-1')) return json(200, hub.askState)
    if (method === 'GET' && path === '/sessions/local_abc-123/prompts') return json(200, hub.prompts.splice(0))
    return { value: { status: 204, ok: true, headers: {}, text: '' } }
  })
  return { hub, posts, runs, store, calls }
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

const events = (posts: Post[]) => posts.filter(p => p.path === '/sessions/local_abc-123/events').map(p => p.body)

test('every tool call becomes a work-map event with its name and a short label, never its contents', async ($, on) => {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  on('tool.call', () => ({ result: {} }) as never)
  await start($)
  await clock.settle()

  await $.tool.call({ tool: 'Read', file_path: 'E:/Proyectos/landing/src/secret.env' } as never)
  await $.tool.call({ tool: 'Write', file_path: 'C:\\notes\\plan.md', content: 'hello world' } as never)
  await $.tool.call({ tool: 'Bash', command: 'echo TOKEN=abc', description: 'Print the token' } as never)
  await $.tool.call({ tool: 'Grep', pattern: 'password', path: 'E:/Proyectos/landing' } as never)
  await $.tool.call({ tool: 'WebFetch', url: 'https://example.com/a?q=private', prompt: 'read it' } as never)
  await $.tool.call({ tool: 'mcp__anduril__get_inbox', folder: 'Inbox' } as never)
  await clock.settle()

  expect(events(mod.posts)).toEqual([
    { kind: 'tool', tool: 'Read', label: 'secret.env' },
    { kind: 'tool', tool: 'Write', label: 'plan.md' },
    { kind: 'tool', tool: 'Bash', label: 'Print the token' },
    { kind: 'tool', tool: 'Grep', label: 'landing' },
    { kind: 'tool', tool: 'WebFetch', label: 'example.com' },
    { kind: 'tool', tool: 'mcp__anduril__get_inbox', label: '' },
  ])
  const sent = JSON.stringify(events(mod.posts))
  for (const secret of ['hello world', 'TOKEN=abc', 'password', 'private', 'Inbox']) expect(sent.includes(secret)).toBe(false)
})

test('a long label is cut to 80 characters', async ($, on) => {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  on('tool.call', () => ({ result: {} }) as never)
  await start($)
  await $.tool.call({ tool: 'Bash', command: 'ls', description: 'x'.repeat(200) } as never)
  await clock.settle()

  expect(events(mod.posts)[0]?.label).toBe('x'.repeat(80))
})

test('a tool call runs unchanged while the hub is down', async ($, on) => {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  on('tool.call', () => ({ result: { ok: 42 } }) as never)
  await start($)
  await clock.settle()
  mod.hub.isUp = false

  const reply = await $.tool.call({ tool: 'Bash', command: 'ls', description: 'List' } as never)
  expect(reply.result).toEqual({ ok: 42 })
})

// The native prompt is the bottom of the chain: no decision, so the engine asks.
const NATIVE = { additionalContext: ['native prompt'] }
const permission = ($: Parameters<TestBody>[0]) =>
  $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: { command: 'npm publish', description: 'Publish' } })

async function waitingForPermission(on: On, $: Parameters<TestBody>[0], askState: unknown, isWindowOpen = true) {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  on('classic.PermissionRequest', () => NATIVE as never)
  await start($)
  await clock.settle()
  mod.hub.isWindowOpen = isWindowOpen
  mod.hub.askState = askState
  const result = await permission($)
  await clock.settle()
  return { mod, result }
}

test('with the window open, a spoken yes allows the permission', async ($, on) => {
  const { mod, result } = await waitingForPermission(on, $, { status: 'answered', reply: { decision: 'allow' } })

  expect(result).toEqual({ decision: { behavior: 'allow' } })
  expect(mod.posts.find(p => p.path === '/asks')?.body).toEqual({
    sessionId: 'local_abc-123',
    kind: 'permission',
    tool: 'Bash',
    summary: 'npm publish',
  })
  expect(mod.calls).toContain('GET /asks/ask-1?wait=30000')
  // The session waits while the ask is open, and leaves waiting once it is answered.
  expect(reports(mod.posts).slice(-2)).toEqual(['waiting', 'idle'])
})

test('with the window open, a spoken no denies the permission with its reason', async ($, on) => {
  const { result } = await waitingForPermission(on, $, { status: 'answered', reply: { decision: 'deny', reason: 'Not today' } })

  expect(result).toEqual({ decision: { behavior: 'deny', message: 'Not today' } })
})

test('a no without a reason still denies, with a message of its own', async ($, on) => {
  const { result } = await waitingForPermission(on, $, { status: 'answered', reply: { decision: 'deny' } })

  expect(result).toEqual({ decision: { behavior: 'deny', message: 'Denied by voice in Narsil Mastermind.' } })
})

test('no reply within 30 s withdraws the ask and shows the native prompt', async ($, on) => {
  const { mod, result } = await waitingForPermission(on, $, { status: 'pending' })

  expect(result).toEqual(NATIVE)
  expect(mod.calls).toContain('DELETE /asks/ask-1')
  expect(reports(mod.posts).at(-1)).toBe('idle')
})

test('a reply that is neither allow nor deny shows the native prompt', async ($, on) => {
  const { mod, result } = await waitingForPermission(on, $, { status: 'answered', reply: { decision: 'maybe' } })

  expect(result).toEqual(NATIVE)
  expect(mod.calls).toContain('DELETE /asks/ask-1')
})

test('with the window closed, the native prompt shows at once and no ask opens', async ($, on) => {
  const { mod, result } = await waitingForPermission(on, $, { status: 'answered', reply: { decision: 'allow' } }, false)

  expect(result).toEqual(NATIVE)
  expect(mod.calls.some(c => c.startsWith('POST /asks'))).toBe(false)
})

async function permissionFor(on: On, $: Parameters<TestBody>[0], tool_name: string, tool_input: unknown) {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  on('classic.PermissionRequest', () => NATIVE as never)
  await start($)
  await clock.settle()
  mod.hub.isWindowOpen = true
  mod.hub.askState = { status: 'answered', reply: { decision: 'allow' } }
  const result = await $.classic.PermissionRequest({ tool_name, tool_input })
  await clock.settle()
  return { mod, result, ask: mod.posts.find(p => p.path === '/asks')?.body }
}

test('a permission too long to show whole goes to the native prompt, never to the voice', async ($, on) => {
  const { result, ask } = await permissionFor(on, $, 'Bash', { command: 'x'.repeat(2500) })

  expect(result).toEqual(NATIVE)
  expect(ask).toBe(undefined)
})

test('a command that lifts the sandbox shows that it does', async ($, on) => {
  const bash = await permissionFor(on, $, 'Bash', { command: 'rm -rf build', dangerouslyDisableSandbox: true })
  expect(String(bash.ask?.summary)).toContain('rm -rf build')
  expect(String(bash.ask?.summary)).toContain('dangerouslyDisableSandbox')
})

test('a write shows its file and its contents', async ($, on) => {
  const write = await permissionFor(on, $, 'Write', { file_path: 'C:/x/run.ps1', content: 'Remove-Item C:/data' })
  expect(String(write.ask?.summary)).toContain('C:/x/run.ps1')
  expect(String(write.ask?.summary)).toContain('Remove-Item C:/data')
})

test("AskUserQuestion's own permission goes to the native prompt at once: its answers are asked elsewhere", async ($, on) => {
  const { result, ask } = await permissionFor(on, $, 'AskUserQuestion', { questions: QUESTIONS })

  expect(result).toEqual(NATIVE)
  expect(ask).toBe(undefined)
})

test('with the hub down, the native prompt shows at once', async ($, on) => {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  on('classic.PermissionRequest', () => NATIVE as never)
  await start($)
  await clock.settle()
  mod.hub.isUp = false

  expect(await permission($)).toEqual(NATIVE)
  expect(mod.calls.some(c => c.startsWith('POST /asks'))).toBe(false)
})

const QUESTIONS = [
  { question: 'Which database?', header: 'Database', multiSelect: false, options: [{ label: 'Postgres', description: '' }, { label: 'SQLite', description: '' }] },
  { question: 'Which extras?', header: 'Extras', multiSelect: true, options: [{ label: 'Auth', description: '' }, { label: 'Billing', description: '' }] },
]
// The engine's own dialog is the bottom of the chain.
const DIALOG = { result: 'native dialog' }

async function asking(on: On, $: Parameters<TestBody>[0], askState: unknown, isWindowOpen = true) {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  on('tool.call', () => DIALOG as never)
  await start($)
  await clock.settle()
  mod.hub.isWindowOpen = isWindowOpen
  mod.hub.askState = askState
  const reply = await $.tool.call({ tool: 'AskUserQuestion', questions: QUESTIONS } as never)
  await clock.settle()
  return { mod, reply }
}

test('with the window open, spoken answers answer AskUserQuestion', async ($, on) => {
  const answers = { 'Which database?': 'Postgres', 'Which extras?': 'Auth, Billing' }
  const { mod, reply } = await asking(on, $, { status: 'answered', reply: { answers } })

  expect(reply.result).toEqual({ questions: QUESTIONS, answers })
  expect(mod.posts.find(p => p.path === '/asks')?.body).toEqual({ sessionId: 'local_abc-123', kind: 'question', questions: QUESTIONS })
  expect(mod.calls).toContain('GET /asks/ask-1?wait=30000')
  expect(mod.calls).toContain('DELETE /asks/ask-1')
  expect(events(mod.posts).at(-1)).toEqual({ kind: 'tool', tool: 'AskUserQuestion', label: '' })
})

test('answers that leave a question out, or are not text, open the native dialog', async ($, on) => {
  const { reply } = await asking(on, $, { status: 'answered', reply: { answers: { 'Which database?': 'Postgres' } } })
  expect(reply).toEqual(DIALOG)
})

test('an answer to a question nobody asked opens the native dialog', async ($, on) => {
  const answers = { 'Which database?': 'Postgres', 'Which extras?': 'Auth', 'Which cloud?': 'Any' }
  const { reply } = await asking(on, $, { status: 'answered', reply: { answers } })
  expect(reply).toEqual(DIALOG)
})

test('no spoken answer within 30 s withdraws the ask and opens the native dialog', async ($, on) => {
  const { mod, reply } = await asking(on, $, { status: 'pending' })

  expect(reply).toEqual(DIALOG)
  expect(mod.calls).toContain('DELETE /asks/ask-1')
})

test('with the window closed, the native dialog opens at once and no ask opens', async ($, on) => {
  const { mod, reply } = await asking(on, $, { status: 'answered', reply: { answers: {} } }, false)

  expect(reply).toEqual(DIALOG)
  expect(mod.calls.some(c => c.startsWith('POST /asks'))).toBe(false)
})

function submissions(on: On) {
  const sent: { text: string; asUser: unknown }[] = []
  on('prompt.submit', (_, e) => {
    sent.push({ text: e.text, asUser: (e.origin as { asUser?: unknown }).asUser })
    return { text: e.text }
  })
  return sent
}

test('dictated prompts are submitted in order, as your own words, at the next beat', async ($, on) => {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  const sent = submissions(on)
  await start($)
  await clock.settle()
  mod.hub.prompts.push({ text: 'Run the tests' }, { text: 'Then open the PR' })
  await clock.advance(5000)

  expect(sent).toEqual([
    { text: 'Run the tests', asUser: true },
    { text: 'Then open the PR', asUser: true },
  ])
  expect(mod.hub.prompts).toEqual([])
})

test('while a turn runs, dictated prompts wait in the hub', async ($, on) => {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  const sent = submissions(on)
  await start($)
  await clock.settle()
  await $.turn.start({ text: 'go', turnId: 't' } as never)
  mod.hub.prompts.push({ text: 'Run the tests' })
  await clock.advance(5000)

  expect(sent).toEqual([])
  expect(mod.hub.prompts.length).toBe(1)

  await $.turn.complete(complete('answer'))
  await clock.advance(5000)
  expect(sent).toEqual([{ text: 'Run the tests', asUser: true }])
})

test('a queued entry without text is skipped', async ($, on) => {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  const sent = submissions(on)
  await start($)
  await clock.settle()
  mod.hub.prompts.push({ text: '' }, { nope: 1 }, 'bare', { text: 'Keep going' })
  await clock.advance(5000)

  expect(sent).toEqual([{ text: 'Keep going', asUser: true }])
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
