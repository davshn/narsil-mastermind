// The Narsil Mastermind window, from the mod: whether it is open, starting it,
// and asking it to show this conversation, as idea and orchestrator mode do
// when they open.
import type { EngineInterface } from 'claude-code'

import { ensureHub, hubFetch } from './hub'

const SESSION_ID = /^local_[A-Za-z0-9-]{1,64}$/

// Where the window is after showWindow: open already, starting, or neither (no Electron, not Windows).
export type Shown = 'open' | 'opening' | 'closed'

/** This conversation's id in the desktop app, which the hub and the window know it by; '' outside it. */
export async function hostSessionId($: EngineInterface): Promise<string> {
  const host = (await $.env.get('CLAUDE_CODE_HOST_SESSION_ID').catch(() => undefined)) ?? ''
  return SESSION_ID.test(host) ? host : ''
}

export async function isWindowOpen($: EngineInterface): Promise<boolean> {
  const reply = await hubFetch($, '/window')
  try {
    return reply.ok && JSON.parse(reply.text)?.open === true
  } catch {
    return false
  }
}

// The window, started detached behind PowerShell as the hub is (a child of
// $.process.spawn dies with the mod), from the Electron installed beside the mod.
export async function openWindow($: EngineInterface): Promise<boolean> {
  if ((await $.env.get('OS')) !== 'Windows_NT') return false
  const root = $.plugin.root.replace(/\//g, '\\')
  const electron = `${root}\\app\\node_modules\\electron\\dist\\electron.exe`
  if (!(await $.fs.exists(electron))) return false
  const script = "Start-Process -FilePath $env:MASTERMIND_ELECTRON -ArgumentList ('\"' + $env:MASTERMIND_APP + '\"')"
  const ran = await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
    env: { MASTERMIND_ELECTRON: electron, MASTERMIND_APP: `${root}\\app` },
    timeoutMs: 15_000,
  })
  return ran.exitCode === 0
}

/**
 * Asks the window to show this conversation (the hub keeps the ask for it), then starts the window if it is closed:
 * an open window comes to the front on it, a new one opens on it.
 */
export async function showWindow($: EngineInterface): Promise<Shown> {
  const sessionId = await hostSessionId($)
  if (sessionId && (await ensureHub($).catch(() => false))) {
    await hubFetch($, '/focus', { method: 'POST', body: { sessionId } })
  }
  if (await isWindowOpen($)) return 'open'
  return (await openWindow($).catch(() => false)) ? 'opening' : 'closed'
}
