// The window's way to the hub. The hub leaves hub.json ({ port, token, pid })
// in the user's own folder once it listens; the window reads it on every
// request, so a hub that restarted with a new port or token is found without
// restarting the window. Runs in Electron's main process only: the page never
// holds the token.
'use strict'

const { readFileSync } = require('node:fs')
const { homedir } = require('node:os')
const { join } = require('node:path')

// The same folder hub/server.mjs writes to.
function defaultStateDir() {
  if (process.env.MASTERMIND_STATE_DIR) return process.env.MASTERMIND_STATE_DIR
  return process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'narsil-mastermind') : join(homedir(), '.narsil-mastermind')
}

function readState(stateDir) {
  try {
    const state = JSON.parse(readFileSync(join(stateDir, 'hub.json'), 'utf8'))
    const isPort = Number.isInteger(state.port) && state.port > 0 && state.port < 65536
    if (isPort && typeof state.token === 'string' && state.token) return { port: state.port, token: state.token }
  } catch {
    // No hub yet, or a file being replaced: nothing to talk to.
  }
  return undefined
}

const DOWN = Object.freeze({ ok: false, status: 0, json: undefined })

function createHubClient({ stateDir = defaultStateDir(), timeoutMs = 5000 } = {}) {
  // The port and token last seen answering as the hub: a new pair is checked
  // with /health (no token) before the token is sent anywhere.
  let verified = ''

  async function isHub(port) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(timeoutMs) })
      return res.ok && (await res.json())?.name === 'narsil-mastermind-hub'
    } catch {
      return false
    }
  }

  async function request(method, path, body) {
    const state = readState(stateDir)
    if (!state) return DOWN
    const key = `${state.port}:${state.token}`
    if (key !== verified) {
      if (!(await isHub(state.port))) return DOWN
      verified = key
    }
    try {
      const headers = { 'x-mastermind-token': state.token }
      if (body !== undefined) headers['content-type'] = 'application/json'
      const res = await fetch(`http://127.0.0.1:${state.port}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs),
      })
      const text = await res.text()
      let json
      try {
        json = text ? JSON.parse(text) : undefined
      } catch {
        json = undefined
      }
      return { ok: res.ok, status: res.status, json }
    } catch {
      verified = ''
      return DOWN
    }
  }

  return {
    request,
    // The window is open: the mods wait for your reply only while it beats.
    beat: () => request('POST', '/window'),
    // The session the window is asked to show: { sessionId, id, ageMs } or null.
    focus: () => request('GET', '/focus'),
  }
}

module.exports = { createHubClient, defaultStateDir }
