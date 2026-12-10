// The orchestrator, with its rules (narsil-boss's, which it replaces): /orquestar and orchestrator_mode
// turn the mode on in any session, its system prompt then carries the rules and
// both templates, and a session whose first prompt is a brief gets the working
// agreement. The mode lives in $.state, so it outlives a reload.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, PromptComposeSection, Register } from 'claude-code'

import type { BossSession } from '../../types'
import { PLUGIN, toolName } from '../idea/record'
import { showWindow } from '../window'
import { BRIEF_MARK, DIRECT_SESSION, ORCHESTRATOR, PROJECT_SESSION, usageText } from './rules'
import type { Limit } from './rules'

type On = Parameters<Register>[0]

const OFF_WORDS = new Set(['salir', 'cerrar', 'off', 'close'])
const ON_WORDS = new Set(['', 'abrir', 'on', 'open'])

// Change the tag when BossSession's fields change: it declines what an earlier version stored.
// The plugin and key are spelled out: the engine lists a module's state from the literals.
const session = atom({ plugin: 'narsil-mastermind', key: 'boss' } as const, { isOrchestrator: false, isProjectSession: false } as BossSession, {
  shape: 'boss-1',
})

// Always listed, so the mode can be asked for in plain words, typed or dictated.
const MODE_TOOL = {
  name: 'orchestrator_mode',
  description:
    'Narsil Mastermind: Turn the orchestrator mode on or off in this session. Call it when the person asks in their own words to make this conversation the orchestrator (for example "abre la orquestadora", "orquesta desde aquí", "modo orquestador") or to leave that mode. action "open" turns it on: this session then follows the orchestrator rules: it does the work itself and starts subagents only when needed, never other conversations; action "close" turns it off.',
  inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['open', 'close'] } }, required: ['action'] },
}

// Listed once the mode is on: the spending brake reads it.
const USAGE_TOOL = {
  name: 'plan_usage',
  description:
    "Narsil Mastermind: The plan's usage limits (5-hour and weekly) as the engine last read them: how much of each is used, when it resets, and whether the spending brake applies. Check it on every report and before starting a session.",
  inputSchema: { type: 'object', properties: {} },
  isReadOnly: true as const,
}

// Whether plan_usage is listed. The engine keeps a registered tool until the
// session ends (it answers outside the mode with a refusal); a reload empties
// this, and session.start lists it again while the mode is on.
let isUsageListed = false

async function listUsageTool($: EngineInterface): Promise<void> {
  if (isUsageListed) return
  await $.tool.register({ ...USAGE_TOOL, isDeferred: false })
  isUsageListed = true
}

async function openMode($: EngineInterface): Promise<boolean> {
  const was = (await read($, session)).isOrchestrator
  await update($, session, () => ({ isOrchestrator: true, isProjectSession: false }))
  await listUsageTool($)
  return !was
}

// The line the opening adds: the window comes to this conversation, or opens on it.
async function windowLine($: EngineInterface): Promise<string> {
  const shown = await showWindow($).catch(() => 'closed' as const)
  if (shown === 'open') return '\nThe Narsil Mastermind window shows this conversation.'
  if (shown === 'opening') return '\nOpening the Narsil Mastermind window on this conversation.'
  return ''
}

async function closeMode($: EngineInterface): Promise<boolean> {
  const was = (await read($, session)).isOrchestrator
  await update($, session, state => ({ ...state, isOrchestrator: false }))
  return was
}

/** The plan's limits as the engine last read them; none off a subscription. */
export async function planLimits($: EngineInterface): Promise<Limit[]> {
  const usage = await $.session.usage()
  return usage.rateLimits.map(limit => ({ kind: limit.kind, percentUsed: limit.percentUsed, ...(limit.resetsAt ? { resetsAt: limit.resetsAt } : {}) }))
}

const REPORT_STATUS = /^\s*STATUS:\s*(plan|working|needs-decision|blocked|done)\b/m

/** The status a report starts with (the report format's first line), in the first ~400 characters the orchestrator reads. */
export function reportStatus(answer: string): string | undefined {
  return REPORT_STATUS.exec(answer.slice(0, 400))?.[1]
}

export async function isOrchestrator($: EngineInterface): Promise<boolean> {
  return (await read($, session)).isOrchestrator
}

/**
 * A prompt that is a brief makes this a project session, which then gets the
 * working agreement. The mod's own turn.start calls it (one unmatched hook per event).
 */
export async function noteBrief($: EngineInterface, text: string): Promise<void> {
  if (!text.trimStart().startsWith(BRIEF_MARK)) return
  const state = await read($, session)
  if (state.isOrchestrator || state.isProjectSession) return
  await update($, session, current => ({ ...current, isProjectSession: true }))
}

/** The sections this module adds to the system prompt, for the mod's one prompt.compose hook. */
export async function bossSections($: EngineInterface): Promise<PromptComposeSection[]> {
  const state = await read($, session)
  if (state.isOrchestrator) return [{ id: `${PLUGIN}:orchestrator`, text: ORCHESTRATOR, scope: 'session' }]
  if (state.isProjectSession) return [{ id: `${PLUGIN}:working-agreement`, text: PROJECT_SESSION, scope: 'session' }]
  // Any other conversation is one the owner opened: the same agreement, approved in the conversation itself.
  return [{ id: `${PLUGIN}:working-agreement`, text: DIRECT_SESSION, scope: 'session' }]
}

/** The orchestrator's part of session.start: /orquestar, orchestrator_mode, and plan_usage again after a reload. */
export async function startBoss($: EngineInterface): Promise<void> {
  await $.command
    .register({ name: 'orquestar', description: 'Make this conversation the orchestrator, with its rules', argumentHint: '[salir]' })
    .catch(() => undefined)
  await $.tool.register({ ...MODE_TOOL, isDeferred: false })
  if ((await read($, session)).isOrchestrator) await listUsageTool($)
}

export function registerBoss(on: On): void {
  on('command.run', { command: 'orquestar' }, async ($, e) => {
    const word = e.args.trim().toLowerCase()
    if (OFF_WORDS.has(word)) {
      return { text: (await closeMode($)) ? 'Orchestrator mode is off in this session.' : 'Orchestrator mode is not on in this session.' }
    }
    if (!ON_WORDS.has(word)) return { text: '/orquestar turns the orchestrator mode on; /orquestar salir turns it off.' }
    const opened = await openMode($)
    const shown = await windowLine($)
    return {
      text: opened
        ? `Orchestrator mode is on: from the next message Claude follows the orchestrator rules here. /orquestar salir leaves it.${shown}`
        : `Orchestrator mode is already on in this session.${shown}`,
    }
  })

  on('tool.run', { tool: toolName('orchestrator_mode') as never }, async ($, e) => {
    const action = (e as unknown as { action?: unknown }).action
    if (action === 'close') {
      return { result: (await closeMode($)) ? 'Orchestrator mode is off in this session.' : 'Orchestrator mode was not on in this session.' }
    }
    if (action !== 'open') return { deny: 'action is open or close' }
    await openMode($)
    return { result: `Orchestrator mode is on from now on: follow these rules.${await windowLine($)}\n\n${ORCHESTRATOR}` }
  })

  on('tool.run', { tool: toolName('plan_usage') as never }, async $ => {
    if (!(await isOrchestrator($))) return { deny: 'plan_usage is for the orchestrator; turn its mode on with orchestrator_mode.' }
    return { result: usageText(await planLimits($)) }
  })
}
