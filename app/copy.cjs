// The chat's copy buttons: the page hands a message's Markdown or a code block's text to the main process, which
// writes it to the system clipboard. Only text, not blank, up to COPY_MAX characters.
'use strict'

const COPY_MAX = 1_000_000

function copyText(clipboard, text) {
  if (typeof text !== 'string' || text.trim() === '' || text.length > COPY_MAX) return false
  try {
    clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

module.exports = { COPY_MAX, copyText }
