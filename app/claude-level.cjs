// How loud the Claude app sounds during a call it opened, for the window's voice band to move with Claude's voice
// as it does with Narsil's: claude-level.ps1 writes Windows' peak meter of the app's audio, a line at a time, from
// start() until stop(). Runs in Electron's main process only.
'use strict'

const childProcess = require('node:child_process')
const path = require('node:path')

const SCRIPT = path.join(__dirname, 'claude-level.ps1')

/** The levels among whole lines: numbers from 0 to 1, anything else dropped. */
function parseLevels(lines) {
  return lines
    .map(line => String(line).trim())
    .filter(line => /^\d+(?:\.\d+)?$/.test(line))
    .map(Number)
    .filter(value => value >= 0 && value <= 1)
}

/** Runs the helper from start() to stop(), handing each level to onLevel; one at a time. */
function createLevelReader({ onLevel, spawn = childProcess.spawn, script = SCRIPT, parent = process.pid }) {
  let child
  return {
    start() {
      if (child) return
      const running = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Parent', String(parent)], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
      child = running
      let rest = ''
      running.stdout.on('data', chunk => {
        const lines = (rest + String(chunk)).split(/\r?\n/)
        rest = lines.pop()
        for (const value of parseLevels(lines)) onLevel(value)
      })
      const ended = () => {
        if (child === running) child = undefined
      }
      running.on('exit', ended)
      running.on('error', ended)
    },
    stop() {
      if (!child) return
      const running = child
      child = undefined
      running.kill()
    },
  }
}

module.exports = { createLevelReader, parseLevels }
