'use strict'
// The window's colors follow the hour, like every Narsil: light by day and dark by night, by this computer's clock.
// The rule is narsil-skin's isDay (hooks/register.tsx); change both together, or the Narsils stop switching as one.
// Setting nativeTheme.themeSource is what the page sees as prefers-color-scheme, so the styles and the map follow it.

const SCHEMES = ['light', 'dark']
const MINUTE_MS = 60_000

/** Day runs from 6:00 until 18:00. */
const isDay = hour => hour >= 6 && hour < 18

/** The color scheme at a moment: 'light' by day, 'dark' by night. */
const schemeAt = date => (isDay(date.getHours()) ? 'light' : 'dark')

/**
 * Sets the scheme now and checks it again every minute, so the window turns at 6:00 and at 18:00.
 * `fixed` ('light' or 'dark', from MASTERMIND_THEME) holds one scheme, for screenshots; anything else is ignored.
 * `onChange` hears each scheme set. Returns a function that stops the checks.
 */
function followDaylight(theme, {
  now = () => new Date(),
  every = (ms, fn) => setInterval(fn, ms),
  clear = timer => clearInterval(timer),
  fixed,
  onChange = () => {},
} = {}) {
  let shown
  const show = scheme => {
    if (scheme === shown) return
    shown = scheme
    theme.themeSource = scheme
    onChange(scheme)
  }
  if (SCHEMES.includes(fixed)) {
    show(fixed)
    return () => {}
  }
  show(schemeAt(now()))
  const timer = every(MINUTE_MS, () => show(schemeAt(now())))
  return () => clear(timer)
}

module.exports = { isDay, schemeAt, followDaylight }
