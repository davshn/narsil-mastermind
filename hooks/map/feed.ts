// What the mind map hears in this session, sent to the hub as the board's own
// operations (begin, finish, background, settle...), for the window to apply.
// Ported from narsil-check's hooks/map/hooks.ts and board.ts, themselves from
// lot-map (https://github.com/alexeyw/lot-map, MIT, Copyright (c) 2026 Aleksei
// Volodin). The classification runs here, so a command, a file's contents, a
// pattern or a query never leaves the session: only stations and short labels.
// Nothing here waits on the hub or alters an input, a result or a decision.
import type { EngineInterface } from 'claude-code'

import { hubFetch } from '../hub'
import { classify, clean, shortModel } from './classify'
import { SETUP } from './stations'
import type { StationId } from './types'
import { WORDS as t } from './words'

type Status = 'run' | 'ok' | 'err' | 'block'
export type MapOp = Record<string, unknown> & { kind: string }

// Operations waiting to reach the hub, sent one at a time so they arrive in
// order: a quick tool's finish never lands before its begin.
const PENDING_MAX = 200
const pending: MapOp[] = []
let isDraining = false
let target = ''
// Calls a settings hook refused, so the tool's own entry reads as blocked.
const REFUSALS_KEPT = 64
const refused = new Set<string>()
// The model the main loop last ran on: a change shows as a moment on the map.
let lastModel: string | undefined

async function drain($: EngineInterface): Promise<void> {
  isDraining = true
  try {
    for (let op = pending.shift(); op !== undefined; op = pending.shift()) {
      if (target) await hubFetch($, `/sessions/${target}/events`, { method: 'POST', body: op })
    }
  } finally {
    isDraining = false
  }
}

function post($: EngineInterface, op: MapOp): void {
  if (!target) return
  pending.push(op)
  if (pending.length > PENDING_MAX) pending.shift()
  if (!isDraining) void drain($).catch(() => undefined)
}

const newId = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

type Start = {
  station: StationId
  label: string
  from?: 'core' | 'agents' | 'inbound'
  status?: Status
  agentId?: string
  mark?: 'switch' | 'done'
  uncounted?: boolean
  tool?: string
  model?: string
  step?: number
}

/** A new entry on the board; its id, for the finish. */
function begin($: EngineInterface, start: Start): string {
  const id = newId()
  post($, { kind: 'begin', id, ...start, label: clean(start.label), from: start.from ?? 'core' })
  return id
}

function finish($: EngineInterface, id: string | undefined, status: Status, context?: number): void {
  if (id === undefined) return
  post($, { kind: 'finish', id, status, ...(context === undefined ? {} : { context }) })
}

function keepNewest(set: Set<string>, max: number): void {
  for (const key of set) {
    if (set.size <= max) break
    set.delete(key)
  }
}

/** The id of the background task a tool's answer started, if it started one. */
export function taskOf(result: unknown): string | undefined {
  if (typeof result !== 'object' || result === null) return undefined
  const r = result as Record<string, unknown>
  const id = (v: unknown): string | undefined => (typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : undefined)
  if (r.status === 'async_launched' || r.status === 'remote_launched') return id(r.agentId) ?? id(r.taskId)
  return id(r.backgroundTaskId) ?? (typeof r.timeoutMs === 'number' ? id(r.taskId) : undefined)
}

/** A background task's notification, read for its id and how it ended, nothing else. */
export function taskNotice(text: string): { id: string; status?: Status } | undefined {
  if (!text.trimStart().startsWith('<task-notification>')) return undefined
  const id = /<task-id>([\w-]{1,64})<\/task-id>/.exec(text)?.[1]
  if (id === undefined) return undefined
  const word = /<status>(\w+)<\/status>/.exec(text)?.[1]
  if (word === undefined) return { id }
  return { id, status: word === 'failed' ? 'err' : 'ok' }
}

async function contextOf($: EngineInterface): Promise<number | undefined> {
  try {
    const percent = (await $.session.usage()).context?.percent
    return typeof percent === 'number' ? percent : undefined
  } catch {
    return undefined
  }
}

/** A new session (or a reload of this one): the window starts its board over. */
export function feedReset($: EngineInterface, sessionId: string): void {
  target = sessionId
  pending.length = 0
  refused.clear()
  lastModel = undefined
  post($, { kind: 'reset' })
}

/** A tool call starts; its entry's id, for feedToolEnd. */
export function feedToolStart($: EngineInterface, e: { tool: string; agentId?: string }): string | undefined {
  try {
    const seen = classify(e.tool, e as unknown as Record<string, unknown>, SETUP)
    const who = e.agentId === undefined ? { from: 'core' as const } : { from: 'agents' as const, agentId: e.agentId }
    return begin($, { ...seen, ...who, tool: e.tool })
  } catch {
    return undefined
  }
}

/** The call answered (or threw): its entry closes, or stays open under a background task. */
export function feedToolEnd(
  $: EngineInterface,
  id: string | undefined,
  e: { tool_use_id?: string },
  ran: { deny?: string; isError?: boolean; result?: unknown } | 'threw',
): void {
  if (ran === 'threw') return finish($, id, 'err')
  const wasRefused = ran.deny !== undefined || (e.tool_use_id !== undefined && refused.delete(e.tool_use_id))
  const task = wasRefused || ran.isError === true ? undefined : taskOf(ran.result)
  if (task !== undefined && id !== undefined) post($, { kind: 'background', id, task })
  else finish($, id, wasRefused ? 'block' : ran.isError === true ? 'err' : 'ok')
}

export function feedTurnStart($: EngineInterface, e: { text: string; agentId?: string }): void {
  const notice = e.agentId === undefined ? taskNotice(e.text) : undefined
  if (notice !== undefined) {
    // A background task reporting back is no message of the person's.
    if (notice.status !== undefined) post($, { kind: 'settle', task: notice.id, status: notice.status })
  } else if (e.agentId === undefined && e.text !== '') {
    // A new message clears what went wrong on the way to the last answer.
    post($, { kind: 'clear-faults' })
    begin($, { station: 'you', label: t.newMessage, from: 'inbound', status: 'ok' })
  }
}

export function feedTurnComplete($: EngineInterface, e: { isAborted: boolean; agentId?: string }): void {
  if (e.agentId !== undefined) {
    // A subagent's loop is over: it leaves the agents station.
    post($, { kind: 'agent-done', agentId: e.agentId })
    return
  }
  begin($, {
    station: 'you',
    label: e.isAborted ? t.turnAborted : t.answerReady,
    status: e.isAborted ? 'err' : 'ok',
    ...(e.isAborted ? {} : { mark: 'done' as const }),
  })
  // Calls that never reported back close; background tasks an hour old too.
  post($, { kind: 'turn-end' })
}

/** One model step starts: its entry, and on the main loop a model switch if there was one. */
export function feedStepStart($: EngineInterface, e: { model: string; index: number; agentId?: string }): { id: string; isMain: boolean } {
  const isMain = e.agentId === undefined
  if (isMain && lastModel !== e.model) {
    const before = lastModel
    lastModel = e.model
    if (before !== undefined) {
      begin($, { station: 'model', label: `${shortModel(before)} → ${shortModel(e.model)}`, status: 'ok', mark: 'switch', uncounted: true })
    }
  }
  const label = `${shortModel(e.model)} · ${t.step(e.index + 1)}${isMain ? '' : ` · ${t.subagent}`}`
  const id = isMain
    ? begin($, { station: 'model', label, from: 'core', model: e.model, step: e.index + 1 })
    : begin($, { station: 'model', label, from: 'agents', ...(e.agentId === undefined ? {} : { agentId: e.agentId }) })
  return { id, isMain }
}

export async function feedStepEnd($: EngineInterface, step: { id: string; isMain: boolean }): Promise<void> {
  finish($, step.id, 'ok', step.isMain ? await contextOf($) : undefined)
}

/** A settings hook decided on a call: a refusal, an ask, or a check that took a moment. */
export function feedPreToolUse(
  $: EngineInterface,
  e: { tool: string; tool_use_id?: string },
  decided: { deny?: unknown; ask?: unknown },
  tookMs: number,
): void {
  if (decided.deny !== undefined) {
    if (e.tool_use_id !== undefined) {
      refused.add(e.tool_use_id)
      keepNewest(refused, REFUSALS_KEPT)
    }
    // The refusal's words stay back: they may repeat the whole command.
    begin($, { station: 'hooks', label: t.stopped(e.tool), status: 'block' })
  } else if (decided.ask !== undefined) {
    begin($, { station: 'hooks', label: t.askedPermission(e.tool), status: 'ok' })
  } else if (tookMs >= 400) {
    begin($, { station: 'hooks', label: t.checkBefore(e.tool), status: 'ok' })
  }
}

/** A notification delivered into a running turn starts no turn of its own. */
export function feedPromptSubmit($: EngineInterface, e: { text: string; origin?: { kind: string } }): void {
  if (e.origin?.kind !== 'task-notification') return
  const notice = taskNotice(e.text)
  if (notice?.status !== undefined) post($, { kind: 'settle', task: notice.id, status: notice.status })
}

/** What a settings hook added to the context: shown as the hook acting, never as its text. */
export function feedContextAdded($: EngineInterface, context: readonly string[] | undefined, when: 'message' | 'start'): void {
  if ((context ?? []).join('\n').trim() === '') return
  begin($, { station: 'hooks', label: t.addedContext(when === 'message' ? t.toMessage : t.atStart), status: 'ok' })
}

/** A typed slash command's skill (one the model called is already its tool call). */
export function feedSkill($: EngineInterface, skill: string): void {
  post($, { kind: 'skill', label: clean(skill) })
}

export function feedCompactStart($: EngineInterface): string {
  return begin($, { station: 'model', label: t.compacting })
}

export async function feedCompactEnd($: EngineInterface, id: string): Promise<void> {
  finish($, id, 'ok', await contextOf($))
}
