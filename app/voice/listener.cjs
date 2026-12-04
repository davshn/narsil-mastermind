// The window's ear: starts listen.ps1 (Windows' own speech recognizer, on this
// computer) while the window is open, turns its lines into checked events, and
// tells it when to keep the microphone's audio for a dictation. Runs in
// Electron's main process only.
//
// Events, through onEvent:
//   { type: 'ready', language }        the ear listens
//   { type: 'heard', word, confidence? } 'wake' (Narsil) or 'confirm' (Confirmo), with how sure
//                                      the recognizer was: High, Medium, Low or Rejected
//   { type: 'voice', talking }         every ~200 ms: whether you talked
//   { type: 'audio', data }            while streaming: base64 16 kHz 16-bit mono PCM
//   { type: 'down' }                   the ear stopped; it is started again
//   { type: 'unavailable', reason }    'platform', 'no-language', 'language' (the
//                                      one asked for is not installed) or 'recognizer': no ear
'use strict'

const CONFIDENCES = new Set(['High', 'Medium', 'Low', 'Rejected'])

const childProcess = require('node:child_process')
const { join } = require('node:path')

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
const LANGUAGE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/
// The longest line kept while waiting for its end: audio comes in ~1 s pieces at most.
const LINE_MAX = 1_000_000

// One of listen.ps1's lines as an event, or undefined when it is not one.
function toEvent(line) {
  let value
  try {
    value = JSON.parse(line)
  } catch {
    return undefined
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  switch (value.type) {
    case 'ready':
      return typeof value.language === 'string' && LANGUAGE.test(value.language) ? { type: 'ready', language: value.language } : undefined
    case 'heard':
      if (value.word !== 'wake' && value.word !== 'confirm') return undefined
      return CONFIDENCES.has(value.confidence) ? { type: 'heard', word: value.word, confidence: value.confidence } : { type: 'heard', word: value.word }
    case 'voice':
      return typeof value.talking === 'boolean' ? { type: 'voice', talking: value.talking } : undefined
    case 'audio':
      return typeof value.data === 'string' && value.data.length % 4 === 0 && BASE64.test(value.data) ? { type: 'audio', data: value.data } : undefined
    default:
      return undefined
  }
}

function createListener({
  onEvent,
  spawn = childProcess.spawn,
  platform = process.platform,
  script = join(__dirname, 'listen.ps1'),
  // How long after a failure the ear is started again.
  restartMs = 3000,
  // Failures in a row, without the ear getting ready, before it gives up.
  maxFailures = 5,
  // How long a quit is waited for before the ear is killed.
  quitMs = 2000,
}) {
  let child
  let isWanted = false
  let failures = 0
  let restartTimer
  let isUnavailable = false
  // Ears told to quit: their exit is no failure.
  const quitting = new WeakSet()

  const emit = event => {
    try {
      onEvent(event)
    } catch {
      // The listener's reader is not the ear's problem.
    }
  }

  function giveUp(reason) {
    isWanted = false
    isUnavailable = true
    emit({ type: 'unavailable', reason })
  }

  function send(command) {
    if (!child || !child.stdin.writable) return
    try {
      child.stdin.write(`${command}\n`)
    } catch {
      // A closing ear: its exit says the rest.
    }
  }

  function launch() {
    let pending = ''
    let isOver = false
    const own = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    child = own
    own.stdout.setEncoding?.('utf8')
    own.stdout.on('data', chunk => {
      pending += chunk
      const lines = pending.split('\n')
      pending = lines.pop()
      if (pending.length > LINE_MAX) pending = ''
      for (const line of lines) {
        const event = toEvent(line.trim())
        if (!event) continue
        if (event.type === 'ready') failures = 0
        emit(event)
      }
    })
    // PowerShell's own complaints go nowhere: the exit code says what matters.
    own.stderr?.resume?.()
    own.stdin.on?.('error', () => {})

    const over = code => {
      if (isOver) return
      isOver = true
      if (child === own) child = undefined
      if (!isWanted) return
      // Stopped and started again before it was gone: the new one starts now.
      if (quitting.has(own)) return child ? undefined : launch()
      if (code === 3) return giveUp('no-language')
      if (code === 5) return giveUp('language')
      failures++
      if (failures >= maxFailures) return giveUp('recognizer')
      emit({ type: 'down' })
      restartTimer = setTimeout(() => {
        restartTimer = undefined
        if (isWanted && !child) launch()
      }, restartMs)
    }
    own.on('exit', code => over(code))
    own.on('error', () => over(null))
  }

  return {
    start() {
      if (isWanted || isUnavailable) return
      if (platform !== 'win32') return giveUp('platform')
      isWanted = true
      failures = 0
      if (!child) launch()
    },
    // Keeps the microphone's audio for a dictation (true) or drops it (false).
    stream(isOn) {
      send(isOn ? 'stream on' : 'stream off')
    },
    stop() {
      isWanted = false
      clearTimeout(restartTimer)
      restartTimer = undefined
      const own = child
      if (!own) return
      quitting.add(own)
      send('quit')
      const timer = setTimeout(() => {
        if (child === own) own.kill()
      }, quitMs)
      timer.unref?.()
      own.once?.('exit', () => clearTimeout(timer))
    },
  }
}

module.exports = { createListener, toEvent }
