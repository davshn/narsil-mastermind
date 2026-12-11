// The window's Ideas: what Claude proposes with propose_idea waits there for the
// owner, who approves it (it then goes to Anduril's Pendientes under the
// project) or discards it; and the project's open tasks in Anduril. Proposals
// live in $.state, so they outlive a reload; the window's decisions reach the
// mod through the hub, and the mod alone talks to Anduril, through its MCP tools.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Proposal, ProposalsSession } from '../../types'
import { hubFetch } from '../hub'
import { toolName } from '../idea/record'

export const PROPOSE_TOOL_NAME = toolName('propose_idea')
const SAVE_TOOL = 'mcp__anduril__save_task'
const LIST_TOOL = 'mcp__anduril__list_tasks'

export const PROPOSALS_MAX = 20
const NAME_MAX = 120
const DESCRIPTION_MAX = 1000
const ERROR_MAX = 200
// A folder's name in E:\\Proyectos.
const PROJECT = /^[A-Za-z0-9._ -]{1,80}$/
const TASKS_MAX = 30

/** An open task of the project in Anduril, as Ideas lists it. */
export type AndurilTask = { name: string; description: string; status: string }

// Change the tag when ProposalsSession's fields change: it declines what an earlier version stored.
// The plugin and key are spelled out: the engine lists a module's state from the literals.
const held = atom({ plugin: 'narsil-mastermind', key: 'proposals' } as const, { proposals: [] } as ProposalsSession, { shape: 'proposals-1' })

const PROPOSE_TOOL = {
  name: 'propose_idea',
  description:
    "Narsil Mastermind: Propose an idea, a correction or a follow-up you noticed outside the task at hand. It waits in the Ideas panel of the Narsil Mastermind window: the owner approves it there, which saves it to Anduril's Pendientes under this conversation's project, or discards it. name is a short imperative and description says the context and where it applies, both in Spanish; project is the folder's name in E:\\Proyectos, only for an idea about another repository.",
  inputSchema: {
    type: 'object',
    properties: { name: { type: 'string' }, description: { type: 'string' }, project: { type: 'string' } },
    required: ['name', 'description'],
  },
}

let shown: Proposal[] = []
let tasks: { tasks: AndurilTask[] } | { isDown: true } | undefined
let isReadingTasks = false
let isDeciding = false
let made = 0

/** The project Anduril files a folder's ideas under: its repository's folder name, also from one of its worktrees. */
export function projectName(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean)
  const claude = parts.lastIndexOf('.claude')
  if (claude > 0 && parts[claude + 1] === 'worktrees') return parts[claude - 1] ?? ''
  const parent = parts[parts.length - 2] ?? ''
  if (parent.length > '-worktrees'.length && parent.endsWith('-worktrees')) return parent.slice(0, -'-worktrees'.length)
  return parts[parts.length - 1] ?? ''
}

/** The text a tool call answered with: core's joined text, or the hook's own result. */
function answerText(done: Record<string, unknown>): string {
  if (typeof done.text === 'string') return done.text
  const { result } = done
  if (typeof result === 'string') return result
  const blocks = Array.isArray(result) ? result : result && typeof result === 'object' && Array.isArray((result as { content?: unknown }).content) ? (result as { content: unknown[] }).content : []
  return blocks.map(block => (block && typeof block === 'object' && typeof (block as { text?: unknown }).text === 'string' ? (block as { text: string }).text : '')).join('')
}

/** Anduril's list_tasks answer: the open tasks of the project, its name matched without case. */
export function projectTasks(text: string, project: string): AndurilTask[] | undefined {
  let list: unknown
  try {
    list = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!Array.isArray(list)) return undefined
  const wanted = project.toLowerCase()
  return list
    .filter((task): task is Record<string, unknown> => Boolean(task) && typeof task === 'object')
    .filter(task => typeof task.project === 'string' && task.project.toLowerCase() === wanted && task.status !== 'done' && typeof task.name === 'string')
    .map(task => ({
      name: String(task.name).slice(0, NAME_MAX),
      description: typeof task.description === 'string' ? task.description.slice(0, DESCRIPTION_MAX) : '',
      status: typeof task.status === 'string' ? task.status.slice(0, 20) : 'todo',
    }))
    .slice(0, TASKS_MAX)
}

/** Whether an idea waits for the owner, so the window's decisions are worth asking for. */
export const hasProposals = (): boolean => shown.length > 0

/** The fields the session's report carries for Ideas, each left out when there is nothing to say. */
export function proposalFields(): Record<string, unknown> {
  return {
    ...(shown.length > 0 ? { proposals: shown } : {}),
    ...(tasks ? { anduril: tasks } : {}),
  }
}

/** propose_idea, listed in every session at session.start; what this module holds starts over. */
export async function startProposals($: EngineInterface): Promise<void> {
  tasks = undefined
  isReadingTasks = isDeciding = false
  shown = (await read($, held)).proposals
  await $.tool.register({ ...PROPOSE_TOOL, isDeferred: false })
}

async function store($: EngineInterface, next: Proposal[]): Promise<void> {
  shown = next
  await update($, held, () => ({ proposals: shown }))
}

async function newId($: EngineInterface): Promise<string> {
  made++
  return `i${(await $.clock.now()).toString(36)}-${made}`
}

/** propose_idea: holds the idea for the owner; the mod's tool.run hook reports it at once. */
export async function proposeIdea($: EngineInterface, e: Record<string, unknown>): Promise<{ result: string } | { deny: string }> {
  const name = typeof e.name === 'string' ? e.name.trim().slice(0, NAME_MAX) : ''
  if (!name) return { deny: 'name is a short imperative, and it is empty' }
  const description = typeof e.description === 'string' ? e.description.trim().slice(0, DESCRIPTION_MAX) : ''
  const project = typeof e.project === 'string' ? e.project.trim() : ''
  if (project && !PROJECT.test(project)) return { deny: "project is a folder's name in E:\\Proyectos" }
  if (shown.length >= PROPOSALS_MAX) return { deny: `${PROPOSALS_MAX} ideas already wait for the owner in the window: put this one under IDEAS in your report.` }
  await store($, [...shown, { id: await newId($), name, description, ...(project ? { project } : {}) }])
  return { result: 'Proposed in the Narsil Mastermind window: the owner approves it there, which saves it to Anduril, or discards it.' }
}

/** The project's open tasks in Anduril, read with the repository and again after an approval. */
export async function readTasks($: EngineInterface, project: string): Promise<void> {
  if (isReadingTasks || !project) return
  isReadingTasks = true
  try {
    const done = (await $.tool.call({ tool: LIST_TOOL } as never)) as Record<string, unknown>
    const read = 'deny' in done && done.deny ? undefined : projectTasks(answerText(done), project)
    tasks = read ? { tasks: read } : { isDown: true }
  } catch {
    tasks = { isDown: true }
  } finally {
    isReadingTasks = false
  }
}

/** The owner's decisions from the window: an approved idea is saved to Anduril, a discarded one dropped. Says whether any applied. */
export async function applyDecisions($: EngineInterface, sessionId: string, project: string): Promise<boolean> {
  if (!sessionId || isDeciding || !hasProposals()) return false
  isDeciding = true
  try {
    const reply = await hubFetch($, `/sessions/${sessionId}/decisions`)
    const said: unknown = reply.ok && reply.text ? JSON.parse(reply.text) : []
    if (!Array.isArray(said) || said.length === 0) return false
    let next = shown
    let isApproved = false
    for (const decision of said) {
      if (!decision || typeof decision !== 'object') continue
      const { id, approve } = decision as { id?: unknown; approve?: unknown }
      const idea = next.find(p => p.id === id)
      if (!idea || typeof approve !== 'boolean') continue
      if (!approve) {
        next = next.filter(p => p !== idea)
        continue
      }
      const failure = await save($, idea, project)
      if (failure === undefined) {
        next = next.filter(p => p !== idea)
        isApproved = true
      } else {
        // A new id brings it back in the window, which hid it once decided.
        const kept: Proposal = { ...idea, id: await newId($), error: failure.slice(0, ERROR_MAX) }
        next = next.map(p => (p === idea ? kept : p))
      }
    }
    await store($, next)
    if (isApproved) await readTasks($, project)
    return true
  } catch {
    return false
  } finally {
    isDeciding = false
  }
}

// Undefined once saved; otherwise why Anduril did not take it.
async function save($: EngineInterface, idea: Proposal, folder: string): Promise<string | undefined> {
  const project = idea.project ?? folder
  if (!project) return 'no project folder to file it under'
  try {
    const done = (await $.tool.call({ tool: SAVE_TOOL, name: idea.name, description: idea.description, project } as never)) as Record<string, unknown>
    return 'deny' in done && typeof done.deny === 'string' && done.deny ? done.deny : undefined
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}
