// Windows' Magnifier, zoomed by an L on each hand stretched apart or together: one PowerShell kept open (magnifier-keys.ps1) presses Win + plus,
// Win + minus or Win + Esc as it is told, and nothing else, answering each key once the Magnifier took it. The next key
// goes only after that answer, so none is dropped while the Magnifier glides, and the zoom grows gradually by its own
// increment (set in Windows: Accessibility > Magnifier). A step asked while a key still waits is dropped, never queued:
// the zoom stops as soon as the hand does. The window keeps count of the steps the Magnifier took: 0 is
// where it was before any. A reset zooms out to 100 % by the Magnifier's own reading and closes it. Runs in
// Electron's main process only.
'use strict'

const childProcess = require('node:child_process')
const path = require('node:path')

const KEYS = new Set(['in', 'out', 'reset'])

// One of the script's answers, or undefined when it is not one.
function toAnswer(line) {
  let value
  try {
    value = JSON.parse(line)
  } catch {
    return undefined
  }
  if (!value || typeof value !== 'object' || !KEYS.has(value.key) || !Number.isInteger(value.after)) return undefined
  if (value.key === 'reset') return { key: 'reset', after: value.after }
  if (!Number.isInteger(value.before) || typeof value.wasOpen !== 'boolean') return undefined
  return { key: value.key, before: value.before, after: value.after, wasOpen: value.wasOpen }
}

function createMagnifier({
  spawn = childProcess.spawn,
  platform = process.platform,
  script = path.join(__dirname, 'magnifier-keys.ps1'),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  // How long a key's answer is waited for, and a reset's (many steps), before the script is taken to be stuck.
  keyMs = 5000,
  resetMs = 120_000,
  maxSteps = 20,
} = {}) {
  let child
  let pending
  let timer
  let level = 0
  let target = 0
  let wantsReset = false

  // Nothing waits any more: the zoom stays where the Magnifier is.
  function drop() {
    if (timer !== undefined) clearTimer(timer)
    timer = undefined
    pending = undefined
    target = level
  }

  function launch() {
    let rest = ''
    const own = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    own.stdout.setEncoding?.('utf8')
    own.stdout.on('data', chunk => {
      rest += chunk
      const lines = rest.split('\n')
      rest = lines.pop().slice(-4096)
      for (const line of lines) {
        const answer = toAnswer(line.trim())
        if (answer && child === own) answered(answer)
      }
    })
    own.stderr?.resume?.()
    own.stdin.on?.('error', () => {})
    const gone = () => {
      if (child !== own) return
      child = undefined
      if (pending) drop()
    }
    own.on('exit', gone)
    own.on('error', gone)
    child = own
  }

  function send(key) {
    if (!child) launch()
    try {
      child.stdin.write(`${key}\n`)
    } catch {
      return
    }
    pending = key
    timer = setTimer(
      () => {
        timer = undefined
        child?.kill()
        child = undefined
        drop()
      },
      key === 'reset' ? resetMs : keyMs,
    )
  }

  function next() {
    if (pending) return
    if (wantsReset) {
      wantsReset = false
      send('reset')
    } else if (level < target) send('in')
    else if (level > target) send('out')
  }

  function answered(answer) {
    if (answer.key !== pending) return
    clearTimer(timer)
    timer = undefined
    pending = undefined
    if (answer.key === 'reset') level = 0
    else if (answer.after !== answer.before) level += answer.key === 'in' ? 1 : -1
    // Open already and it did not move: the Magnifier is at its edge. A closed one only opened: the key goes again.
    else if (answer.wasOpen) target = level
    next()
  }

  return {
    /** One step 'in' or 'out', between none and maxSteps; nothing while a key still waits. */
    step(direction) {
      if (platform !== 'win32' || (direction !== 'in' && direction !== 'out')) return
      if (pending || wantsReset || level !== target) return
      target = Math.min(maxSteps, Math.max(0, level + (direction === 'in' ? 1 : -1)))
      next()
    },
    /** Zooms the Magnifier out to 100 %, step by step, and closes it; nothing when it is closed. */
    reset() {
      if (platform !== 'win32') return
      target = 0
      wantsReset = true
      next()
    },
    level: () => level,
    stop() {
      wantsReset = false
      drop()
      child?.kill()
      child = undefined
    },
  }
}

module.exports = { createMagnifier, toAnswer }
