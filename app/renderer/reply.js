// When the window opens the microphone by itself for your reply: once it has read the
// answer to a message you dictated to the session it shows. Not after a message you
// typed (here or in Claude), not while muted, and not while an ask holds the voice
// (it waits for «Confirmo» or a dictated answer). No DOM: app.js applies it.

export function createReplier() {
  // The last text the window dictated to each session.
  const dictatedTo = new Map()
  // The session whose answer, to a dictated message, is being read.
  let pending

  return {
    /** A dictation the window sent to a session. */
    dictated(sessionId, text) {
      dictatedTo.set(sessionId, text.trim())
    },
    /** New answers of the session shown were queued to be read: whether your last message there was dictated. */
    answered(sessionId, chat) {
      const yours = chat.filter(entry => entry.from === 'you').at(-1)
      const wasDictated = yours !== undefined && typeof yours.text === 'string' && dictatedTo.get(sessionId) === yours.text.trim()
      pending = wasDictated ? sessionId : undefined
    },
    /** The window stopped reading: whether to open the microphone for your reply now. Answers once. */
    idle({ shown, isMuted, isHeld }) {
      const isReply = pending !== undefined && pending === shown && !isMuted && !isHeld
      pending = undefined
      return isReply
    },
    /** The reading was cut (muted, stopped): no reply opens for it. */
    drop() {
      pending = undefined
    },
  }
}
