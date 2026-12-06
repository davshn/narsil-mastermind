// Whether you are at the computer, for the briefing when you come back: away after 15 minutes without using it,
// or at once when it locks or sleeps; back at your next use, or when it unlocks. Each change is said once.
'use strict'

const AWAY_IDLE_S = 15 * 60
const CHECK_MS = 30_000

/** Follows Electron's powerMonitor; onAway gets when you last used the computer. Returns how to stop. */
function followPresence(monitor, { onAway, onBack, now = () => Date.now(), every = (ms, fn) => setInterval(fn, ms), clear = timer => clearInterval(timer) }) {
  let isAway = false
  // Locked or asleep: the idle time says nothing then, and only unlocking or waking is coming back.
  let isLocked = false
  let isAsleep = false
  const away = leftAt => {
    if (isAway) return
    isAway = true
    onAway(leftAt)
  }
  const back = () => {
    if (!isAway) return
    isAway = false
    onBack()
  }
  const held = () => (isLocked || isAsleep ? away(now()) : back())
  const handlers = {
    'lock-screen': () => ((isLocked = true), held()),
    'unlock-screen': () => ((isLocked = false), held()),
    suspend: () => ((isAsleep = true), held()),
    resume: () => ((isAsleep = false), held()),
  }
  for (const [name, handler] of Object.entries(handlers)) monitor.on(name, handler)
  const timer = every(CHECK_MS, () => {
    if (isLocked || isAsleep) return
    const idle = monitor.getSystemIdleTime()
    if (idle >= AWAY_IDLE_S) away(now() - idle * 1000)
    else back()
  })
  return () => {
    clear(timer)
    for (const [name, handler] of Object.entries(handlers)) monitor.removeListener(name, handler)
  }
}

module.exports = { followPresence }
