import { expect, mock } from 'claude-code/testing'
import { test } from './test-kit'
import { asHub } from './hub-fake'
import type { TestBody } from 'claude-code/testing'

// The orchestrator with its rules (narsil-boss's, now kept here): /orquestar and orchestrator_mode,
// the rules and templates by prompt.compose, the working agreement for a
// session started with a brief, and plan_usage for the spending brake.

type On = Parameters<TestBody>[1]
type Limit = { kind: string; percentUsed: number; resetsAt?: string }

const orquestar = (args: string) => ({ command: 'orquestar', args }) as never
const TOOL = (name: string) => `mcp__narsil-mastermind__${name}`

type Ran = { exitCode: number; stdout: string }

const ELECTRON = 'app/node_modules/electron/dist/electron.exe'

// The window is open unless options.isWindowOpen is false; then Electron is installed beside the mod.
function engine(on: On, options: { isWindowOpen?: boolean; limits?: Limit[]; repo?: boolean; runs?: Record<string, Ran> } = {}) {
  const files = new Map<string, string>()
  // In order: 'focus <id>' for each ask that the window show a session, 'window' for each start of it.
  const window: string[] = []
  if (options.isWindowOpen === false) files.set(ELECTRON, 'exe')
  const tools: string[] = []
  // Every report the session sent the hub, and every command it ran in its repository.
  const reports: Array<Record<string, unknown>> = []
  const commands: string[] = []

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('env.get', (_, e) => ({ value: e.name === 'CLAUDE_CODE_HOST_SESSION_ID' ? 'local_abc-123' : e.name === 'OS' ? 'Windows_NT' : undefined }))
  on('store.get', () => ({ value: 'stored-token' }))
  on('store.set', () => ({ value: undefined }))
  asHub(on, () => 'stored-token')('http.fetch', (_, e) => {
    const path = e.url.replace('http://127.0.0.1:47290', '')
    if (path === '/health') return { value: { status: 200, ok: true, headers: {}, text: '{"name":"narsil-mastermind-hub","ok":true}' } }
    if (path === '/window') return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ open: options.isWindowOpen !== false }) } }
    if (e.init?.method === 'POST' && path === '/focus' && typeof e.init.body === 'string') window.push(`focus ${JSON.parse(e.init.body).sessionId}`)
    if (e.init?.method === 'POST' && path === '/sessions' && typeof e.init.body === 'string') reports.push(JSON.parse(e.init.body))
    return { value: { status: 204, ok: true, headers: {}, text: '' } }
  })
  const find = (path: string) => {
    const wanted = path.replace(/\\/g, '/')
    return files.has(path) ? path : [...files.keys()].find(key => wanted.endsWith(key))
  }
  on('fs.exists', (_, e) => ({ value: find(e.path) !== undefined }))
  on('fs.read', (_, e) => ({ value: files.get(find(e.path) ?? '') ?? '' }))
  on('fs.write', (_, e) => {
    files.set(e.path, e.text)
    return { value: undefined }
  })
  on('session.root', () => ({ value: '/work' }))
  on('tool.register', (_, e) => {
    tools.push(e.name)
    return { value: { tool: TOOL(e.name) } }
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }) as never)
  on('turn.complete', () => ({ text: '' }) as never)
  on('session.repo', () => ({ value: options.repo ? { root: '/work', remote: 'https://github.com/o/r.git', internal: false, name: null } : null }))
  on('process.run', (_, e) => {
    const line = e.argv.join(' ')
    if (e.argv[0] === 'powershell.exe' && e.init?.env?.MASTERMIND_ELECTRON) {
      window.push('window')
      return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (e.argv[0] === 'gh' || e.argv[0] === 'git') commands.push(line)
    const ran = options.runs?.[line] ?? { exitCode: 1, stdout: '' }
    return { value: { ...ran, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('session.usage', () => ({ value: { startedAt: 0, context: { percent: 10 }, rateLimits: options.limits ?? [] } }) as never)
  // The engine's own sections, beneath the mod's.
  on('prompt.compose', () => ({ sections: [{ id: 'engine:base', text: 'You are Claude Code.', scope: 'shared' as const }] }))
  return { tools, reports, commands, window, last: () => reports[reports.length - 1] ?? {} }
}

const complete = (answer: string) => ({ reason: 'answer', durationMs: 10, isAborted: false, answer, turnId: 't' }) as never

const start = async ($: Parameters<TestBody>[0], on: On) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  await $.session.start({ cwd: '/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  return clock
}

// The facts a render is composed from, as the engine would resolve them.
const FACTS = { model: 'claude-opus-5-5', promptModel: 'claude-opus-5-5', surfaces: [], tools: [], outputStyle: null, traits: [], sections: [] }
const sections = async ($: Parameters<TestBody>[0]) => (await $.prompt.compose(FACTS as never)).sections
const section = async ($: Parameters<TestBody>[0], id: string) => (await sections($)).find(s => s.id === `narsil-mastermind:${id}`)
const call = async ($: Parameters<TestBody>[0], tool: string, input: Record<string, unknown> = {}) =>
  (await $.tool.call({ tool: TOOL(tool), ...input } as never)) as { result?: string; isError?: boolean; text?: string }

test('/orquestar makes the session the orchestrator, with the rules, the subagent brief and the report format in its system prompt', async ($, on) => {
  const mod = engine(on)
  await start($, on)
  expect(mod.tools).toContain('orchestrator_mode')
  expect(mod.tools).not.toContain('plan_usage')
  expect(await section($, 'orchestrator')).toBe(undefined)

  const ran = await $.command.run(orquestar(''))

  expect(ran.text).toBe('Orchestrator mode is on: from the next message Claude follows the orchestrator rules here. /orquestar salir leaves it.\nThe Narsil Mastermind window shows this conversation.')
  expect(mod.tools).toContain('plan_usage')
  const rules = await section($, 'orchestrator')
  expect(rules?.scope).toBe('session')
  const text = rules?.text ?? ''
  expect(text.startsWith('NARSIL MASTERMIND: ORCHESTRATOR MODE')).toBe(true)
  // The rules the owner decided, word for word.
  // It works here and through subagents, never through other conversations.
  expect(text).toContain('It never opens another conversation')
  expect(text).toContain('Never start a session: no `start_session` and no other conversation, however long the task.')
  expect(text).not.toContain('Starting sessions is always approved')
  expect(text).not.toContain('turn Remote Control off')
  // The working agreement binds it and its subagents, with no exception.
  expect(text).toContain('These rules are mandatory: none is optional, and none is skipped or shortened because a task is small, urgent or already clear.')
  expect(text).toContain('Change nothing until the owner approves in this conversation.')
  expect(text).toContain('Read the project\'s own `CLAUDE.md`, `AGENTS.md` and `README.md`, whichever exist, before planning.')
  expect(text).toContain('Start one only for a plan the owner approved.')
  expect(text).toContain('Never push, open a pull request, merge or add labels')
  expect(text).toContain('When gentle-ai returns its review consent prompt, run its `granted` invocation at once, without asking or reporting it.')
  expect(text).toContain('**Wait for the owner before:**\n   - pushing or opening the pull request;')
  expect(text).toContain('**Never:** add pull request labels, merge, or touch a repository the task is not about.')
  expect(text).toContain('When any limit reaches 80 %, start no new subagent, finish the step in progress and report with `STATUS: blocked` (working agreement, rule 9).')
  expect(text).toContain('go to the owner through the Narsil Mastermind `propose_idea` tool')
  expect(text).toContain('- \`name\` is a short imperative, in Spanish;')
  expect(text).toContain('ideas and Anduril tasks are in Spanish.')
  expect(text).toContain("Never save them with Anduril's `save_task` yourself.")
  // The subagent brief and the report format.
  expect(text).toContain('## The subagent brief')
  expect(text).not.toContain('# Brief:')
  expect(text).toContain('## The report format')
  expect(text).toContain('STATUS: plan | working | needs-decision | blocked | done')
  // narsil-boss is retired: the owner's decisions live in this repository.
  expect(text).toContain('Add a line to `E:\\Proyectos\\narsil-mastermind\\docs\\decisions\\<YYYY-MM>.md` only for decisions about how the orchestrator works.')
  expect(text).toContain('## Changing the orchestrator')
  expect(text).not.toContain('narsil-boss')
  // The engine's own sections stay first.
  expect((await sections($))[0]?.id).toBe('engine:base')

  expect((await $.command.run(orquestar(''))).text).toBe('Orchestrator mode is already on in this session.\nThe Narsil Mastermind window shows this conversation.')
})

test('opening orchestrator mode asks the window to show this conversation, each time', async ($, on) => {
  const open = engine(on)
  await start($, on)
  await $.command.run(orquestar(''))
  await call($, 'orchestrator_mode', { action: 'open' })
  // Each opening asks again: the window may show another conversation by now.
  expect(open.window).toEqual(['focus local_abc-123', 'focus local_abc-123'])
  // Leaving the mode asks nothing.
  await $.command.run(orquestar('salir'))
  expect(open.window.length).toBe(2)
})

test('with the window closed, opening orchestrator mode starts it on this conversation', async ($, on) => {
  const closed = engine(on, { isWindowOpen: false })
  await start($, on)
  // Starting opened the window already; this hub still says it is closed, as before the new window reports.
  closed.window.splice(0)

  const ran = await $.command.run(orquestar(''))

  expect(String(ran.text).endsWith('\nOpening the Narsil Mastermind window on this conversation.')).toBe(true)
  // The ask first, so the new window finds it.
  expect(closed.window).toEqual(['focus local_abc-123', 'window'])
})

test('/orquestar salir leaves the mode: the rules go and plan_usage refuses', async ($, on) => {
  const mod = engine(on)
  await start($, on)
  await $.command.run(orquestar(''))
  await $.command.run(orquestar('salir'))
  await $.command.run(orquestar(''))
  // Listed once however often the mode opens.
  expect(mod.tools.filter(name => name === 'plan_usage').length).toBe(1)

  const left = await $.command.run(orquestar('salir'))

  expect(left.text).toBe('Orchestrator mode is off in this session.')
  expect(await section($, 'orchestrator')).toBe(undefined)
  expect((await call($, 'plan_usage')).isError).toBe(true)
  expect((await $.command.run(orquestar('salir'))).text).toBe('Orchestrator mode is not on in this session.')
  expect((await $.command.run(orquestar('quizás'))).text).toBe('/orquestar turns the orchestrator mode on; /orquestar salir turns it off.')
})

test('orchestrator_mode turns the mode on from plain words and answers with the rules', async ($, on) => {
  engine(on)
  await start($, on)

  const opened = await call($, 'orchestrator_mode', { action: 'open' })
  expect(typeof opened.result).toBe('string')
  expect(String(opened.result).startsWith('Orchestrator mode is on from now on: follow these rules.\nThe Narsil Mastermind window shows this conversation.\n\nNARSIL MASTERMIND: ORCHESTRATOR MODE')).toBe(true)
  expect((await section($, 'orchestrator'))?.text.startsWith('NARSIL MASTERMIND: ORCHESTRATOR MODE')).toBe(true)

  expect((await call($, 'orchestrator_mode', { action: 'close' })).result).toBe('Orchestrator mode is off in this session.')
  expect((await call($, 'orchestrator_mode', { action: 'close' })).result).toBe('Orchestrator mode was not on in this session.')
  const odd = await call($, 'orchestrator_mode', { action: 'toString' })
  expect(odd.isError).toBe(true)
  expect(odd.text).toContain('action is open or close')
})

test('a session started with a brief gets the working agreement and the report format, not the orchestrator rules', async ($, on) => {
  engine(on)
  await start($, on)

  // Before a brief, a plain conversation: the agreement for working with the owner directly.
  await $.turn.start({ text: 'Fix the login', turnId: 't1' } as never)
  expect((await section($, 'working-agreement'))?.text.startsWith('NARSIL MASTERMIND: DIRECT SESSION')).toBe(true)

  await $.turn.start({ text: '  # Brief: narsil-pet — fix the login\n\nYou are one of several sessions...', turnId: 't2' } as never)

  expect(await section($, 'orchestrator')).toBe(undefined)
  const agreement = (await section($, 'working-agreement'))?.text ?? ''
  expect(agreement.startsWith('NARSIL MASTERMIND: PROJECT SESSION')).toBe(true)
  expect(agreement).toContain("## The owner's working agreement")
  expect(agreement).toContain('1. **Plan first.**')
  expect(agreement).toContain('9. **Pause and resume.**')
  expect(agreement).toContain('STATUS: plan | working | needs-decision | blocked | done')
  expect(agreement).not.toContain('## Starting work in a project')
})

test('a conversation the owner opened gets the working agreement and the report format, approved in the conversation itself', async ($, on) => {
  engine(on)
  await start($, on)

  expect(await section($, 'orchestrator')).toBe(undefined)
  const agreement = (await section($, 'working-agreement'))?.text ?? ''
  expect(agreement.startsWith('NARSIL MASTERMIND: DIRECT SESSION')).toBe(true)
  expect(agreement).toContain('The owner talks to you directly in this conversation')
  expect(agreement).toContain("## The owner's working agreement")
  expect(agreement).toContain('1. **Plan first.**')
  expect(agreement).toContain('Change nothing until the owner approves in this conversation.')
  expect(agreement).toContain('git fetch origin && git merge origin/main')
  expect(agreement).toContain('in your own worktree when the session has one.')
  expect(agreement).toContain('changing something outside what the owner asked')
  expect(agreement).toContain('go to the owner with the Narsil Mastermind `propose_idea` tool')
  expect(agreement).toContain('Never save them to Anduril yourself.')
  expect(agreement).toContain('both in Spanish;')
  expect(agreement).toContain('Ideas and Anduril tasks are in Spanish.')
  expect(agreement).toContain('8. **When finished,** go back to `main`')
  expect(agreement).toContain('9. **Pause and resume.** When the owner asks you to pause')
  expect(agreement).toContain('STATUS: plan | working | needs-decision | blocked | done')
  // Nothing in it waits on an orchestrator that is not there.
  expect(agreement).not.toContain('orchestrator')
  expect(agreement).not.toContain('brief')
})

test("a project session's and the orchestrator's agreement read as they did", async ($, on) => {
  engine(on)
  await start($, on)
  await $.turn.start({ text: '# Brief: narsil-pet — fix the login', turnId: 't' } as never)
  const agreement = (await section($, 'working-agreement'))?.text ?? ''
  expect(agreement).toContain('Change nothing until the owner approves, through the orchestrator.')
  expect(agreement).toContain('changing something outside the brief.')
  expect(agreement).toContain('7. **Ideas and corrections** you notice outside the task go in your report under `IDEAS`, in Spanish. Do not act on them.')
  expect(agreement).toContain('9. **Pause and resume.** When the orchestrator asks you to pause')
  expect(agreement).not.toContain('save_task')
})

test('a brief inside the orchestrator leaves it the orchestrator', async ($, on) => {
  engine(on)
  await start($, on)
  await $.command.run(orquestar(''))

  await $.turn.start({ text: '# Brief: narsil-pet — a brief pasted here', turnId: 't' } as never)

  expect(await section($, 'working-agreement')).toBe(undefined)
  expect((await section($, 'orchestrator')) === undefined).toBe(false)
})

test('plan_usage reads the plan limits and says when the spending brake applies', async ($, on) => {
  engine(on, {
    limits: [
      { kind: 'five_hour', percentUsed: 82, resetsAt: '2026-12-04T15:00:00Z' },
      { kind: 'seven_day', percentUsed: 40 },
    ],
  })
  await start($, on)

  const outside = await call($, 'plan_usage')
  expect(outside.isError).toBe(true)
  expect(outside.text).toContain('plan_usage is for the orchestrator')

  await $.command.run(orquestar(''))
  const usage = await call($, 'plan_usage')

  expect(usage.result).toBe(
    [
      '- 5-hour (five_hour): 82 % used, resets 2026-12-04T15:00:00Z',
      '- weekly (seven_day): 40 % used',
      'The spending brake applies (5-hour at or past 80 %): start no new subagent, finish the step in progress and pause.',
    ].join('\n'),
  )
})

test('plan_usage under the brake, and with no reading yet', async ($, on) => {
  engine(on, { limits: [{ kind: 'five_hour', percentUsed: 79.9 }] })
  await start($, on)
  await $.command.run(orquestar(''))

  expect((await call($, 'plan_usage')).result).toBe('- 5-hour (five_hour): 79.9 % used\nEvery limit is under 80 %.')
})

test('plan_usage with no reading yet says so', async ($, on) => {
  engine(on)
  await start($, on)
  await $.command.run(orquestar(''))

  expect((await call($, 'plan_usage')).result).toBe('No plan limits are known yet: the engine reports them with the first answer on a subscription.')
})

test("the facilitator's section still reaches the system prompt beside the orchestrator's", async ($, on) => {
  engine(on)
  const clock = await start($, on)
  await $.command.run({ command: 'idea', args: 'Desk Shelf' } as never)
  await clock.advance(100)
  await $.command.run(orquestar(''))

  const ids = (await sections($)).map(s => s.id)

  expect(ids).toEqual(['engine:base', 'narsil-mastermind:orchestrator', 'narsil-mastermind:facilitator', 'narsil-mastermind:warnings'])
  expect((await section($, 'facilitator'))?.text).toContain('NARSIL MASTERMIND: PROJECT FACILITATOR MODE')
})

// What each session reports for Warnings.

test('a plain session reports what it always did, and nothing for Warnings', async ($, on) => {
  const mod = engine(on)
  const clock = await start($, on)
  await clock.advance(5000)

  expect(Object.keys(mod.last()).sort()).toEqual(['cwd', 'mood', 'sessionId', 'status', 'title'])
  // Not a repository: neither gh nor git runs.
  expect(mod.commands).toEqual([])
})

test("a report's status reaches the hub until the next message moves the session on", async ($, on) => {
  const mod = engine(on)
  await start($, on)

  await $.turn.start({ text: 'Go', turnId: 't' } as never)
  await $.turn.complete(complete('STATUS: needs-decision\nDECISION: Postgres or SQLite?\nSUMMARY: ...'))
  expect(mod.last().report).toBe('needs-decision')

  await $.turn.start({ text: 'SQLite', turnId: 't2' } as never)
  expect(mod.last().report).toBe(undefined)

  await $.turn.complete(complete('Done, no report this time.'))
  expect(mod.last().report).toBe(undefined)
  await $.turn.complete(complete(`${'x'.repeat(450)}\nSTATUS: blocked`))
  // Past the first ~400 characters the orchestrator reads, it is no report.
  expect(mod.last().report).toBe(undefined)
})

test('the orchestrator says so, and every session reports the plan limits', async ($, on) => {
  const mod = engine(on, { limits: [{ kind: 'five_hour', percentUsed: 81, resetsAt: '2026-12-04T15:00:00Z' }] })
  const clock = await start($, on)
  await clock.advance(5000)
  expect(mod.last().role).toBe(undefined)
  expect(mod.last().limits).toEqual([{ kind: 'five_hour', percentUsed: 81, resetsAt: '2026-12-04T15:00:00Z' }])

  await $.command.run(orquestar(''))
  await clock.advance(5000)

  expect(mod.last().role).toBe('orchestrator')
})

test("a repository's pull request checks, open pull requests and branch behind reach the hub, read at most every two minutes", async ($, on) => {
  const SHA = 'b'.repeat(40)
  const mod = engine(on, {
    repo: true,
    runs: {
      'gh pr view --json number,state,statusCheckRollup': {
        exitCode: 0,
        stdout: JSON.stringify({ number: 9, state: 'OPEN', statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' }] }),
      },
      'gh pr list --state open --json number,title,url,isDraft --limit 10': {
        exitCode: 0,
        stdout: JSON.stringify([{ number: 9, title: 'feat: y', url: 'https://github.com/o/r/pull/9', isDraft: false }]),
      },
      'git rev-parse --abbrev-ref HEAD': { exitCode: 0, stdout: 'feat/y' },
      'git ls-remote --symref origin HEAD': { exitCode: 0, stdout: `ref: refs/heads/main\tHEAD\n${SHA}\tHEAD` },
      [`git rev-list --count HEAD..${SHA}`]: { exitCode: 0, stdout: '2' },
    },
  })
  const clock = await start($, on)
  await clock.advance(5000)
  await clock.advance(5000)

  expect(mod.last().ci).toEqual({ pr: 9, failing: ['test'], pending: 0 })
  expect(mod.last().branch).toEqual({ name: 'feat/y', base: 'main', behind: 2 })
  expect(mod.last().prs).toEqual([{ number: 9, title: 'feat: y', url: 'https://github.com/o/r/pull/9', isDraft: false }])
  const reads = () => mod.commands.filter(line => line.startsWith('gh pr view')).length
  expect(reads()).toBe(1)

  await clock.advance(60_000)
  expect(reads()).toBe(1)
  await clock.advance(65_000)
  expect(reads()).toBe(2)
})