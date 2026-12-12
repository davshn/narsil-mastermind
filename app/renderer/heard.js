// Telling you a dictation was heard: when the session takes it (it shows in the session's chat as yours, which is
// when its turn starts or the message enters the turn under way) the window says «Recibido, arranco.». Sent while the
// session is busy, it enters that turn after the step in progress, and the window says so at once. No DOM: app.js says it.

export const STARTED = 'Recibido, arranco.'
export const QUEUED = 'Se lo paso en cuanto termine el paso en curso.'
// While a turn runs (working, or waiting on you inside it), a dictated prompt enters it after the step in progress.
const BUSY = new Set(['working', 'waiting'])
// A dictation not taken in this long is not announced any more.
const FORGET_MS = 30 * 60_000
// The hub stamps the chat with its own clock, on this same computer: a little slack for the order of the two.
const SLACK_MS = 2000

export function createHeard({ now = Date.now } = {}) {
  // Each session's dictations not yet taken, oldest first: { text, at }.
  const waiting = new Map()

  return {
    /** A dictation the window sent to a session in this status; what to say now, if anything. */
    sent(sessionId, text, status) {
      const at = now()
      const fresh = (waiting.get(sessionId) ?? []).filter(entry => at - entry.at < FORGET_MS)
      waiting.set(sessionId, [...fresh, { text: String(text).trim(), at }])
      return BUSY.has(status) ? QUEUED : undefined
    },
    /** The session's chat as read: what to say for the dictations it took since, once each. */
    chat(sessionId, chat) {
      const pending = waiting.get(sessionId)
      if (!pending?.length) return undefined
      const yours = chat.filter(entry => entry.from === 'you' && typeof entry.text === 'string')
      const left = pending.filter(sent => !yours.some(entry => entry.text.trim() === sent.text && entry.at >= sent.at - SLACK_MS))
      if (left.length === pending.length) return undefined
      if (left.length > 0) waiting.set(sessionId, left)
      else waiting.delete(sessionId)
      return STARTED
    },
  }
}
