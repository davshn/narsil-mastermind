// The window's way to the hub. The hub leaves hub.json ({ port, token, pid })
// in the user's own folder once it listens; the window reads it on every
// request, so a hub that restarted with a new port or token is found without
// restarting the window. Runs in Electron's main process only: the page never
// holds the token or the window's key.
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
const WINDOW_KEY = /^[0-9a-f]{64}$/

/**
 * `windowKey` gives the window's own key (window-key.cjs), which the hub takes with a reply or a message for a
 * session; without one the client only reads. `onDisplaced` is told once per hub that another key was there first.
 */
function createHubClient({ stateDir = defaultStateDir(), timeoutMs = 5000, windowKey = () => undefined, onDisplaced = () => {} } = {}) {
  // The port and token last seen answering as the hub: a new pair is checked
  // with /health (no token) before the token is sent anywhere.
  let verified = ''
  // The hub (port and token) that took this window's key, and the one that had another's.
  let registered = ''
  let displaced = ''

  async function isHub(port) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(timeoutMs) })
      return res.ok && (await res.json())?.name === 'narsil-mastermind-hub'
    } catch {
      return false
    }
  }

  async function send(state, key, method, path, body) {
    const headers = { 'x-mastermind-token': state.token }
    if (key) headers['x-mastermind-window'] = key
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
  }

  // The first key a hub is given is its window's for as long as it runs.
  async function register(state, key, id) {
    const reply = await send(state, undefined, 'POST', '/window/key', { key })
    if (reply.ok) {
      registered = id
      displaced = ''
    } else if (reply.status === 409 && displaced !== id) {
      displaced = id
      onDisplaced()
    }
    return reply.ok
  }

  async function request(method, path, body) {
    const state = readState(stateDir)
    if (!state) return DOWN
    const id = `${state.port}:${state.token}`
    if (id !== verified) {
      if (!(await isHub(state.port))) return DOWN
      verified = id
    }
    const held = windowKey()
    const key = typeof held === 'string' && WINDOW_KEY.test(held) ? held : undefined
    try {
      if (key && registered !== id && displaced !== id) await register(state, key, id)
      const reply = await send(state, key, method, path, body)
      // A hub that started again on the same port with the same token no longer holds the key.
      if (reply.status !== 403 || !key) return reply
      return (await register(state, key, id)) ? await send(state, key, method, path, body) : reply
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
