// Whether Remote Control and Auto-fix are on for a conversation, read from the record the Claude app keeps of it
// (<data folder>/claude-code-sessions/<account>/<organization>/<session id>.json). The record is the app's own and
// undocumented: only two facts leave it, and a record that is missing, unreadable or of another shape reads as unknown,
// never as off. Nothing here writes.
'use strict'

const path = require('node:path')

const SESSION_ID = /^local_[A-Za-z0-9-]{1,64}$/
const SESSIONS = 'claude-code-sessions'

/** The folders the Claude app keeps its data in: its own data folder, and the older place under AppData\Roaming. */
function dataRoots(env = process.env) {
  return [
    env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'Claude-Data') : undefined,
    env.APPDATA ? path.join(env.APPDATA, 'Claude') : undefined,
  ].filter(Boolean)
}

/** Remote Control and the Auto-fix of the newest open pull request, from a session record; undefined for any other shape. */
function switchesOf(record) {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) return undefined
  const prs = Array.isArray(record.prs) ? record.prs.filter(pr => pr !== null && typeof pr === 'object') : []
  const open = prs.filter(pr => pr.state === 'OPEN').at(-1)
  return {
    remote: record.remoteControlUserEnabled === true,
    autoFix: open === undefined ? null : open.autoFix === true,
    ...(open !== undefined && Number.isInteger(open.prNumber) ? { pr: open.prNumber } : {}),
  }
}

async function subfolders(fs, folder) {
  try {
    return (await fs.readdir(folder, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => path.join(folder, entry.name))
  } catch {
    return []
  }
}

async function exists(fs, file) {
  try {
    return (await fs.stat(file)).isFile()
  } catch {
    return false
  }
}

/** Every place a session's record can be: <root>/[<profile>/]claude-code-sessions/<account>/<organization>/. */
async function recordFolders(fs, roots) {
  const found = []
  for (const root of roots) {
    const stores = [path.join(root, SESSIONS), ...(await subfolders(fs, root)).map(folder => path.join(folder, SESSIONS))]
    for (const store of stores) for (const account of await subfolders(fs, store)) found.push(...(await subfolders(fs, account)))
  }
  return found
}

function createSwitchReader({ fs, roots }) {
  const known = new Map()

  async function locate(sessionId) {
    const cached = known.get(sessionId)
    if (cached !== undefined && (await exists(fs, cached))) return cached
    for (const folder of await recordFolders(fs, roots)) {
      const file = path.join(folder, `${sessionId}.json`)
      if (await exists(fs, file)) {
        known.set(sessionId, file)
        return file
      }
    }
    known.delete(sessionId)
    return undefined
  }

  return {
    /** `{ remote, autoFix, pr? }` for a conversation of the Claude app; `null` when its record cannot tell. */
    async read(sessionId) {
      if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return null
      const file = await locate(sessionId)
      if (file === undefined) return null
      try {
        return switchesOf(JSON.parse(await fs.readFile(file, 'utf8'))) ?? null
      } catch {
        return null
      }
    },
  }
}

module.exports = { dataRoots, switchesOf, createSwitchReader }
