// The window's own guess at your next message, shown dim in its chat box. The Claude app gets its guess from the
// engine on a channel no hook hears, so after each turn of the main conversation the mod asks Haiku for one, from
// what you said and what Claude answered; one call per turn, counted in the session's cost.
import type { ModelCompleteRequest, ModelCompleteResult } from 'claude-code'

/** One completion, as `$.model.complete` runs it. */
export type Complete = (request: ModelCompleteRequest) => Promise<ModelCompleteResult>

export const SUGGEST_MODEL = 'haiku'
export const SUGGEST_MAX = 120
const SAID_MAX = 2000
const ANSWER_MAX = 4000

const SYSTEM = [
  "You guess the user's next message to a coding assistant, from their last message and the assistant's answer.",
  "Reply with that message only: one short line in the user's language, under 120 characters, no quotes, no explanation.",
  'If the answer asks the user something, reply with the answer the user would most likely give.',
  'Reply NONE when there is no likely next message.',
].join(' ')

const tail = (text: string, max: number) => (text.length > max ? text.slice(-max) : text)

/** What Haiku reads: your last message and Claude's answer, each cut to its end when long. */
export function suggestPrompt(said: string, answer: string): string {
  return `The user said:\n${tail(said.trim(), SAID_MAX)}\n\nThe assistant answered:\n${tail(answer.trim(), ANSWER_MAX)}`
}

/** The guess as the chat box takes it: its first line without quotes; none for NONE, an empty or an overlong one. */
export function suggestionOf(text: string): string | undefined {
  const line = (text.trim().split(/\r?\n/)[0] ?? '').trim().replace(/^["'«“]+|["'»”]+$/g, '').trim()
  if (!line || /^none\.?$/i.test(line) || line.length > SUGGEST_MAX) return undefined
  return line
}

/** Asks Haiku for your next message; none when it fails, declines or has nothing to go on. */
export async function guessNext(complete: Complete, said: string, answer: string): Promise<string | undefined> {
  if (!said.trim() || !answer.trim()) return undefined
  const reply = await complete({ model: SUGGEST_MODEL, system: SYSTEM, prompt: suggestPrompt(said, answer), maxTokens: 80, thinking: false })
  return reply.isAnswered ? suggestionOf(reply.text) : undefined
}
