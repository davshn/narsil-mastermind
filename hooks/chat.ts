// The window's chat rebuilt from the conversation itself, for a hub that holds none for the session (a new hub, a
// conversation resumed, one started before Mastermind): each message of yours and the last answer of each turn, as
// turn.start and turn.complete add them live. Pure: register.tsx reads the messages and sends the result.

export type ChatEntry = { from: 'you' | 'claude'; text: string }
type Message = { role: 'user' | 'assistant'; text: string; toolResults?: readonly unknown[] }

// As many as the hub keeps.
export const CHAT_KEPT = 200
const REMINDER = /<system-reminder>[\s\S]*?<\/system-reminder>/g
// What the engine writes as a user message that is not one of yours.
const NOT_YOURS = [/^</, /^This session is being continued from a previous conversation/]

// A user message that starts a turn: yours with its text, or the engine's (a task's notification starts a turn of
// its own, whose answer the chat shows); undefined for a tool's result or a reminder inside a turn.
function turnOpener(message: Message): { text?: string } | undefined {
  if (message.toolResults?.length) return undefined
  const text = message.text.replace(REMINDER, '').trim()
  if (!text) return undefined
  return NOT_YOURS.some(pattern => pattern.test(text)) ? {} : { text }
}

// Under the hub's limit for a request body, with room for the rest of it.
export const SEED_MAX_CHARS = 900_000

/** The newest entries whose JSON fits in SEED_MAX_CHARS, so the hub takes the seed. */
export function fitting(entries: readonly ChatEntry[], maxChars = SEED_MAX_CHARS): ChatEntry[] {
  const kept = [...entries]
  let size = JSON.stringify(kept).length
  while (kept.length > 0 && size > maxChars) size -= JSON.stringify(kept.shift()).length + 1
  return kept
}

/** Your messages and each turn's last answer, the newest CHAT_KEPT; a turn still running has no answer yet. */
export function chatFromMessages(messages: readonly Message[], options: { isTurnRunning?: boolean } = {}): ChatEntry[] {
  const chat: ChatEntry[] = []
  let answer: string | undefined
  const closeTurn = () => {
    if (answer !== undefined) chat.push({ from: 'claude', text: answer })
    answer = undefined
  }
  for (const message of messages) {
    if (message.role === 'assistant') {
      const text = message.text.trim()
      if (text) answer = text
      continue
    }
    const opener = turnOpener(message)
    if (opener === undefined) continue
    closeTurn()
    if (opener.text !== undefined) chat.push({ from: 'you', text: opener.text })
  }
  if (!options.isTurnRunning) closeTurn()
  return chat.slice(-CHAT_KEPT)
}
