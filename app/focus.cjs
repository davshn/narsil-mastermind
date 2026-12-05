// The window follows the session that opens idea or orchestrator mode: the mod
// asks the hub (POST /focus) and the window reads the latest ask every second.
// Each ask is applied once, by its id; one older than FRESH_MS is not, so a
// window opened later does not jump to an ask of long ago.
'use strict'

const FRESH_MS = 30_000
const POLL_MS = 1000

/** check() reads the latest ask and applies it when it is new and fresh. */
function createFocusFollower({ read, apply, freshMs = FRESH_MS }) {
  let seen
  return {
    async check() {
      const focus = await read()
      if (!focus || typeof focus.id !== 'string' || typeof focus.sessionId !== 'string' || focus.id === seen) return
      seen = focus.id
      if (Number(focus.ageMs) < freshMs) apply(focus.sessionId)
    },
  }
}

/** Brings the window to the front, over Claude: Windows lets a background program raise itself only this way. */
function bringToFront(window) {
  if (window.isMinimized()) window.restore()
  window.show()
  window.setAlwaysOnTop(true)
  window.focus()
  window.setAlwaysOnTop(false)
}

/** Follows the asks while the window is open; returns how to stop. */
function followFocus(window, { hub, pollMs = POLL_MS }) {
  const follower = createFocusFollower({
    read: async () => {
      const res = await hub.focus()
      return res.ok ? res.json : undefined
    },
    apply: sessionId => {
      if (window.isDestroyed()) return
      bringToFront(window)
      window.webContents.send('focus', sessionId)
    },
  })
  let busy = false
  const tick = async () => {
    if (busy) return
    busy = true
    await follower.check().catch(() => undefined)
    busy = false
  }
  void tick()
  const timer = setInterval(() => void tick(), pollMs)
  return () => clearInterval(timer)
}

module.exports = { FRESH_MS, bringToFront, createFocusFollower, followFocus }
