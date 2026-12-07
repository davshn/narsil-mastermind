// Opening a conversation in the Claude app from the window's Conversaciones: the app's own link to continue a
// session, as narsil-pet used it. Only a well-formed local session id makes a link; anything else opens nothing.
'use strict'

const SESSION_ID = /^local_[A-Za-z0-9-]{1,64}$/

/** The link that opens a session in the Claude app, or undefined for anything that is not a session id. */
function claudeLinkFor(sessionId) {
  if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return undefined
  return `claude://code/continue?session=${sessionId}&source=desktop_action`
}

/** Opens a session in the Claude app: true once the link was handed to Windows, false when it was not a session. */
async function openInClaude(sessionId, { openExternal }) {
  const link = claudeLinkFor(sessionId)
  if (!link) return false
  return openExternal(link).then(
    () => true,
    () => false,
  )
}

module.exports = { claudeLinkFor, openInClaude }
