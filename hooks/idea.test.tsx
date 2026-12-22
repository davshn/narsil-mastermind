import { expect, mock } from 'claude-code/testing'
import { test } from './test-kit'
import type { TestBody } from 'claude-code/testing'
import { asHub } from './hub-fake'

// The project facilitator ported from narsil-idea: the record tools, /idea,
// project_mode and closing to Anduril, with the window where the browser was.

type On = Parameters<TestBody>[1]
type Run = { argv: readonly string[]; env: Record<string, string> }

// The engine stamps origin and presentation on a typed command; a test leaves them out.
const idea = (args: string) => ({ command: 'idea', args }) as never
const TOOL = (name: string) => `mcp__narsil-mastermind__${name}`
const ELECTRON = 'app/node_modules/electron/dist/electron.exe'

// What the engine and the hub do for the mod in every test: files in memory, a
// hub that is up (its window closed unless options.isWindowOpen), Electron
// installed beside the mod unless options.noElectron. Each test adds its own hooks.
function engine(on: On, options: { failFirstWrite?: boolean; isWindowOpen?: boolean; noElectron?: boolean; refuseIdea?: boolean } = {}) {
  const files = new Map<string, string>()
  const runs: Run[] = []
  const tools: string[] = []
  const submitted: string[] = []
  const sessionsReported: string[] = []
  // In order: 'focus <id>' for each ask that the window show a session, 'window' for each start of it.
  const window: string[] = []
  let writes = 0
  if (!options.noElectron) files.set(ELECTRON, 'exe')

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => {
    if (options.refuseIdea && e.name === 'idea') throw new Error('the command idea is registered already')
    return { value: { command: e.name } }
  })
  on('env.get', (_, e) => ({ value: e.name === 'CLAUDE_CODE_HOST_SESSION_ID' ? 'local_abc-123' : e.name === 'OS' ? 'Windows_NT' : undefined }))
  on('store.get', () => ({ value: 'stored-token' }))
  on('store.set', () => ({ value: undefined }))
  asHub(on, () => 'stored-token')('http.fetch', (_, e) => {
    const path = e.url.replace('http://127.0.0.1:47290', '')
    const method = e.init?.method ?? 'GET'
    if (path === '/health') return { value: { status: 200, ok: true, headers: {}, text: '{"name":"narsil-mastermind-hub","ok":true}' } }
    if (method === 'POST' && path === '/sessions') sessionsReported.push(path)
    if (method === 'POST' && path === '/focus') window.push(`focus ${JSON.parse(String(e.init?.body)).sessionId}`)
    if (method === 'GET' && path === '/window') return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ open: options.isWindowOpen === true }) } }
    return { value: { status: 204, ok: true, headers: {}, text: '' } }
  })
  // The engine hands the hooks absolute paths, shaped by the platform: match a seeded path by its end.
  const find = (path: string) => {
    const wanted = path.replace(/\\/g, '/')
    return files.has(path) ? path : [...files.keys()].find(key => wanted.endsWith(key))
  }
  on('fs.exists', (_, e) => ({ value: find(e.path) !== undefined }))
  on('fs.read', (_, e) => ({ value: files.get(find(e.path) ?? '') ?? '' }))
  on('fs.write', (_, e) => {
    if (options.failFirstWrite && writes++ === 0) return { deny: 'the disk is full' }
    files.set(e.path, e.text)
    return { value: undefined }
  })
  on('session.root', () => ({ value: '/work' }))
  on('tool.register', (_, e) => {
    tools.push(e.name)
    return { value: { tool: TOOL(e.name) } }
  })
  on('prompt.submit', (_, e) => {
    submitted.push(e.text)
    return { text: e.text }
  })
  on('process.run', (_, e) => {
    runs.push({ argv: [...e.argv], env: (e.init?.env ?? {}) as Record<string, string> })
    if (e.init?.env?.MASTERMIND_ELECTRON) window.push('window')
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const saved = (suffix: string) => [...files].find(([path]) => path.replace(/\\/g, '/').endsWith(suffix))?.[1]
  const ideas = () => (JSON.parse(saved('docs/project/project.json') ?? '{}').ideas as Array<{ text: string }>).map(entry => entry.text)
  const windowStarts = () => runs.filter(run => run.argv[0] === 'powershell.exe' && run.env.MASTERMIND_ELECTRON !== undefined)
  return { files, runs, tools, submitted, sessionsReported, window, saved, ideas, windowStarts }
}

const start = async ($: Parameters<TestBody>[0], on: On) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  await $.session.start({ cwd: '/work', surface: 'desktop', isInteractive: true })
  await clock.settle()
  return clock
}

const caller = ($: Parameters<TestBody>[0]) => async (tool: string, input: Record<string, unknown>) =>
  String(((await $.tool.call({ tool: TOOL(tool), ...input } as never)) as { result?: string }).result ?? '')

test('/idea <name> saves the record, lists the tools, opens the window and starts facilitating', async ($, on) => {
  const mod = engine(on)
  const clock = await start($, on)
  // Starting opened the window already; this hub still says it is closed, as before the new window reports.
  mod.window.splice(0)
  mod.runs.splice(0)

  const ran = await $.command.run(idea('Desk Shelf'))
  // The prompt goes 50 ms after the command returned.
  await clock.advance(100)

  expect(ran.text).toBe('Started "Desk Shelf" in docs/project/.\nOpening the Narsil Mastermind window, which shows it.')
  expect(JSON.parse(mod.saved('docs/project/project.json') ?? '{}').name).toBe('Desk Shelf')
  expect(mod.saved('docs/project/PROJECT.md')?.startsWith('# Desk Shelf')).toBe(true)
  expect(mod.tools).toContain('project_mode')
  for (const name of ['save_brief', 'save_plan', 'add_idea', 'set_idea_status', 'set_next_steps', 'attach_file', 'save_concept_image', 'get_project']) {
    expect(mod.tools).toContain(name)
  }
  const [opened] = mod.windowStarts()
  expect(opened?.argv.join(' ')).toContain('Start-Process')
  expect(opened?.env.MASTERMIND_ELECTRON?.replace(/\\/g, '/').endsWith(`/${ELECTRON}`)).toBe(true)
  expect(opened?.env.MASTERMIND_APP?.replace(/\\/g, '/').endsWith('/app')).toBe(true)
  expect(mod.submitted).toEqual(['Narsil Mastermind: start facilitating the new project "Desk Shelf".'])
  // The window is asked to show this conversation before it starts, so it opens on it.
  expect(mod.window).toEqual(['focus local_abc-123', 'window'])

  const again = await $.command.run(idea('Another name'))
  expect(again.text).toBe('This folder already holds the project "Desk Shelf". Run /idea to resume it.')
})

test('with the window open, /idea only says so', async ($, on) => {
  const mod = engine(on, { isWindowOpen: true })
  await start($, on)

  const ran = await $.command.run(idea('Desk Shelf'))
  const resumed = await $.command.run(idea(''))

  expect(ran.text).toBe('Started "Desk Shelf" in docs/project/.\nThe Narsil Mastermind window shows it.')
  expect(resumed.text).toBe('Resumed "Desk Shelf" in docs/project/.\nThe Narsil Mastermind window shows it.')
  expect(mod.windowStarts()).toEqual([])
  // The open window comes to this conversation each time.
  expect(mod.window).toEqual(['focus local_abc-123', 'focus local_abc-123'])
})

test('without Electron beside the mod the mode still opens and says how to see it', async ($, on) => {
  const mod = engine(on, { noElectron: true })
  await start($, on)

  const ran = await $.command.run(idea('Desk Shelf'))

  expect(ran.text).toBe('Started "Desk Shelf" in docs/project/.\nOpen the Narsil Mastermind window (npm start in app/) to see it; the record is in docs/project/PROJECT.md.')
  expect(mod.windowStarts()).toEqual([])
  expect(mod.tools).toContain('save_brief')
})

test('a session whose /idea is held by narsil-idea still starts, reports and lists project_mode', async ($, on) => {
  const mod = engine(on, { refuseIdea: true })
  await start($, on)

  expect(mod.sessionsReported.length > 0).toBe(true)
  expect(mod.tools).toEqual(['project_mode', 'orchestrator_mode', 'set_warnings', 'propose_idea'])
})

test('project_mode opens a project from a request in plain words, and closes it', async ($, on) => {
  const mod = engine(on)
  await start($, on)

  const ran = await $.tool.call({ tool: TOOL('project_mode'), action: 'open', name: 'Desk Shelf' } as never)
  const result = (ran as { result?: unknown }).result
  // The engine accepts a registered tool's result only as text (or content blocks).
  expect(typeof result).toBe('string')
  expect(String(result).startsWith('Started "Desk Shelf" in docs/project/.\nOpening the Narsil Mastermind window, which shows it.\nFacilitator mode is on')).toBe(true)
  expect(String(result)).toContain('NARSIL MASTERMIND: PROJECT FACILITATOR MODE')
  // From a tool the model goes on from the result: nothing is submitted.
  expect(mod.submitted).toEqual([])

  const closed = await $.tool.call({ tool: TOOL('project_mode'), action: 'close', force: true } as never)
  expect((closed as { result?: string }).result).toBe('Facilitator mode closed. The record stays in docs/project/.')
})

test('closing marks the record closed, so the window stops showing it, and opening it again reopens it', async ($, on) => {
  const mod = engine(on)
  await start($, on)
  const record = () => JSON.parse(mod.saved('docs/project/project.json') ?? '{}') as { name?: string; closedAt?: string }

  await $.tool.call({ tool: TOOL('project_mode'), action: 'open', name: 'Desk Shelf' } as never)
  expect(record().closedAt).toBeUndefined()
  await $.tool.call({ tool: TOOL('project_mode'), action: 'close', force: true } as never)
  expect(typeof record().closedAt).toBe('string')

  const reopened = await $.tool.call({ tool: TOOL('project_mode'), action: 'open' } as never)
  expect(String((reopened as { result?: unknown }).result).startsWith('Resumed "Desk Shelf"')).toBe(true)
  expect(record().name).toBe('Desk Shelf')
  expect(record().closedAt).toBeUndefined()
})

test('a record tool with no project here is refused', async ($, on) => {
  engine(on)
  await start($, on)

  const refused = await $.tool.call({ tool: TOOL('add_idea'), text: 'Plywood' } as never)
  // A refusal reaches the model as an error result.
  expect(refused).toEqual({
    isError: true,
    result: 'Error: No project is open here. Start one with project_mode when the person asks for it.',
    text: 'No project is open here. Start one with project_mode when the person asks for it.',
  } as never)
})

test('parallel record changes keep every change', async ($, on) => {
  const mod = engine(on)
  await start($, on)
  await $.tool.call({ tool: TOOL('project_mode'), action: 'open', name: 'Desk Shelf' } as never)

  await Promise.all(['Plywood', 'Magnets', 'LED strip'].map(text => $.tool.call({ tool: TOOL('add_idea'), text } as never)))

  expect(mod.ideas().sort()).toEqual(['LED strip', 'Magnets', 'Plywood'])
})

test('changes sent while /idea is still opening the project wait for it', async ($, on) => {
  const mod = engine(on)
  await start($, on)

  const [opened, ...added] = await Promise.all([
    $.command.run(idea('Desk Shelf')),
    $.tool.call({ tool: TOOL('add_idea'), text: 'Plywood' } as never),
    $.tool.call({ tool: TOOL('add_idea'), text: 'Magnets' } as never),
  ])

  expect(opened.text?.startsWith('Started "Desk Shelf" in docs/project/.')).toBe(true)
  for (const result of added) expect(String((result as { result?: string }).result).startsWith('Idea ')).toBe(true)
  expect(mod.ideas()).toEqual(['Plywood', 'Magnets'])
})

test('a change that fails does not hold up the ones after it', async ($, on) => {
  engine(on, { failFirstWrite: true })
  await start($, on)

  const failing = $.command.run(idea('Desk Shelf')).then(
    () => 'opened',
    () => 'failed',
  )
  const retrying = $.command.run(idea('Desk Shelf'))

  expect(await failing).toBe('failed')
  expect((await retrying).text?.startsWith('Started "Desk Shelf" in docs/project/.')).toBe(true)
})

test('an idea status must be one of the three, never a name every object has', async ($, on) => {
  engine(on)
  await start($, on)
  const call = caller($)
  await call('project_mode', { action: 'open', name: 'Desk Shelf' })
  const id = (await call('add_idea', { text: 'Plywood' })).match(/Idea (\w+) added/)?.[1]

  const refused = await $.tool.call({ tool: TOOL('set_idea_status'), id, status: 'toString' } as never)
  expect((refused as { isError?: boolean }).isError).toBe(true)
  expect((refused as { text?: string }).text).toBe('Narsil Mastermind: status must be open, chosen or discarded')
  expect(await call('set_idea_status', { id, status: 'chosen' })).toBe(`Idea ${id} is chosen.`)
})

test('the project does not close until it has a plan and next steps, then its ideas go to Anduril', async ($, on) => {
  engine(on)
  const tasks: Array<Record<string, unknown>> = []
  on('tool.call', { tool: 'mcp__anduril__save_task' } as never, (_, e) => {
    tasks.push({ ...(e as Record<string, unknown>) })
    return { result: 'Task saved.' } as never
  })
  await start($, on)
  const call = caller($)

  await call('project_mode', { action: 'open', name: 'Desk Shelf' })
  await call('add_idea', { text: 'Castle towers' })
  await call('add_idea', { text: 'Magnetic bases' })
  const discarded = (await call('add_idea', { text: 'Glass doors' })).match(/Idea (\w+) added/)?.[1]
  await call('set_idea_status', { id: discarded, status: 'discarded' })

  const early = await call('project_mode', { action: 'close' })
  expect(early.startsWith('Not closed: the project still needs a plan and next steps.')).toBe(true)
  expect(tasks).toEqual([])

  await call('save_plan', { steps: ['Measure the desk', 'Draw the towers'] })
  await call('set_next_steps', { steps: ['Buy plywood'] })
  const closed = await call('project_mode', { action: 'close' })

  expect(closed).toBe(
    'Facilitator mode closed. The record stays in docs/project/.\nSent 5 tasks to Anduril under the project "Desk Shelf": 1 next step, 2 plan steps and 2 ideas.',
  )
  expect(tasks.map(task => [task.name, task.project])).toEqual([
    ['Buy plywood', 'Desk Shelf'],
    ['Measure the desk', 'Desk Shelf'],
    ['Draw the towers', 'Desk Shelf'],
    ['Castle towers', 'Desk Shelf'],
    ['Magnetic bases', 'Desk Shelf'],
  ])
  expect(tasks.map(task => task.description)).toEqual([
    'Siguiente paso del proyecto "Desk Shelf" (Narsil Mastermind).',
    'Paso 1 de 2 del plan del proyecto "Desk Shelf" (Narsil Mastermind).',
    'Paso 2 de 2 del plan del proyecto "Desk Shelf" (Narsil Mastermind).',
    'Idea (abierta) del proyecto "Desk Shelf" (Narsil Mastermind).',
    'Idea (abierta) del proyecto "Desk Shelf" (Narsil Mastermind).',
  ])

  const again = await call('project_mode', { action: 'close' })
  expect(again).toBe('Facilitator mode closed. The record stays in docs/project/.')
  expect(tasks.length).toBe(5)
})

test('/idea cerrar asks Claude to finish the plan first, and forzar closes anyway', async ($, on) => {
  const mod = engine(on)
  const clock = await start($, on)

  await $.command.run(idea('Desk Shelf'))
  const held = await $.command.run(idea('cerrar'))
  await clock.advance(100)
  expect(held.text).toBe('"Desk Shelf" still needs a plan and next steps: asking Claude to finish them. /idea cerrar forzar closes anyway.')
  expect(mod.submitted.at(-1)?.startsWith('Narsil Mastermind (/idea cerrar): the person wants to close "Desk Shelf"')).toBe(true)

  const forced = await $.command.run(idea('cerrar forzar'))
  expect(forced.text).toBe('Facilitator mode closed. The record stays in docs/project/.')
})

test('/idea imagen asks Claude for the concept image once a project is open', async ($, on) => {
  const mod = engine(on)
  const clock = await start($, on)

  const early = await $.command.run(idea('imagen'))
  expect(early.text).toBe('Run /idea <project name> first.')

  await $.command.run(idea('Desk Shelf'))
  const asked = await $.command.run(idea('imagen'))
  await clock.advance(100)
  expect(asked.text).toBe('Asking Claude for the concept image.')
  expect(mod.submitted.at(-1)?.startsWith('Narsil Mastermind (/idea imagen): generate the concept image for "Desk Shelf" in Gemini')).toBe(true)
})

test('closing without Anduril keeps the ideas to send next time', async ($, on) => {
  engine(on)
  let isAndurilUp = false
  const tasks: string[] = []
  on('tool.call', { tool: 'mcp__anduril__save_task' } as never, (_, e) => {
    if (!isAndurilUp) throw new Error('no tool is named mcp__anduril__save_task')
    tasks.push(String((e as { name?: string }).name))
    return { result: 'Task saved.' } as never
  })
  await start($, on)
  const call = caller($)

  await call('project_mode', { action: 'open', name: 'Desk Shelf' })
  await call('add_idea', { text: 'Castle towers' })
  await call('save_plan', { steps: ['Measure the desk'] })
  await call('set_next_steps', { steps: ['Buy plywood'] })

  const offline = await call('project_mode', { action: 'close' })
  // A missing tool rejects the call; the reason is the engine's own wording.
  expect(offline.startsWith('Facilitator mode closed. The record stays in docs/project/.\nAnduril did not take the tasks (')).toBe(true)
  expect(offline.endsWith('); closing again sends them.')).toBe(true)
  expect(tasks).toEqual([])

  isAndurilUp = true
  const online = await call('project_mode', { action: 'close' })
  expect(online).toBe(
    'Facilitator mode closed. The record stays in docs/project/.\nSent 3 tasks to Anduril under the project "Desk Shelf": 1 next step, 1 plan step and 1 idea.',
  )
  expect(tasks).toEqual(['Buy plywood', 'Measure the desk', 'Castle towers'])
})

test('a concept image is copied into the record folder', async ($, on) => {
  const mod = engine(on)
  mod.files.set('/downloads/castle.png', 'png')
  await start($, on)

  await $.command.run(idea('Desk Shelf'))
  const saved = await $.tool.call({ tool: TOOL('save_concept_image'), path: '/downloads/castle.png', prompt: 'castle' } as never)

  expect((saved as { result?: string }).result).toBe('Concept image saved as docs/project/concept.png.')
  const copy = mod.runs.find(run => run.argv[0] === 'node')
  expect(copy?.argv.slice(-2)).toEqual(['/downloads/castle.png', '/work/docs/project/concept.png'])
  expect(JSON.parse(mod.saved('docs/project/project.json') ?? '{}').concept.file).toBe('docs/project/concept.png')
})

test('closing shortens a name Anduril would refuse and keeps the whole text in the description', async ($, on) => {
  engine(on)
  const tasks: Array<Record<string, unknown>> = []
  on('tool.call', { tool: 'mcp__anduril__save_task' } as never, (_, e) => {
    tasks.push({ ...(e as Record<string, unknown>) })
    return { result: 'Task saved.' } as never
  })
  await start($, on)
  const call = caller($)
  const long = `Measure ${'the desk and '.repeat(20)}write it down`
  const unbroken = 'x'.repeat(250)
  const exact = 'y'.repeat(200)

  await call('project_mode', { action: 'open', name: 'Desk Shelf' })
  await call('add_idea', { text: exact })
  await call('save_plan', { steps: [long] })
  await call('set_next_steps', { steps: [unbroken] })
  await call('project_mode', { action: 'close' })

  const [next, plan, idea] = tasks
  expect(next?.name).toBe(`${'x'.repeat(199)}…`)
  expect(next?.description).toBe(`${unbroken}\n\nSiguiente paso del proyecto "Desk Shelf" (Narsil Mastermind).`)
  const name = String(plan?.name)
  expect(name.length <= 200).toBe(true)
  expect(name.endsWith('…')).toBe(true)
  expect(long.startsWith(`${name.slice(0, -1)} `)).toBe(true)
  expect(plan?.description).toBe(`${long}\n\nPaso 1 de 1 del plan del proyecto "Desk Shelf" (Narsil Mastermind).`)
  expect(idea?.name).toBe(exact)
  expect(idea?.description).toBe('Idea (abierta) del proyecto "Desk Shelf" (Narsil Mastermind).')
})

test('closing names each task Anduril refuses, saves the others and sends only the refused ones next time', async ($, on) => {
  const mod = engine(on)
  let isRefusing = true
  const tasks: string[] = []
  on('tool.call', { tool: 'mcp__anduril__save_task' } as never, (_, e) => {
    const name = String((e as { name?: string }).name)
    if (isRefusing && name === 'Buy plywood') return { result: 'Input validation error', isError: true } as never
    if (isRefusing && name === 'Castle towers') return { deny: 'the list is full' } as never
    tasks.push(name)
    return { result: 'Task saved.' } as never
  })
  await start($, on)
  const call = caller($)

  await call('project_mode', { action: 'open', name: 'Desk Shelf' })
  const id = (await call('add_idea', { text: 'Castle towers' })).match(/Idea (\w+) added/)?.[1]
  await call('save_plan', { steps: ['Measure the desk'] })
  await call('set_next_steps', { steps: ['Buy plywood'] })

  const partial = await call('project_mode', { action: 'close' })
  expect(partial).toBe(
    [
      'Facilitator mode closed. The record stays in docs/project/.',
      'Sent 1 task to Anduril under the project "Desk Shelf": 1 plan step.',
      'Anduril did not save 2 tasks; closing again sends them:',
      '- Buy plywood (Input validation error)',
      '- Castle towers (the list is full)',
    ].join('\n'),
  )
  const sent = () => JSON.parse(mod.saved('docs/project/project.json') ?? '{}').sentToAnduril
  expect(sent()).toEqual(['plan:Measure the desk'])

  isRefusing = false
  const rest = await call('project_mode', { action: 'close' })
  expect(rest).toBe(
    'Facilitator mode closed. The record stays in docs/project/.\nSent 2 tasks to Anduril under the project "Desk Shelf": 1 next step and 1 idea.',
  )
  expect(tasks).toEqual(['Measure the desk', 'Buy plywood', 'Castle towers'])
  expect(sent()).toEqual(['plan:Measure the desk', 'next:Buy plywood', id])
})

test('closing without sending leaves Anduril alone until a later close sends', async ($, on) => {
  engine(on)
  const tasks: string[] = []
  on('tool.call', { tool: 'mcp__anduril__save_task' } as never, (_, e) => {
    tasks.push(String((e as { name?: string }).name))
    return { result: 'Task saved.' } as never
  })
  await start($, on)
  const call = caller($)

  await call('project_mode', { action: 'open', name: 'Desk Shelf' })
  await call('add_idea', { text: 'Castle towers' })
  await call('save_plan', { steps: ['Measure the desk'] })
  await call('set_next_steps', { steps: ['Buy plywood'] })

  const quiet = await call('project_mode', { action: 'close', sendToAnduril: false })
  expect(quiet).toBe('Facilitator mode closed. The record stays in docs/project/.\nNothing was sent to Anduril, as asked; a later close sends it.')
  expect(tasks).toEqual([])

  const later = await call('project_mode', { action: 'close' })
  expect(later).toBe(
    'Facilitator mode closed. The record stays in docs/project/.\nSent 3 tasks to Anduril under the project "Desk Shelf": 1 next step, 1 plan step and 1 idea.',
  )
})

test('/idea cerrar sin enviar closes without Anduril, with forzar too', async ($, on) => {
  engine(on)
  const tasks: string[] = []
  on('tool.call', { tool: 'mcp__anduril__save_task' } as never, (_, e) => {
    tasks.push(String((e as { name?: string }).name))
    return { result: 'Task saved.' } as never
  })
  await start($, on)

  await $.command.run(idea('Desk Shelf'))
  await $.tool.call({ tool: TOOL('add_idea'), text: 'Castle towers' } as never)

  const held = await $.command.run(idea('cerrar sin enviar'))
  expect(held.text).toBe('"Desk Shelf" still needs a plan and next steps: asking Claude to finish them. /idea cerrar forzar closes anyway.')

  const closed = await $.command.run(idea('cerrar forzar sin enviar'))
  expect(closed.text).toBe('Facilitator mode closed. The record stays in docs/project/.\nNothing was sent to Anduril, as asked; a later close sends it.')
  expect(tasks).toEqual([])
})

// A message that opens with an idea asks Claude to turn the mode on, with a name taken from the idea.
const NATIVE_CONTEXT = { additionalContext: ['native context'] }
const said = ($: Parameters<TestBody>[0], prompt: string) => $.classic.UserPromptSubmit({ prompt })
const OPENING_NOTE =
  'Narsil Mastermind: the person opens with a new idea. Turn the project facilitator mode on now: call project_mode with action "open" and a short project name you derive from the idea, in the person\'s language, then say which name you chose and go on facilitating. If the message does not say what the idea is yet, ask what it is in one question first, then open the mode with a name derived from the answer.'

test('a message that opens with "tengo una idea" asks Claude to open the mode', async ($, on) => {
  engine(on)
  on('classic.UserPromptSubmit', () => NATIVE_CONTEXT as never)
  await start($, on)

  const plain = await said($, 'Tengo una idea: una app para cuidar plantas')
  const spoken = await said($, 'Narsil, se me ocurrió una nueva idea')

  expect(plain.additionalContext).toEqual(['native context', OPENING_NOTE])
  expect(spoken.additionalContext).toEqual(['native context', OPENING_NOTE])
})

test('an idea said later in the message leaves the context as it was', async ($, on) => {
  engine(on)
  on('classic.UserPromptSubmit', () => NATIVE_CONTEXT as never)
  await start($, on)

  const result = await said($, 'Ayer pensé que tengo una idea para el login')

  expect(result.additionalContext).toEqual(['native context'])
})

test('with the mode already on, "tengo una idea" asks nothing more', async ($, on) => {
  engine(on)
  on('classic.UserPromptSubmit', () => NATIVE_CONTEXT as never)
  await start($, on)
  await $.command.run(idea('Desk Shelf'))

  const result = await said($, 'Tengo una idea para los estantes')

  expect(result.additionalContext).toEqual(['native context'])
})
