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

// What a new conversation is for, written in its draft; longer is cut.
const PROMPT_MAX = 2000

/**
 * The app's own link to a new conversation in a folder: it opens as a draft with what it is for already written, and
 * you send it. Remote Control does not stop it, as it stops one conversation starting another.
 */
function newConversationLink(folder, prompt) {
  const params = new URLSearchParams({ folder })
  const text = typeof prompt === 'string' ? prompt.trim().slice(0, PROMPT_MAX) : ''
  if (text) params.set('q', text)
  params.set('source', 'desktop_action')
  return `claude://code/new?${params.toString().replace(/\+/g, '%20')}`
}

/** Opens a new conversation in one of the repositories the window knows: true once the link was handed to Windows. */
async function openNewConversation({ folder, prompt }, { repos, openExternal }) {
  const repo = repos.find(known => typeof folder === 'string' && known.path === folder)
  if (!repo) return false
  return openExternal(newConversationLink(repo.path, prompt)).then(
    () => true,
    () => false,
  )
}

// How long the Claude app takes to show a session its link opened, before the call button is looked for there.
const SHOW_WAIT_MS = 1500

/**
 * A voice call in a session: opens it in the Claude app, waits for the app to show it, then starts the call there.
 * 'no-session' when it was no session or the link did not open, so nothing is pressed; else what start resolved.
 */
async function callInClaude(sessionId, { openExternal, wait, start }) {
  if (!(await openInClaude(sessionId, { openExternal }))) return 'no-session'
  await wait(SHOW_WAIT_MS)
  return start()
}

module.exports = { callInClaude, claudeLinkFor, newConversationLink, openInClaude, openNewConversation }
