// Whether you are in front of the camera, and the window away while any of its sources says so: the camera, or the
// computer's own idleness and lock (presence.cjs in the main process).

/**
 * From the camera's checks: `see(isSomeone, now)` takes whether a face or a hand showed. Nobody for `awayMs`, counted
 * from the last time someone showed (or the first check), gives { type: 'away', leftAt }; away, someone on
 * `backChecks` checks in a row gives { type: 'back' }; null otherwise. `stop()`, as the camera turns off, gives
 * { type: 'back' } when it had said away, since it can no longer tell, and starts the count over.
 */
export function createCameraPresence({ awayMs = 30_000, backChecks = 2 } = {}) {
  let lastSeen
  let isAway = false
  let run = 0
  return {
    see(isSomeone, now) {
      lastSeen ??= now
      if (!isAway) {
        if (isSomeone) lastSeen = now
        else if (now - lastSeen >= awayMs) {
          isAway = true
          run = 0
          return { type: 'away', leftAt: lastSeen }
        }
        return null
      }
      run = isSomeone ? run + 1 : 0
      if (run < backChecks) return null
      isAway = false
      lastSeen = now
      return { type: 'back' }
    },
    stop() {
      const wasAway = isAway
      isAway = false
      lastSeen = undefined
      run = 0
      return wasAway ? { type: 'back' } : null
    },
    isAway: () => isAway,
  }
}

/**
 * The window away while any source is: `update(source, event)` takes a source's { type: 'away', leftAt } or
 * { type: 'back' } and gives the window's own change, the first away or the last back, or null. A back with no source
 * away is still a back: the page may have missed the away (opened or reloaded meanwhile), and the computer's back
 * always brought the briefing.
 */
export function createAwayJoin() {
  const away = new Set()
  return {
    update(source, event) {
      if (event?.type === 'away') {
        if (away.has(source)) return null
        away.add(source)
        return away.size === 1 ? { type: 'away', leftAt: event.leftAt } : null
      }
      if (event?.type !== 'back') return null
      away.delete(source)
      return away.size === 0 ? { type: 'back' } : null
    },
  }
}
