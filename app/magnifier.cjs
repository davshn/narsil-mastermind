// Windows' Magnifier, zoomed by an L on each hand stretched apart or together: one PowerShell kept open (magnifier-keys.ps1) presses Win + plus,
// Win + minus or Win + Esc as it is told, and nothing else, answering each key once the Magnifier took it. The next key
// goes only after that answer, so none is dropped while the Magnifier glides, and the zoom grows gradually by its own
// increment (set in Windows: Accessibility > Magnifier). Steps asked while a key still waits are owed: the zoom follows
// the hands, a little behind when they move fast, and turns at once when they turn back. The zoom it stands at is the Magnifier's own reading
// from each answer, so a step out stops at 100 % even when the Magnifier was zoomed before the window opened. A reset
// zooms out to 100 % by that reading and closes it. Runs in Electron's main process only.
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
  // Steps owed: above 0 that many in, below 0 that many out.
  let owed = 0
  // The zoom the Magnifier last read, in %; undefined before any answer.
  let zoom
  let wantsReset = false

  const isUnzoomed = () => zoom !== undefined && zoom <= 100

  // Nothing waits any more: the zoom stays where the Magnifier is.
  function drop() {
    if (timer !== undefined) clearTimer(timer)
    timer = undefined
    pending = undefined
    owed = 0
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
      return
    }
    if (owed < 0 && isUnzoomed()) owed = 0
    if (owed > 0) send('in')
    else if (owed < 0) send('out')
  }

  function answered(answer) {
    if (answer.key !== pending) return
    clearTimer(timer)
    timer = undefined
    pending = undefined
    zoom = answer.after
    if (answer.key === 'reset') owed = 0
    else if (answer.after !== answer.before) owed -= answer.key === 'in' ? 1 : -1
    // Open already and it did not move: the Magnifier is at its edge. A closed one only opened: the key goes again.
    else if (answer.wasOpen) owed = 0
    next()
  }

  return {
    /**
     * One step 'in' or 'out', owed until the keys before it were taken; at most maxSteps owed, none out at 100 %. A
     * step that turns back drops the steps owed the other way that no key took yet, so the zoom turns at once.
     */
    step(direction) {
      if (platform !== 'win32' || (direction !== 'in' && direction !== 'out')) return
      if (wantsReset || pending === 'reset') return
      if (direction === 'out' && owed <= 0 && isUnzoomed()) return
      const way = direction === 'in' ? 1 : -1
      if (owed * way < 0) owed = pending === 'in' ? 1 : pending === 'out' ? -1 : 0
      owed = Math.min(maxSteps, Math.max(-maxSteps, owed + way))
      next()
    },
    /** Zooms the Magnifier out to 100 %, step by step, and closes it; nothing when it is closed. */
    reset() {
      if (platform !== 'win32') return
      owed = 0
      wantsReset = true
      next()
    },
    zoom: () => zoom,
    stop() {
      wantsReset = false
      drop()
      child?.kill()
      child = undefined
    },
  }
}

module.exports = { createMagnifier, toAnswer }
