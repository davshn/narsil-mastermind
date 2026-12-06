// What the window's Plan and Warnings show for this session: the task list the
// main conversation keeps with the app's update_plan tool, with who runs each
// step, and the warnings Claude keeps with set_warnings. Both live in $.state, so
// they outlive a reload, and go to the hub with the session's report.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, PromptComposeSection } from 'claude-code'

import type { WorkSession, WorkStep } from '../../types'
import { PLUGIN, toolName } from '../idea/record'
import { applyPlan, handOver } from './steps'

// The app's own tools the list follows.
export const PLAN_TOOL = 'mcp__ccd_turn__update_plan'
const WRAP_UP_TOOL = 'mcp__ccd_turn__wrap_up'
const SESSION_TOOL = 'mcp__ccd_session__start_session'
const AGENT_TOOL = 'Agent'
export const WARNINGS_TOOL_NAME = toolName('set_warnings')

export const NOTES_MAX = 10
export const NOTE_TEXT_MAX = 300

// Change the tag when WorkSession's fields change: it declines what an earlier version stored.
// The plugin and key are spelled out: the engine lists a module's state from the literals.
const work = atom({ plugin: 'narsil-mastermind', key: 'work' } as const, { steps: [], notes: [] } as WorkSession, { shape: 'work-1' })

const WARNINGS_TOOL = {
  name: 'set_warnings',
  description:
    "Narsil Mastermind: Replace the warnings the Narsil Mastermind window shows for this conversation: the problems or things to check you notice in the task at hand (a risk, a failing or skipped check, something not verified, a decision the owner should look at). Each one short line in the owner's language. An empty list clears them.",
  inputSchema: {
    type: 'object',
    properties: { warnings: { type: 'array', items: { type: 'string' }, maxItems: NOTES_MAX } },
    required: ['warnings'],
  },
}

export const WARNINGS_RULE = `NARSIL MASTERMIND: WARNINGS

The Narsil Mastermind window shows a Warnings panel for this conversation. Keep it current with the set_warnings tool: the problems or things to check you notice in the task at hand, such as a risk, a check that failed or was skipped, something you could not verify, or a decision the owner should look at. One short line each, in the owner's language. Each call replaces the whole list: call it again when one is settled, and with an empty list when none is left.`

// The list as last stored, so a report reads it without waiting on the state: a report goes out at once.
// The module's variables start over on a reload; session.start reads the state again then.
let shown: WorkSession = { steps: [], notes: [] }

export const ASK_MAX = 300
export const REPLY_MAX = 40
export const REPLIES_MAX = 2

/** The question the last wrap_up left you, and its reply buttons: the window shows them as a card. */
type NextStep = { ask: string; replies: string[] }

// Until your next message. Held here only: a reload drops the card, and a reply written in Claude still answers.
let pendingNext: NextStep | undefined

/** wrap_up's question and the buttons that are replies; the app's own actions (commit, create_pr...) are not. */
function nextStepOf(input: Record<string, unknown>): NextStep | undefined {
  const ask = typeof input.ask === 'string' ? input.ask.trim().slice(0, ASK_MAX) : ''
  if (!ask) return undefined
  const actions = Array.isArray(input.actions) ? input.actions : []
  const replies = actions
    .filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === 'object' && (a as Record<string, unknown>).action === undefined)
    .map(a => (typeof a.label === 'string' ? a.label.trim().slice(0, REPLY_MAX) : ''))
    .filter(Boolean)
    .slice(0, REPLIES_MAX)
  return { ask, replies }
}

/** Your message moves the session on: the question is answered. */
export function clearNext(): void {
  pendingNext = undefined
}

/** The fields the session's report carries for Plan and Warnings, and the question waiting for you, each left out when empty. */
export function workFields(): Record<string, unknown> {
  return {
    ...(shown.steps.length > 0 ? { steps: shown.steps } : {}),
    ...(shown.notes.length > 0 ? { notes: shown.notes } : {}),
    ...(pendingNext ? { next: pendingNext } : {}),
  }
}

/** The section every conversation gets, for the mod's one prompt.compose hook. */
export function workSections(): PromptComposeSection[] {
  return [{ id: `${PLUGIN}:warnings`, text: WARNINGS_RULE, scope: 'session' }]
}

/** set_warnings, listed in every session at session.start. */
export async function startWork($: EngineInterface): Promise<void> {
  shown = await read($, work)
  await $.tool.register({ ...WARNINGS_TOOL, isDeferred: false })
}

async function setSteps($: EngineInterface, change: (steps: WorkStep[]) => WorkStep[]): Promise<void> {
  shown = { ...shown, steps: change(shown.steps) }
  await update($, work, () => shown)
}

/**
 * Follows one tool call of the main conversation, before it runs: update_plan changes the list, and a session or a
 * subagent started takes over the step in progress. Says whether the list changed, for the caller to report it.
 */
export async function followCall($: EngineInterface, e: Record<string, unknown>): Promise<boolean> {
  // A subagent's own calls are its business: the list is the main conversation's.
  if (e.agentId !== undefined) return false
  if (e.tool === PLAN_TOOL) await setSteps($, steps => applyPlan(steps, e))
  else if (e.tool === AGENT_TOOL) await setSteps($, steps => handOver(steps, 'subagent', e.description))
  else if (e.tool === SESSION_TOOL) await setSteps($, steps => handOver(steps, 'session', e.title))
  else if (e.tool === WRAP_UP_TOOL) pendingNext = nextStepOf(e)
  else return false
  return true
}

/** set_warnings: stores the new list and says what the window shows; the mod's tool.run hook reports it at once. */
export async function setWarnings($: EngineInterface, e: Record<string, unknown>): Promise<{ result: string } | { deny: string }> {
  const warnings = e.warnings
  if (!Array.isArray(warnings) || !warnings.every(w => typeof w === 'string')) return { deny: 'warnings is a list of short texts' }
  const notes = warnings
    .map(w => w.trim().slice(0, NOTE_TEXT_MAX))
    .filter(Boolean)
    .slice(0, NOTES_MAX)
  shown = { ...shown, notes }
  await update($, work, () => shown)
  return { result: notes.length === 0 ? 'No warnings shown now.' : `${notes.length} warning${notes.length === 1 ? '' : 's'} shown in the Narsil Mastermind window.` }
}
