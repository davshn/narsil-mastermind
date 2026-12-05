// The window's view of each folder's vulnerability audit (audit.cjs): the page asks every second, so `read` answers
// the last result at once and starts a new audit only when the folder has none or its last one is older than
// everyMs, never two at a time for one folder. Runs in Electron's main process.
'use strict'

// How old an audit may get before the next is started: advisories do not change by the minute.
const EVERY_MS = 15 * 60 * 1000

/** `audit(cwd)` resolves to an audit result; `read(cwd)` answers the last one, or { state: 'scanning' } before any. */
function createAuditWatch({ audit, now = Date.now, everyMs = EVERY_MS }) {
  // By folder: { result?, startedAt, isRunning }.
  const folders = new Map()

  function start(cwd, entry) {
    entry.isRunning = true
    entry.startedAt = now()
    let running
    try {
      running = Promise.resolve(audit(cwd))
    } catch (error) {
      running = Promise.reject(error)
    }
    running
      .catch(error => ({ state: 'error', message: error instanceof Error ? error.message : String(error) }))
      .then(result => {
        entry.result = result
        entry.isRunning = false
      })
  }

  function read(cwd) {
    let entry = folders.get(cwd)
    if (!entry) {
      entry = { startedAt: 0, isRunning: false }
      folders.set(cwd, entry)
      start(cwd, entry)
    } else if (!entry.isRunning && now() - entry.startedAt >= everyMs) {
      start(cwd, entry)
    }
    return entry.result ?? { state: 'scanning' }
  }

  return { read }
}

module.exports = { EVERY_MS, createAuditWatch }
