import type { EngineInterface } from 'claude-code'
import { hubFetch } from './hub'

export const ARCHIVE_TOOL = 'mcp__ccd_session_mgmt__archive_session'
export const ARCHIVE_REASON = 'Quitada desde Narsil Mastermind'
const SESSION_ID = /^local_[A-Za-z0-9-]{1,64}$/

let isArchiving = false

/**
 * The sessions the window asked to archive in the Claude app, taken from the hub: this session's own at once, another's
 * once its own mod has not taken it. The app's tool archives each without a turn of the model, asking the owner first
 * unless the permission mode does not; this session goes last, since archiving it ends the session.
 */
export async function takeArchives($: EngineInterface, sessionId: string): Promise<void> {
  if (!sessionId || isArchiving) return
  isArchiving = true
  try {
    const reply = await hubFetch($, `/archives?session=${sessionId}`)
    const taken: unknown = reply.ok ? JSON.parse(reply.text) : []
    if (!Array.isArray(taken)) return
    const targets = taken
      .map(entry => (entry && typeof entry === 'object' ? (entry as { sessionId?: unknown }).sessionId : undefined))
      .filter((target): target is string => typeof target === 'string' && SESSION_ID.test(target))
    const ordered = [...targets.filter(target => target !== sessionId), ...targets.filter(target => target === sessionId)]
    for (const target of ordered) {
      const input = { tool: ARCHIVE_TOOL, session_id: target === sessionId ? 'self' : target, reason: ARCHIVE_REASON }
      await $.tool.call(input as never).catch(() => undefined)
    }
  } finally {
    isArchiving = false
  }
}
