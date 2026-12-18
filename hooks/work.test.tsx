import { expect, mock } from 'claude-code/testing'
import { test } from './test-kit'
import { asHub } from './hub-fake'
import type { TestBody } from 'claude-code/testing'

// What the window's Plan and Warnings show for a session: the task list the
// conversation keeps with update_plan, with who runs each step (the main
// conversation, a session started from it, or a subagent), and the warnings
// Claude keeps with set_warnings. Both go to the hub with the session's report.

type On = Parameters<TestBody>[1]
type $ = Parameters<TestBody>[0]

const PLAN = 'mcp__ccd_turn__update_plan'
const TOOL = (name: string) => `mcp__narsil-mastermind__${name}`

// An app tool held unanswered, as one waiting for your click on its approval card.
const held = new Map<string, Promise<unknown>>()

function engine(on: On) {
  const reports: Array<Record<string, unknown>> = []
  const tools: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: 'E:/Proyectos/landing' }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('env.get', (_, e) => ({ value: e.name === 'CLAUDE_CODE_HOST_SESSION_ID' ? 'local_abc-123' : undefined }))
  on('store.get', () => ({ value: 'stored-token' }))
  on('store.set', () => ({ value: undefined }))
  on('tool.register', (_, e) => {
    tools.push(e.name)
    return { value: { tool: TOOL(e.name) } }
  })
  // The app's own tools answer here; the mod's set_warnings goes on to its tool.run.
  on('tool.call', (_, e) => (held.get(String(e.tool)) ?? (String(e.tool).startsWith('mcp__narsil-mastermind__') ? undefined : { result: {} })) as never)
  asHub(on, () => 'stored-token')('http.fetch', (_, e) => {
    const path = e.url.replace('http://127.0.0.1:47290', '')
    if (path === '/health') return { value: { status: 200, ok: true, headers: {}, text: '{"name":"narsil-mastermind-hub","ok":true}' } }
    if (e.init?.method === 'POST' && path === '/sessions' && typeof e.init.body === 'string') reports.push(JSON.parse(e.init.body))
    if (path.endsWith('/choice')) return { value: { status: 200, ok: true, headers: {}, text: '{}' } }
    if (path.endsWith('/prompts')) return { value: { status: 200, ok: true, headers: {}, text: '[]' } }
    return { value: { status: 204, ok: true, headers: {}, text: '' } }
  })
  on('prompt.compose', () => ({ sections: [{ id: 'engine:base', text: 'You are Claude Code.', scope: 'shared' as const }] }))
  return { reports, tools, last: () => reports[reports.length - 1] ?? {} }
}

async function started($: $, on: On) {
  const mod = engine(on)
  const clock = mock.clock(on, { now: 1_000_000 })
  await $.session.start({ cwd: 'E:/Proyectos/landing', surface: 'desktop', isInteractive: true })
  await clock.settle()
  return { mod, clock }
}

const plan = ($: $, input: Record<string, unknown>) => $.tool.call({ tool: PLAN, ...input } as never)

test('update_plan sets the steps the report carries, each run by the main conversation', async ($, on) => {
  const { mod, clock } = await started($, on)

  await plan($, {
    items: [
      { content: 'Update main', status: 'in_progress' },
      { content: 'Write the tests', status: 'pending' },
    ],
    scope: 'first_task',
  })
  await clock.settle()

  expect(mod.last().steps).toEqual([
    { text: 'Update main', status: 'in_progress', runner: 'main' },
    { text: 'Write the tests', status: 'pending', runner: 'main' },
  ])
})

test('advance, done and start move the steps along', async ($, on) => {
  const { mod, clock } = await started($, on)
  await plan($, {
    items: [
      { content: 'A', status: 'in_progress' },
      { content: 'B', status: 'pending' },
      { content: 'C', status: 'pending' },
      { content: 'D', status: 'pending' },
    ],
  })

  await plan($, { advance: true })
  await clock.settle()
  expect((mod.last().steps as Array<{ status: string }>).map(s => s.status)).toEqual(['completed', 'in_progress', 'pending', 'pending'])

  await plan($, { done: [2, 3], start: 4 })
  await clock.settle()
  expect((mod.last().steps as Array<{ status: string }>).map(s => s.status)).toEqual(['completed', 'completed', 'completed', 'in_progress'])

  await plan($, { advance: true })
  await clock.settle()
  expect((mod.last().steps as Array<{ status: string }>).map(s => s.status)).toEqual(['completed', 'completed', 'completed', 'completed'])
})

test('a step delegated to a session, or running while a session or a subagent starts, says who runs it', async ($, on) => {
  const { mod, clock } = await started($, on)
  await plan($, {
    items: [
      { content: 'Port the scanner', status: 'in_progress' },
      { content: 'Fix the docs', status: 'pending', session: 'docs-fix' },
      { content: 'Review', status: 'pending' },
    ],
  })

  await $.tool.call({ tool: 'Agent', description: 'Port narsil-check audit', prompt: 'secret brief' } as never)
  await clock.settle()
  expect(mod.last().steps).toEqual([
    { text: 'Port the scanner', status: 'in_progress', runner: 'subagent', by: 'Port narsil-check audit' },
    { text: 'Fix the docs', status: 'pending', runner: 'session', by: 'docs-fix' },
    { text: 'Review', status: 'pending', runner: 'main' },
  ])

  await plan($, { done: [1, 2], start: 3 })
  await $.tool.call({ tool: 'mcp__ccd_session__start_session', title: 'Review the PR', prompt: 'brief' } as never)
  await clock.settle()
  const steps = mod.last().steps as Array<Record<string, unknown>>
  expect(steps[0]).toEqual({ text: 'Port the scanner', status: 'completed', runner: 'subagent', by: 'Port narsil-check audit' })
  expect(steps[2]).toEqual({ text: 'Review', status: 'in_progress', runner: 'session', by: 'Review the PR' })
  // The brief a subagent or a session gets never leaves the session.
  expect(JSON.stringify(mod.reports).includes('secret brief')).toBe(false)
})

test("a new list keeps who ran a step it still holds; a subagent's own update_plan changes nothing", async ($, on) => {
  const { mod, clock } = await started($, on)
  await plan($, { items: [{ content: 'Port the scanner', status: 'in_progress' }] })
  await $.tool.call({ tool: 'Agent', description: 'Port it' } as never)
  await $.tool.call({ tool: PLAN, items: [{ content: 'Inside the subagent', status: 'pending' }], agentId: 'agent-7' } as never)
  await plan($, {
    items: [
      { content: 'Port the scanner', status: 'completed' },
      { content: 'Wire it in', status: 'in_progress' },
    ],
  })
  await clock.settle()

  expect(mod.last().steps).toEqual([
    { text: 'Port the scanner', status: 'completed', runner: 'subagent', by: 'Port it' },
    { text: 'Wire it in', status: 'in_progress', runner: 'main' },
  ])
})

test("a malformed update_plan is ignored, and a step's text is cut short", async ($, on) => {
  const { mod, clock } = await started($, on)
  await plan($, { items: [{ content: 'x'.repeat(500), status: 'weird' }, { status: 'pending' }] })
  await plan($, { done: ['a', 99], start: -1 })
  await clock.settle()

  expect(mod.last().steps).toEqual([{ text: 'x'.repeat(200), status: 'pending', runner: 'main' }])
})

const WRAP_UP = 'mcp__ccd_turn__wrap_up'
const wrapUp = ($: $, input: Record<string, unknown>) => $.tool.call({ tool: WRAP_UP, ...input } as never)

test("wrap_up's question and its reply buttons go with the report; the app's own actions do not", async ($, on) => {
  const { mod, clock } = await started($, on)
  await wrapUp($, {
    recap: 'The plan is ready.',
    ask: '¿Apruebas el plan?',
    actions: [{ label: 'Sí, hazlo' }, { label: 'Commit', action: 'commit' }, { label: 'Cambiar algo' }],
    blocked: true,
  })
  await clock.settle()

  expect(mod.last().next).toEqual({ ask: '¿Apruebas el plan?', replies: ['Sí, hazlo', 'Cambiar algo'] })
})

test('a wrap_up with no question leaves nothing pending, and your next message clears the question', async ($, on) => {
  on('turn.start', (_, e) => ({ turnId: e.turnId }) as never)
  const { mod, clock } = await started($, on)
  await wrapUp($, { ask: '¿Hago push?', actions: [{ label: 'Sí' }] })
  await clock.settle()
  expect(mod.last().next).toEqual({ ask: '¿Hago push?', replies: ['Sí'] })

  await $.turn.start({ text: 'Sí', turnId: 't1' } as never)
  await clock.settle()
  expect(mod.last().next).toBe(undefined)

  await wrapUp($, { recap: 'Done.' })
  await clock.settle()
  expect(mod.last().next).toBe(undefined)
})

test("a malformed wrap_up is cut to its shape, and a subagent's own is ignored", async ($, on) => {
  const { mod, clock } = await started($, on)
  await wrapUp($, { ask: 'q'.repeat(500), actions: [{ label: 'x'.repeat(60) }, { label: 3 }, 'yes', { label: '  ' }] })
  await clock.settle()
  expect(mod.last().next).toEqual({ ask: 'q'.repeat(300), replies: ['x'.repeat(40)] })

  await wrapUp($, { ask: 'From a subagent', agentId: 'a1' })
  await clock.settle()
  expect(mod.last().next).toEqual({ ask: 'q'.repeat(300), replies: ['x'.repeat(40)] })
})

test('set_warnings is always listed and replaces the warnings the report carries', async ($, on) => {
  const { mod, clock } = await started($, on)
  expect(mod.tools).toContain('set_warnings')

  const said = (await $.tool.call({ tool: TOOL('set_warnings'), warnings: ['Los tests de voz no corren en CI', '  ', 'Falta probar en vivo'] } as never)) as { result?: string }
  await clock.settle()
  expect(said.result).toBe('2 warnings shown in the Narsil Mastermind window.')
  expect(mod.last().notes).toEqual(['Los tests de voz no corren en CI', 'Falta probar en vivo'])

  await $.tool.call({ tool: TOOL('set_warnings'), warnings: [] } as never)
  await clock.settle()
  expect(mod.last().notes).toBe(undefined)
})

test('set_warnings refuses what is not a list of text', async ($, on) => {
  await started($, on)
  const said = (await $.tool.call({ tool: TOOL('set_warnings'), warnings: 'one' } as never)) as { result?: string; isError?: boolean }
  expect(said.isError).toBe(true)
})

test('every conversation is told to keep its warnings with set_warnings', async ($, on) => {
  await started($, on)
  const sections = (await $.prompt.compose({ model: 'claude-opus-5-5', promptModel: 'claude-opus-5-5', surfaces: [], tools: [], outputStyle: null, traits: [], sections: [] } as never)).sections
  const warnings = sections.find(s => s.id === 'narsil-mastermind:warnings')

  expect(warnings?.scope).toBe('session')
  expect(warnings?.text.startsWith('NARSIL MASTERMIND: WARNINGS')).toBe(true)
  expect(warnings?.text).toContain('set_warnings')
})

test("an app tool still waiting after two seconds says what waits for your approval in the app, until it answers", async ($, on) => {
  let answer: (value: unknown) => void = () => undefined
  held.set('mcp__ccd_session__start_session', new Promise(resolve => (answer = resolve)))
  const { mod, clock } = await started($, on)
  const call = $.tool.call({ tool: 'mcp__ccd_session__start_session', cwd: 'E:\\Proyectos\\narsil-check', title: 'x' } as never)
  await clock.advance(1_000)
  expect(mod.last().approval).toBe(undefined)
  await clock.advance(1_500)
  expect(mod.last().approval).toBe('iniciar una sesión en narsil-check')

  answer({ result: {} })
  held.clear()
  await call
  await clock.settle()
  expect(mod.last().approval).toBe(undefined)
})

test('turning Remote Control or Auto-fix on or off waits for your approval in the app, and says which', async ($, on) => {
  const calls: [string, Record<string, unknown>, string][] = [
    ['mcp__ccd_session_mgmt__set_remote_control', { session_id: 'self', enabled: true }, 'activar el control remoto'],
    ['mcp__ccd_session_mgmt__set_remote_control', { session_id: 'self', enabled: false }, 'desactivar el control remoto'],
    ['mcp__ccd_pr__set_monitor', { url: 'https://github.com/a/b/pull/1', auto_fix: true }, 'activar el Auto-fix'],
    ['mcp__ccd_pr__set_monitor', { url: 'https://github.com/a/b/pull/1', auto_fix: false }, 'desactivar el Auto-fix'],
    ['mcp__ccd_pr__set_monitor', { auto_archive_on_close: true }, 'cambiar el seguimiento del pull request'],
  ]
  const { mod, clock } = await started($, on)
  for (const [tool, input, said] of calls) {
    let answer: (value: unknown) => void = () => undefined
    held.set(tool, new Promise(resolve => (answer = resolve)))
    const call = $.tool.call({ tool, ...input } as never)
    await clock.advance(2_500)
    expect(mod.last().approval).toBe(said)
    answer({ result: {} })
    held.clear()
    await call
    await clock.settle()
  }
})

test('an app tool that answers at once, or another tool, says nothing', async ($, on) => {
  const { mod, clock } = await started($, on)
  await $.tool.call({ tool: 'mcp__ccd_session__start_session', cwd: 'E:\\Proyectos\\narsil-check', title: 'x' } as never)
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'x' } as never)
  await clock.advance(5_000)
  expect(mod.last().approval).toBe(undefined)
})
