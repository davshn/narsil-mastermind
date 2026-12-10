// The chat's links, opened in the default browser: only a plain http or https address, never a file, a script,
// another app's scheme or an address carrying a name and password.
'use strict'

const ADDRESS_MAX = 2048

/** The address to open, or undefined when it is not a web address. */
function webAddress(text) {
  if (typeof text !== 'string') return undefined
  const trimmed = text.trim()
  if (trimmed.length === 0 || trimmed.length > ADDRESS_MAX) return undefined
  let url
  try {
    url = new URL(trimmed)
  } catch {
    return undefined
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
  if (!url.hostname || url.username || url.password) return undefined
  return url.href
}

module.exports = { webAddress }
