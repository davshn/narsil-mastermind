import type { EngineInterface, Register } from 'claude-code'
import { HUB_PORT, ensureHub, hubFetch, isHubUp } from './hub'
import { toolLabel } from './label'

type Status = 'error' | 'waiting' | 'working' | 'done' | 'idle'

const SESSION_ID = /^local_[A-Za-z0-9-]{1,64}$/
const BEAT_MS = 5000

// This session as the hub knows it, set at session.start. The module's own
// variables start over on a hot reload, and session.start runs again then.
let sessionId = ''
let cwd = ''
// What the last turn came to; shown while no turn runs.
let outcome: Status = 'idle'
let isTurnRunning = false
// Permissions and questions this session is waiting on, by voice or click.
let openAsks = 0

function status(): Status {
  if (openAsks > 0) return 'waiting'
  return isTurnRunning ? 'working' : outcome
}

async function report($: EngineInterface): Promise<void> {
  if (!sessionId) return
  const title = cwd.split(/[\\/]/).filter(Boolean).pop() ?? ''
  const body = { sessionId, cwd, title, status: status() }
  const sent = await hubFetch($, '/sessions', { method: 'POST', body })
  if (sent.ok) return
  // The hub went away (idle, closed, a restart): start it and say it again.
  if (await ensureHub($)) await hubFetch($, '/sessions', { method: 'POST', body })
}

async function hostSessionId($: EngineInterface): Promise<string> {
  const host = (await $.env.get('CLAUDE_CODE_HOST_SESSION_ID').catch(() => undefined)) ?? ''
  return SESSION_ID.test(host) ? host : ''
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'mastermind',
      description: 'Narsil Mastermind: voice, sessions and projects from one window',
    })
    sessionId = await hostSessionId($)
    cwd = e.cwd
    outcome = 'idle'
    isTurnRunning = false
    openAsks = 0
    // Off the start, so a hub that has to be started does not hold the session up.
    $.clock.after(0, () => report($).catch(() => undefined))
    $.clock.every(BEAT_MS, () => report($).catch(() => undefined))
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    isTurnRunning = true
    void report($).catch(() => undefined)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    // A subagent's turn ends inside the session's own.
    if (e.agentId !== undefined) return next(e)
    isTurnRunning = false
    outcome = e.reason === 'answer' ? 'done' : e.reason === 'aborted' ? 'idle' : 'error'
    void report($).catch(() => undefined)
    return next(e)
  })

  // Every call, the subagents' too, as one work-map event. Sent without
  // waiting: the map never holds a tool up, and a hub that is down misses it.
  on('tool.call', async ($, e, next) => {
    if (sessionId) {
      const body = { kind: 'tool', tool: e.tool, label: toolLabel(e as Readonly<Record<string, unknown>>) }
      void hubFetch($, `/sessions/${sessionId}/events`, { method: 'POST', body })
    }
    return next(e)
  })

  on('command.run', { command: 'mastermind' }, async $ => {
    const isUp = await isHubUp($)
    return {
      text: isUp
        ? `Narsil Mastermind: the hub is up at 127.0.0.1:${HUB_PORT}.`
        : 'Narsil Mastermind: the hub is down; it starts again at the next beat.',
    }
  })
}
