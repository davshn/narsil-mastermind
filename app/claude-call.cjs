// Starting the Claude app's voice call by voice. Claude's window shows Windows none of its controls, so its call
// button cannot be found by name: you mark it once with the mouse on it (claude-call-mark.ps1), and a call clicks
// there (claude-call.ps1) only in a window of the same size, and only while the patch of screen there still looks as
// it did, so a click never lands on anything else, such as a permission's card. Runs in Electron's main process only.
'use strict'

const childProcess = require('node:child_process')
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const path = require('node:path')

const MARK_SCRIPT = path.join(__dirname, 'claude-call-mark.ps1')
const CALL_SCRIPT = path.join(__dirname, 'claude-call.ps1')
const FILE = 'call-button.json'
// The patch is 24 pixels a side (claude-pixels.ps1), three bytes each.
const PATCH_BYTES = 24 * 24 * 3
// The most the patch may differ, as the mean of its bytes' differences (0 to 255), for the click to go ahead.
const TOLERANCE = 12
// How long the Claude app takes to show a session its link opened, before the click.
const SHOW_WAIT_MS = 1500
const SCRIPT_WAIT_MS = 8000

const isCount = value => Number.isInteger(value) && value >= 0

/** The mark the script wrote, or undefined for anything that is not a point inside a window with its patch. */
function parseMark(text) {
  let mark
  try {
    mark = JSON.parse(String(text ?? '').trim())
  } catch {
    return undefined
  }
  const { x, y, width, height, patch } = mark ?? {}
  if (![x, y, width, height].every(isCount) || x >= width || y >= height) return undefined
  if (typeof patch !== 'string' || Buffer.from(patch, 'base64').length !== PATCH_BYTES) return undefined
  return { x, y, width, height, patch }
}

function readMark(dir) {
  try {
    return parseMark(readFileSync(path.join(dir, FILE), 'utf8'))
  } catch {
    return undefined
  }
}

/** Keeps the mark; true once written. */
function saveMark(dir, mark) {
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, FILE), JSON.stringify(mark))
    return true
  } catch {
    return false
  }
}

function runScript(execFile, script, args) {
  return new Promise(resolve => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, ...args],
      { windowsHide: true, timeout: SCRIPT_WAIT_MS },
      (error, stdout) => resolve({ code: error ? (error.code ?? -1) : 0, stdout: String(stdout ?? '') }),
    )
  })
}

/**
 * Marks the call button under the mouse: 'marked'; 'not-on-claude' when the mouse is not on Claude's window,
 * 'too-plain' when the spot under it is one flat colour (nothing kept either way); else false.
 */
async function markCallButton({ dir, execFile = childProcess.execFile, script = MARK_SCRIPT }) {
  const { code, stdout } = await runScript(execFile, script, [])
  if (code === 5) return 'not-on-claude'
  if (code === 8) return 'too-plain'
  if (code !== 0) return false
  const mark = parseMark(stdout)
  return mark && saveMark(dir, mark) ? 'marked' : false
}

const CALL_OUTCOMES = new Map([
  [0, 'started'],
  [2, 'not-front'],
  [6, 'changed'],
  [7, 'resized'],
  [9, 'moved'],
])

/**
 * Clicks the marked button: { outcome } of 'started', 'not-front', 'resized', 'changed' (with its difference),
 * 'moved' (the mouse moved, or something covered the point, just before the click), or 'failed'.
 */
async function startCall(mark, { execFile = childProcess.execFile, script = CALL_SCRIPT } = {}) {
  const args = ['-X', mark.x, '-Y', mark.y, '-Width', mark.width, '-Height', mark.height, '-Patch', mark.patch, '-Tolerance', TOLERANCE].map(String)
  const { code, stdout } = await runScript(execFile, script, args)
  const outcome = CALL_OUTCOMES.get(code) ?? 'failed'
  if (outcome !== 'changed') return { outcome }
  const difference = Number.parseFloat(stdout.trim())
  return Number.isFinite(difference) ? { outcome, difference } : { outcome }
}

/**
 * A voice call in a session: nothing without a mark; else the session opens in the Claude app, which is given time
 * to show it, and the marked button is clicked; once the call opens, onStarted brings the window back. { outcome:
 * 'no-mark' | 'no-session' } or what start resolves.
 */
async function callClaude(sessionId, { mark, openSession, wait, start, onStarted = () => {} }) {
  if (!mark) return { outcome: 'no-mark' }
  if (!(await openSession(sessionId))) return { outcome: 'no-session' }
  await wait(SHOW_WAIT_MS)
  const result = await start(mark)
  if (result?.outcome === 'started') onStarted()
  return result
}

module.exports = { PATCH_BYTES, TOLERANCE, callClaude, markCallButton, parseMark, readMark, saveMark, startCall }
