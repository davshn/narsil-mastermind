// The window's own key for the hub. The hub's token is in hub.json, where every session can read it, so the hub takes
// a reply to a permission or a message for a session only with this key as well (hub/server.mjs). It is made once and
// kept encrypted by the system for this user (Electron's safeStorage), never as plain text.
'use strict'

const { randomBytes } = require('node:crypto')
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const KEY = /^[0-9a-f]{64}$/
const FILE = 'window-key'

/** The key saved in `dir`, or a new one. Without encryption it is not saved: it lasts as long as the window. */
function loadWindowKey({ dir, safeStorage }) {
  const canEncrypt = Boolean(safeStorage?.isEncryptionAvailable())
  if (canEncrypt) {
    try {
      const saved = safeStorage.decryptString(readFileSync(join(dir, FILE)))
      if (KEY.test(saved)) return saved
    } catch {
      // No key yet, or one this user cannot decrypt: a new one replaces it.
    }
  }
  const key = randomBytes(32).toString('hex')
  if (canEncrypt) {
    try {
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, FILE), safeStorage.encryptString(key), { mode: 0o600 })
    } catch {
      // Not saved: the key still works until the window closes.
    }
  }
  return key
}

module.exports = { loadWindowKey }
