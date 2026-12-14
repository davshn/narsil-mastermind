// The window loads hidden while it finds Claude's screen (placement.cjs), so the page waits for it to be shown before
// its start-up plays.

/** Resolves true once the window is shown (at once if it is, or will never be), false if it closes first. */
function whenShown(window, { isNeverShown = false } = {}) {
  if (isNeverShown || window.isVisible()) return Promise.resolve(true)
  return new Promise(resolve => {
    const shown = () => {
      window.removeListener('closed', closed)
      resolve(true)
    }
    const closed = () => {
      window.removeListener('show', shown)
      resolve(false)
    }
    window.once('show', shown)
    window.once('closed', closed)
  })
}

module.exports = { whenShown }
