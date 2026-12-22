// The project facilitator, ported from narsil-idea: /idea and project_mode turn
// the mode on and off, the record tools keep docs/project/ current, and the
// Narsil Mastermind window shows the record where narsil-idea opened a browser.
import { atom, read, update } from 'claude-code'
import type { CommandRunResult, EngineInterface, PromptComposeSection, Register } from 'claude-code'

import type { Idea, IdeaSession, IdeaStatus, Project } from '../../types'
import { hubFetch } from '../hub'
import { refusalOf } from '../tool-answer'
import { showWindow as showSession } from '../window'
import type { Shown } from '../window'
import {
  DATA,
  DIR,
  DOC,
  IMAGE_FILE,
  PLUGIN,
  STATUS_MARK,
  emptyProject,
  extension,
  facilitator,
  listing,
  missingToClose,
  newId,
  now,
  plural,
  projectMarkdown,
  tasksFor,
  text,
  texts,
  toolName,
} from './record'
import type { TaskKind } from './record'

type On = Parameters<Register>[0]

const CLOSE_WORDS = new Set(['cerrar', 'close'])
const FORCE_WORDS = new Set(['forzar', 'force'])
// After /idea cerrar: close without sending anything to Anduril (a test project, say).
const QUIET = /\b(sin enviar|no enviar|no send)\b/
// Anduril's to-do list ("Pendientes"): a task's project groups it, and a new name starts a new project.
const ANDURIL_TASK = 'mcp__anduril__save_task'
const REASON_MAX = 200
const IMAGE_WORDS = new Set(['imagen', 'image'])

// Change the tag when IdeaSession's fields change: it declines what an earlier
// version stored, which outlives a reload.
// The plugin and key are spelled out: the engine lists a module's state from the literals.
const session = atom({ plugin: 'narsil-mastermind', key: 'idea' } as const, { isActive: false, project: null } as IdeaSession, { shape: 'idea-1' })

// What the facilitator needs of the engine, as closures: the tests read the
// record through the same fs, tool and prompt events the engine answers.
type Io = {
  exists: (path: string) => Promise<boolean>
  readText: (path: string) => Promise<string>
  writeText: (path: string, data: string) => Promise<void>
  root: () => Promise<string>
  run: (argv: readonly string[]) => Promise<{ exitCode: number; stdout: string }>
  state: () => Promise<IdeaSession>
  setState: (change: (state: IdeaSession) => IdeaSession) => Promise<void>
  registerTool: (tool: IdeaTool) => Promise<() => Promise<void>>
  // Asks the window to show this conversation, starting it when it is closed.
  showWindow: () => Promise<Shown>
  submit: (text: string) => Promise<void>
  callTool: (input: Record<string, unknown>) => Promise<Record<string, unknown>>
}

// Older engines answer a registration without dispose: the tool then stays
// listed until the session ends and answers from the saved record.
const disposer = (registration: object): (() => Promise<void>) =>
  (registration as { dispose?: () => Promise<void> }).dispose ?? (async () => undefined)

async function registerOne($: EngineInterface, tool: IdeaTool): Promise<() => Promise<void>> {
  return disposer(
    await $.tool.register({
      name: tool.name,
      description: `Narsil Mastermind: ${tool.description}`,
      inputSchema: tool.inputSchema,
      isDeferred: false,
      ...(tool.isReadOnly ? { isReadOnly: true as const } : {}),
    }),
  )
}

type IoKind = 'command' | 'mode' | 'record'

function ioFor($: EngineInterface, kind: IoKind): Io {
  return {
    exists: path => $.fs.exists(path),
    readText: path => $.fs.read(path),
    writeText: (path, data) => $.fs.write(path, data),
    root: () => $.session.root(),
    run: argv => $.process.run(argv, { timeoutMs: 30_000 }),
    state: () => read($, session),
    setState: async change => {
      await update($, session, change)
    },
    registerTool:
      kind === 'record' ? async () => { throw new Error('tools register from /idea') } : async tool => registerOne($, tool),
    showWindow: kind === 'record' ? async () => 'closed' : async () => showSession($).catch(() => 'closed' as const),
    // A command.run hook holds the turn a submit would wait on: send it once the hook has returned.
    // From a tool, the model is already in its turn and goes on from the result.
    submit:
      kind === 'command'
        ? async value => {
            $.clock.after(50, () => {
              void $.prompt.submit({ text: value })
            })
          }
        : async () => undefined,
    callTool: kind === 'record' ? async () => { throw new Error('only closing calls other tools') } : async input => (await $.tool.call(input as never)) as Record<string, unknown>,
  }
}

async function loadProject(io: Io): Promise<Project | null> {
  if (!(await io.exists(DATA))) return null
  const parsed = JSON.parse(await io.readText(DATA)) as Project
  return parsed.version === 1 ? parsed : null
}

// Every change reads the whole record, edits it and writes it back, so two
// calls at once would each write over the other. They take turns here instead.
let queue: Promise<unknown> = Promise.resolve()
let isQueued = false
function serialized<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    isQueued = true
    try {
      return await work()
    } finally {
      isQueued = false
    }
  })
  queue = run.catch(() => undefined)
  return run
}

async function saveProject(io: Io, project: Project): Promise<Project> {
  // A new write path outside the queue is easy to add: this makes the tests catch it.
  if (!isQueued) throw new Error('project record writes must run through serialized()')
  const saved: Project = { ...project, updatedAt: now() }
  await io.writeText(DATA, JSON.stringify(saved, null, 2) + '\n')
  await io.writeText(DOC, projectMarkdown(saved, true))
  await io.setState(state => ({ ...state, project: saved }))
  return saved
}

// `$.fs` writes text only, so the image is copied by Node.
async function copyImage(io: Io, from: string, file: string): Promise<void> {
  const target = `${await io.root()}/${file}`
  const ran = await io.run(['node', '-e', 'require("fs").copyFileSync(process.argv[1], process.argv[2])', from, target])
  if (ran.exitCode !== 0) throw new Error(`could not copy ${from}`)
}

type ToolDone = { project: Project; message: string }

type IdeaTool = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  isReadOnly?: true
  run: (io: Io, project: Project, input: Record<string, unknown>) => Promise<ToolDone>
}

const STRING = { type: 'string' }
const STRINGS = { type: 'array', items: STRING }

const TOOLS: readonly IdeaTool[] = [
  {
    name: 'save_brief',
    description: 'Replace the project brief. Summarise it to the person and get their agreement first.',
    inputSchema: {
      type: 'object',
      properties: { problem: STRING, goal: STRING, audience: STRING, constraints: STRINGS },
      required: ['problem', 'goal'],
    },
    run: async (io, project, input) => {
      const brief = { problem: text(input.problem), goal: text(input.goal), audience: text(input.audience), constraints: texts(input.constraints) }
      if (!brief.problem || !brief.goal) throw new Error('problem and goal are required')
      return { project: await saveProject(io, { ...project, brief }), message: 'Brief saved.' }
    },
  },
  {
    name: 'save_plan',
    description: 'Replace the project plan with ordered steps. Summarise it to the person and get their agreement first.',
    inputSchema: { type: 'object', properties: { steps: STRINGS }, required: ['steps'] },
    run: async (io, project, input) => {
      const plan = texts(input.steps)
      return { project: await saveProject(io, { ...project, plan }), message: `Plan saved with ${plan.length} steps.` }
    },
  },
  {
    name: 'add_idea',
    description: "Record one idea, yours or the person's, as open. Returns its id.",
    inputSchema: { type: 'object', properties: { text: STRING }, required: ['text'] },
    run: async (io, project, input) => {
      const idea: Idea = { id: newId(), text: text(input.text), status: 'open' }
      if (!idea.text) throw new Error('text is required')
      return { project: await saveProject(io, { ...project, ideas: [...project.ideas, idea] }), message: `Idea ${idea.id} added.` }
    },
  },
  {
    name: 'set_idea_status',
    description: 'Mark an idea as chosen, discarded or open again, by the id add_idea returned.',
    inputSchema: {
      type: 'object',
      properties: { id: STRING, status: { type: 'string', enum: ['open', 'chosen', 'discarded'] } },
      required: ['id', 'status'],
    },
    run: async (io, project, input) => {
      const id = text(input.id)
      const status = text(input.status) as IdeaStatus
      if (!Object.hasOwn(STATUS_MARK, status)) throw new Error('status must be open, chosen or discarded')
      if (!project.ideas.some(idea => idea.id === id)) throw new Error(`no idea has the id ${id}`)
      const ideas = project.ideas.map(idea => (idea.id === id ? { ...idea, status } : idea))
      return { project: await saveProject(io, { ...project, ideas }), message: `Idea ${id} is ${status}.` }
    },
  },
  {
    name: 'set_next_steps',
    description: 'Replace the list of next steps.',
    inputSchema: { type: 'object', properties: { steps: STRINGS }, required: ['steps'] },
    run: async (io, project, input) => {
      const nextSteps = texts(input.steps)
      return { project: await saveProject(io, { ...project, nextSteps }), message: `${nextSteps.length} next steps saved.` }
    },
  },
  {
    name: 'attach_file',
    description: 'Reference an existing file (sketch, document, photo) in the project record, with a short note on why it matters.',
    inputSchema: { type: 'object', properties: { path: STRING, note: STRING }, required: ['path'] },
    run: async (io, project, input) => {
      const path = text(input.path)
      if (!(await io.exists(path))) throw new Error(`no file at ${path}`)
      const files = [...project.files.filter(file => file.path !== path), { path, note: text(input.note) }]
      return { project: await saveProject(io, { ...project, files }), message: `Attached ${path}.` }
    },
  },
  {
    name: 'save_concept_image',
    description:
      "Copy a generated concept image (png, jpg or webp, usually just downloaded from Gemini) into the project and show it in the window's Concepto panel.",
    inputSchema: { type: 'object', properties: { path: STRING, prompt: STRING }, required: ['path', 'prompt'] },
    run: async (io, project, input) => {
      const path = text(input.path)
      if (!IMAGE_FILE.test(path)) throw new Error('the image must be a png, jpg or webp file')
      if (!(await io.exists(path))) throw new Error(`no file at ${path}`)
      const file = `${DIR}/concept.${extension(path)}`
      await copyImage(io, path, file)
      const saved = await saveProject(io, { ...project, concept: { file, prompt: text(input.prompt) } })
      return { project: saved, message: `Concept image saved as ${file}.` }
    },
  },
  {
    name: 'get_project',
    description: 'Read the whole project record: brief, ideas with their ids, plan, next steps, files and concept image.',
    inputSchema: { type: 'object' },
    isReadOnly: true,
    run: async (_, project) => ({ project, message: projectMarkdown(project, true) }),
  },
]

// Always listed, so a request in plain words (typed or dictated) can turn the
// mode on or off without the slash command.
const MODE_TOOL = {
  name: 'project_mode',
  description:
    'Narsil Mastermind: Turn the project facilitator mode on or off for this folder. Call it when the person asks in their own words to start, open, resume or ideate a project (for example "abre el modo idea para Estantería", "quiero idear un proyecto", "retoma el proyecto"), or opens with a new idea (for example "tengo una idea"): then name the project yourself from the idea, or to leave or close that mode. action "open" with the project name to start one (omit name to resume the one saved here); action "close" to leave: it refuses while the plan or next steps are missing, and sends the next steps, the plan steps and the open and chosen ideas to Anduril as tasks of the project. force: true closes anyway, only when the person insists. sendToAnduril: false closes without sending anything, only when the person asks not to send (for example a test project); a later close sends it.',
  inputSchema: {
    type: 'object',
    properties: { action: { type: 'string', enum: ['open', 'close'] }, name: { type: 'string' }, force: { type: 'boolean' }, sendToAnduril: { type: 'boolean' } },
    required: ['action'],
  },
}

let registered: Array<() => Promise<void>> = []

async function registerTools(io: Io): Promise<void> {
  if (registered.length > 0) return
  for (const tool of TOOLS) registered.push(await io.registerTool(tool))
}

async function disposeTools(): Promise<void> {
  const disposing = registered
  registered = []
  await Promise.all(disposing.map(dispose => dispose().catch(() => undefined)))
}

// Where narsil-idea opened its browser dashboard: the window shows the record.
async function showWindow(io: Io): Promise<string> {
  const shown = await io.showWindow()
  if (shown === 'open') return 'The Narsil Mastermind window shows it.'
  if (shown === 'opening') return 'Opening the Narsil Mastermind window, which shows it.'
  return `Open the Narsil Mastermind window (npm start in app/) to see it; the record is in ${DOC}.`
}

async function openProject(io: Io, name: string): Promise<CommandRunResult> {
  const existing = await loadProject(io)
  if (existing && name && existing.name.toLowerCase() !== name.toLowerCase()) {
    return { text: `This folder already holds the project "${existing.name}". Run /idea to resume it.` }
  }
  if (!existing && !name) {
    return { text: 'Run /idea <project name> to start a project, /idea to resume it, /idea imagen for the concept image, /idea cerrar to leave.' }
  }
  const project = !existing
    ? await saveProject(io, emptyProject(name))
    : existing.closedAt
      ? await saveProject(io, (({ closedAt: _, ...open }) => open)(existing))
      : existing
  await io.setState(state => ({ ...state, isActive: true, project }))
  await registerTools(io)
  const shown = await showWindow(io)
  void io.submit(
    existing
      ? `Narsil Mastermind: resume facilitating the project "${project.name}".`
      : `Narsil Mastermind: start facilitating the new project "${project.name}".`,
  )
  return { text: `${existing ? 'Resumed' : 'Started'} "${project.name}" in ${DIR}/.\n${shown}` }
}

async function requestImage(io: Io): Promise<CommandRunResult> {
  const state = await io.state()
  if (!state.isActive || !state.project) return { text: 'Run /idea <project name> first.' }
  void io.submit(
    `Narsil Mastermind (/idea imagen): generate the concept image for "${state.project.name}" in Gemini and download it, then save it with save_concept_image.`,
  )
  return { text: 'Asking Claude for the concept image.' }
}

// Sends each task not sent before to Anduril under the project's name.
// Anduril is optional: without it the tasks wait for the next close, as does a
// task it refuses, which does not hold back the others.
async function sendToAnduril(io: Io, project: Project): Promise<string> {
  const sent = new Set(project.sentToAnduril ?? [])
  const pending = tasksFor(project).filter(task => !sent.has(task.key))
  if (pending.length === 0) return ''
  const counts: Record<TaskKind, number> = { 'next step': 0, 'plan step': 0, idea: 0 }
  const refused: string[] = []
  let failure = ''
  for (const task of pending) {
    try {
      const refusal = refusalOf(await io.callTool({ tool: ANDURIL_TASK, name: task.name, project: project.name, description: task.description }))
      if (refusal === undefined) {
        sent.add(task.key)
        counts[task.kind]++
      } else {
        refused.push(`- ${task.name} (${refusal.replace(/\s+/g, ' ').slice(0, REASON_MAX)})`)
      }
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error)
      break
    }
  }
  const count = counts['next step'] + counts['plan step'] + counts.idea
  if (count > 0) await saveProject(io, { ...project, sentToAnduril: [...sent] })
  const parts = (Object.keys(counts) as TaskKind[]).filter(kind => counts[kind] > 0).map(kind => plural(counts[kind], kind))
  const lines = count > 0 ? [`Sent ${plural(count, 'task')} to Anduril under the project "${project.name}": ${listing(parts)}.`] : []
  if (refused.length > 0) lines.push(`Anduril did not save ${plural(refused.length, 'task')}; closing again sends ${refused.length === 1 ? 'it' : 'them'}:`, ...refused)
  if (failure) lines.push(`Anduril did not take ${count + refused.length > 0 ? 'the rest of the tasks' : 'the tasks'} (${failure}); closing again sends them.`)
  return lines.join('\n')
}

type Closing = { isClosed: boolean; text: string; missing: string[] }

async function closeProject(io: Io, force: boolean, send = true): Promise<Closing> {
  const project = (await io.state()).project ?? (await loadProject(io))
  const missing = project ? missingToClose(project) : []
  if (project && missing.length > 0 && !force) return { isClosed: false, text: '', missing }
  const sent = !project ? '' : send ? await sendToAnduril(io, project) : 'Nothing was sent to Anduril, as asked; a later close sends it.'
  if (project) await saveProject(io, { ...((await io.state()).project ?? project), closedAt: now() })
  await io.setState(state => ({ ...state, isActive: false }))
  await disposeTools()
  return { isClosed: true, text: ['Facilitator mode closed. The record stays in docs/project/.', sent].filter(Boolean).join('\n'), missing }
}

const failureText = (error: unknown) => `Narsil Mastermind: ${error instanceof Error ? error.message : String(error)}`

/**
 * The facilitator's part of session.start, which the mod's own hook calls (the
 * engine takes one unmatched hook per event): /idea, project_mode, and the
 * record tools again after a reload while the mode is on.
 */
export async function startIdea($: EngineInterface): Promise<void> {
  // Until step 10 uninstalls narsil-idea, it may hold /idea already: the rest still registers.
  await $.command
    .register({ name: 'idea', description: 'Shape a project with a proactive facilitator', argumentHint: '[project name | imagen | cerrar]' })
    .catch(() => undefined)
  await $.tool.register({ ...MODE_TOOL, isDeferred: false })
  const state = await read($, session)
  // A reload empties the module's list while the engine still lists the tools: register them again.
  if (state.isActive && state.project && registered.length === 0) {
    for (const tool of TOOLS) registered.push(await registerOne($, tool))
  }
}

/** The facilitator's section of the system prompt while its mode is on, for the mod's one prompt.compose hook. */
export async function ideaSections($: EngineInterface): Promise<PromptComposeSection[]> {
  const state = await read($, session)
  if (!state.isActive || !state.project) return []
  return [{ id: `${PLUGIN}:facilitator`, text: facilitator(state.project), scope: 'session' }]
}

// A message that opens with an idea: «tengo una idea», «Narsil, se me ocurrió una nueva idea», «traigo otra idea».
const OPENS_WITH_IDEA =
  /^(?:narsil\W+)?(?:hola\W+)?(?:(?:tengo|traigo) (?:una|otra)|se me (?:ocurrio|ha ocurrido) (?:una|otra)|quiero (?:contarte|compartirte|proponerte) (?:una|otra)) (?:nueva )?idea\b/

const plainText = (said: string) =>
  said
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^[^a-z0-9]+/, '')
    .replace(/\s+/g, ' ')

const OPENING_NOTE =
  'Narsil Mastermind: the person opens with a new idea. Turn the project facilitator mode on now: call project_mode with action "open" and a short project name you derive from the idea, in the person\'s language, then say which name you chose and go on facilitating. If the message does not say what the idea is yet, ask what it is in one question first, then open the mode with a name derived from the answer.'

/** The note that asks Claude to open the facilitator when a message opens with an idea and the mode is off. */
export async function ideaOpeningNote($: EngineInterface, prompt: string): Promise<string | undefined> {
  if (!OPENS_WITH_IDEA.test(plainText(prompt))) return undefined
  const state = await read($, session)
  return state.isActive && state.project ? undefined : OPENING_NOTE
}

export function registerIdea(on: On): void {
  on('command.run', { command: 'idea' }, async ($, e) => {
    const io = ioFor($, 'command')
    const args = e.args.trim()
    const [word = '', ...options] = args.toLowerCase().split(/\s+/)
    return serialized(async () => {
      if (CLOSE_WORDS.has(word)) {
        const closing = await closeProject(io, options.some(option => FORCE_WORDS.has(option)), !QUIET.test(options.join(' ')))
        if (closing.isClosed) return { text: closing.text }
        const name = (await io.state()).project?.name ?? ''
        void io.submit(
          `Narsil Mastermind (/idea cerrar): the person wants to close "${name}", which still needs ${closing.missing.join(' and ')}. Draft them from what is agreed, ask to save them, then close with project_mode.`,
        )
        return { text: `"${name}" still needs ${closing.missing.join(' and ')}: asking Claude to finish them. /idea cerrar forzar closes anyway.` }
      }
      if (IMAGE_WORDS.has(word)) return requestImage(io)
      return openProject(io, args)
    })
  })

  on('tool.run', { tool: toolName('project_mode') as never }, async ($, e) => {
    const io = ioFor($, 'mode')
    const input = e as unknown as Record<string, unknown>
    try {
      return await serialized(async () => {
        if (text(input.action) === 'close') {
          const closing = await closeProject(io, input.force === true, input.sendToAnduril !== false)
          return {
            result: closing.isClosed
              ? closing.text
              : `Not closed: the project still needs ${closing.missing.join(' and ')}. Draft them from what is agreed, ask the person to save them, then close again. Pass force: true only if the person insists on leaving without them.`,
          }
        }
        const done = await openProject(io, text(input.name))
        const state = await io.state()
        const message =
          state.isActive && state.project
            ? `${done.text}\nFacilitator mode is on from now on: greet briefly, say what is saved, and ask your first question.\n\n${facilitator(state.project)}`
            : (done.text ?? '')
        return { result: message }
      })
    } catch (error) {
      return { deny: failureText(error) }
    }
  })

  for (const tool of TOOLS) {
    on('tool.run', { tool: toolName(tool.name) as never }, async ($, e) => {
      const io = ioFor($, 'record')
      return serialized(async () => {
        const state = await io.state()
        const project = state.project ?? (await loadProject(io))
        if (!project) return { deny: 'No project is open here. Start one with project_mode when the person asks for it.' }
        try {
          const done = await tool.run(io, project, e as unknown as Record<string, unknown>)
          return { result: done.message }
        } catch (error) {
          return { deny: failureText(error) }
        }
      })
    })
  }
}
