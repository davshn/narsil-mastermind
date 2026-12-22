import { expect, mock } from 'claude-code/testing'
import { test } from './test-kit'
import { asHub } from './hub-fake'
import type { TestBody } from 'claude-code/testing'

// Ideas Claude proposes with propose_idea wait in the window's Ideas for the
// owner: an approved one goes to Anduril's Pendientes under the project, a
// discarded one is dropped. Ideas also lists the project's tasks in Anduril.

type On = Parameters<TestBody>[1]
type $ = Parameters<TestBody>[0]

const TOOL = (name: string) => `mcp__narsil-mastermind__${name}`
const LIST = 'mcp__anduril__list_tasks'
const SAVE = 'mcp__anduril__save_task'

// A string from tasks or save is Anduril refusing the call, as a closed Anduril does.
type Options = { cwd?: string; tasks?: () => unknown; save?: () => string | { result: unknown; isError?: true } | undefined }

function engine(on: On, options: Options = {}) {
  const reports: Array<Record<string, unknown>> = []
  const tools: string[] = []
  const saved: Array<Record<string, unknown>> = []
  let lists = 0
  // What the window decided, taken by the mod at its next beat.
  let decisions: unknown[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: options.cwd ?? 'E:/Proyectos/landing' }))
  on('session.repo', () => ({ value: null }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('env.get', (_, e) => ({ value: e.name === 'CLAUDE_CODE_HOST_SESSION_ID' ? 'local_abc-123' : undefined }))
  on('store.get', () => ({ value: 'stored-token' }))
  on('store.set', () => ({ value: undefined }))
  on('tool.register', (_, e) => {
    tools.push(e.name)
    return { value: { tool: TOOL(e.name) } }
  })
  on('tool.call', { tool: LIST } as never, () => {
    lists++
    const tasks = options.tasks ? options.tasks() : []
    return (typeof tasks === 'string' ? { deny: tasks } : { result: JSON.stringify(tasks) }) as never
  })
  on('tool.call', { tool: SAVE } as never, (_, e) => {
    const refused = options.save?.()
    if (refused) return (typeof refused === 'string' ? { deny: refused } : refused) as never
    const { name, description, project } = e as Record<string, unknown>
    saved.push({ name, description, project })
    return { result: 'Task saved.' } as never
  })
  asHub(on, () => 'stored-token')('http.fetch', (_, e) => {
    const path = e.url.replace('http://127.0.0.1:47290', '')
    if (path === '/health') return { value: { status: 200, ok: true, headers: {}, text: '{"name":"narsil-mastermind-hub","ok":true}' } }
    if (e.init?.method === 'POST' && path === '/sessions' && typeof e.init.body === 'string') reports.push(JSON.parse(e.init.body))
    if (path.endsWith('/choice')) return { value: { status: 200, ok: true, headers: {}, text: '{}' } }
    if (path.endsWith('/prompts')) return { value: { status: 200, ok: true, headers: {}, text: '[]' } }
    if (path === '/sessions/local_abc-123/decisions') {
      const taken = decisions
      decisions = []
      return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify(taken) } }
    }
    return { value: { status: 204, ok: true, headers: {}, text: '' } }
  })
  on('prompt.compose', () => ({ sections: [{ id: 'engine:base', text: 'You are Claude Code.', scope: 'shared' as const }] }))
  return {
    reports,
    tools,
    saved,
    lists: () => lists,
    decide: (...said: unknown[]) => {
      decisions = said
    },
    last: () => reports[reports.length - 1] ?? {},
  }
}

async function started($: $, on: On, options: Options = {}) {
  const mod = engine(on, options)
  const clock = mock.clock(on, { now: 1_000_000 })
  await $.session.start({ cwd: options.cwd ?? 'E:/Proyectos/landing', surface: 'desktop', isInteractive: true })
  await clock.settle()
  return { mod, clock }
}

const propose = async ($: $, input: Record<string, unknown>) =>
  (await $.tool.call({ tool: TOOL('propose_idea'), ...input } as never)) as { result?: string; isError?: boolean; text?: string }

const proposals = (report: Record<string, unknown>) => (report.proposals ?? []) as Array<Record<string, unknown>>

test('propose_idea is listed, and a proposal goes with the report for the owner to approve', async ($, on) => {
  const { mod, clock } = await started($, on)
  expect(mod.tools).toContain('propose_idea')

  const said = await propose($, { name: 'Cache the audit', description: 'npm audit runs on every switch in app/main.cjs.' })
  await clock.settle()

  expect(said.result).toContain('Narsil Mastermind window')
  const [proposal] = proposals(mod.last())
  expect(proposal?.name).toBe('Cache the audit')
  expect(proposal?.description).toBe('npm audit runs on every switch in app/main.cjs.')
  expect(typeof proposal?.id).toBe('string')
  // Nothing reaches Anduril before the owner approves.
  expect(mod.saved).toEqual([])
})

test("an idea about another repository goes to that repository's project", async ($, on) => {
  const { mod, clock } = await started($, on)
  await propose($, { name: 'Fix the login', description: '', project: 'anduril-bot' })
  await clock.settle()
  expect(proposals(mod.last())[0]?.project).toBe('anduril-bot')

  mod.decide({ id: proposals(mod.last())[0]?.id, approve: true })
  await clock.advance(5000)
  await clock.settle()

  expect(mod.saved).toEqual([{ name: 'Fix the login', description: '', project: 'anduril-bot' }])
  expect((await propose($, { name: 'x', description: '', project: '../etc' })).isError).toBe(true)
})

test('propose_idea refuses an idea without a name', async ($, on) => {
  const { mod, clock } = await started($, on)
  const said = await propose($, { name: '  ', description: 'x' })
  await clock.settle()
  expect(said.isError).toBe(true)
  expect(proposals(mod.last())).toEqual([])
})

test("an approved idea goes to Anduril under the folder's project and leaves the list", async ($, on) => {
  const { mod, clock } = await started($, on)
  await propose($, { name: 'Cache the audit', description: 'Context.' })
  await clock.settle()
  const id = proposals(mod.last())[0]?.id

  mod.decide({ id, approve: true })
  await clock.advance(5000)
  await clock.settle()

  expect(mod.saved).toEqual([{ name: 'Cache the audit', description: 'Context.', project: 'landing' }])
  expect(proposals(mod.last())).toEqual([])
})

test('a discarded idea is dropped and never reaches Anduril', async ($, on) => {
  const { mod, clock } = await started($, on)
  await propose($, { name: 'Rewrite in Rust', description: '' })
  await clock.settle()
  const id = proposals(mod.last())[0]?.id

  mod.decide({ id, approve: false })
  await clock.advance(5000)
  await clock.settle()

  expect(mod.saved).toEqual([])
  expect(proposals(mod.last())).toEqual([])
})

test('an approval Anduril refuses keeps the idea, with the reason and a new id to approve again', async ($, on) => {
  const { mod, clock } = await started($, on, {
    save: () => 'Anduril is closed',
  })
  await propose($, { name: 'Cache the audit', description: '' })
  await clock.settle()
  const id = proposals(mod.last())[0]?.id

  mod.decide({ id, approve: true })
  await clock.advance(5000)
  await clock.settle()

  const [kept] = proposals(mod.last())
  expect(kept?.name).toBe('Cache the audit')
  expect(String(kept?.error)).toContain('Anduril is closed')
  expect(kept?.id === id).toBe(false)
})

for (const [shape, answer] of [
  ['an answer marked as an error', { result: 'Input validation error', isError: true }],
  ["the server's own error", { result: { isError: true, content: [{ type: 'text', text: 'Input validation error' }] } }],
] as const)
  test(`an approval Anduril fails keeps the idea too: ${shape}`, async ($, on) => {
    const { mod, clock } = await started($, on, { save: () => answer as { result: unknown; isError?: true } })
    await propose($, { name: 'Cache the audit', description: '' })
    await clock.settle()

    mod.decide({ id: proposals(mod.last())[0]?.id, approve: true })
    await clock.advance(5000)
    await clock.settle()

    const [kept] = proposals(mod.last())
    expect(kept?.name).toBe('Cache the audit')
    expect(kept?.error).toBe('Input validation error')
  })

test("a worktree's ideas go to its repository's project", async ($, on) => {
  const { mod, clock } = await started($, on, { cwd: 'E:/Proyectos/landing-worktrees/fix-header' })
  await propose($, { name: 'Cache the audit', description: '' })
  await clock.settle()

  mod.decide({ id: proposals(mod.last())[0]?.id, approve: true })
  await clock.advance(5000)
  await clock.settle()

  expect(mod.saved[0]?.project).toBe('landing')
})

test("the project's open tasks in Anduril go with the report, read at most every two minutes", async ($, on) => {
  const tasks = [
    { id: '1', name: 'Fix the header', description: 'On mobile.', project: 'landing', status: 'todo' },
    { id: '2', name: 'Old one', description: '', project: 'landing', status: 'done' },
    { id: '3', name: 'Other project', description: '', project: 'anduril-bot', status: 'todo' },
    { id: '4', name: 'Same name, other case', description: '', project: 'Landing', status: 'todo' },
  ]
  const { mod, clock } = await started($, on, { tasks: () => tasks })
  // Read at the first beat, reported at the next.
  await clock.advance(10_000)
  await clock.settle()

  expect(mod.last().anduril).toEqual({
    tasks: [
      { name: 'Fix the header', description: 'On mobile.', status: 'todo' },
      { name: 'Same name, other case', description: '', status: 'todo' },
    ],
  })
  const reads = mod.lists()
  await clock.advance(60_000)
  expect(mod.lists()).toBe(reads)
  await clock.advance(65_000)
  expect(mod.lists()).toBe(reads + 1)
})

test('when Anduril cannot be read the report says so', async ($, on) => {
  const { mod, clock } = await started($, on, {
    tasks: () => 'no tool is named mcp__anduril__list_tasks',
  })
  await clock.advance(10_000)
  await clock.settle()
  expect(mod.last().anduril).toEqual({ isDown: true })
})
