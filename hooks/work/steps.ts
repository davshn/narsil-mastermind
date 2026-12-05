// The conversation's task list as the window's Plan shows it: the steps Claude
// sets with the app's update_plan tool (items, then advance, or done and start),
// and who runs each one. Pure: register.ts keeps the list and reports it.
import type { StepRunner, StepStatus, WorkStep } from '../../types'

// update_plan takes up to 12 steps; a step's text is a short phrase.
export const STEPS_MAX = 12
export const STEP_TEXT_MAX = 200
const STATUSES: readonly string[] = ['pending', 'in_progress', 'completed']
const BY_MAX = 100

const textOf = (value: unknown, max: number) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined)
const positions = (value: unknown) => (Array.isArray(value) ? value.filter((n): n is number => Number.isInteger(n)) : [])

function step(text: string, status: StepStatus, runner: StepRunner, by?: string): WorkStep {
  return { text, status, runner, ...(by ? { by } : {}) }
}

/**
 * The list after one update_plan call. A new list (`items`) replaces it, and a step it still holds by its text
 * keeps who ran it, unless the item names the session it was given to; then `done`, `start` and `advance` move it.
 */
export function applyPlan(steps: readonly WorkStep[], input: Record<string, unknown>): WorkStep[] {
  let next = [...steps]
  if (Array.isArray(input.items)) {
    const before = new Map(steps.map(s => [s.text, s]))
    next = []
    for (const item of input.items.slice(0, STEPS_MAX)) {
      if (!item || typeof item !== 'object') continue
      const raw = item as Record<string, unknown>
      const text = textOf(raw.content, STEP_TEXT_MAX)
      if (!text) continue
      const status = (STATUSES.includes(raw.status as string) ? raw.status : 'pending') as StepStatus
      const session = textOf(raw.session, BY_MAX)
      const kept = before.get(text)
      next.push(session ? step(text, status, 'session', session) : step(text, status, kept?.runner ?? 'main', kept?.by))
    }
  }
  const set = (position: number, status: StepStatus) => {
    const at = next[position - 1]
    if (at) next[position - 1] = { ...at, status }
  }
  for (const position of positions(input.done)) set(position, 'completed')
  if (Number.isInteger(input.start)) set(input.start as number, 'in_progress')
  if (input.advance === true) {
    const running = next.findIndex(s => s.status === 'in_progress')
    if (running >= 0) next[running] = { ...next[running]!, status: 'completed' }
    const waiting = next.findIndex((s, i) => i > running && s.status === 'pending')
    if (waiting >= 0) next[waiting] = { ...next[waiting]!, status: 'in_progress' }
  }
  return next
}

/** The step in progress handed to a session or a subagent the main conversation just started. */
export function handOver(steps: readonly WorkStep[], runner: StepRunner, by: unknown): WorkStep[] {
  const running = steps.findIndex(s => s.status === 'in_progress')
  if (running < 0) return [...steps]
  const next = [...steps]
  next[running] = step(next[running]!.text, next[running]!.status, runner, textOf(by, BY_MAX))
  return next
}
