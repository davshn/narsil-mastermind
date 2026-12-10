// Whether the microphone is muted, kept across restarts in the app's own folder, so a window that opens muted never
// starts the ear. Anything unreadable counts as not muted.
'use strict'

const { mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const path = require('node:path')

const FILE = 'microphone.json'

function readMuted(dir) {
  try {
    return JSON.parse(readFileSync(path.join(dir, FILE), 'utf8'))?.muted === true
  } catch {
    return false
  }
}

/** Keeps the choice; true once written. */
function saveMuted(dir, isMuted) {
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, FILE), JSON.stringify({ muted: isMuted === true }))
    return true
  } catch {
    return false
  }
}

module.exports = { readMuted, saveMuted }
