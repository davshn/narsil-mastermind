// What the window reads aloud of an answer. Read whole, an answer brings its titles, paths and lists into the voice,
// so after each turn of the main conversation the mod asks Haiku for a short spoken summary while the window is open;
// one call per turn, counted in the session's cost. A report is not summarized: the window reads its own lines.
import type { Complete } from './suggest'

export const SPEAK_MODEL = 'haiku'
export const SPOKEN_MAX = 600
const HEAD_MAX = 4000
const TAIL_MAX = 2000

const SYSTEM = [
  "You turn a coding assistant's answer into what a voice reads aloud to its user.",
  'Reply with one to three short sentences in the language of the answer: what was done or found, and any question',
  'the answer asks the user, kept as a question.',
  'No headings, lists, Markdown, code, file paths, file names, links or identifiers: say what they are about instead.',
  'Reply NONE when there is nothing worth saying.',
].join(' ')

/** What Haiku reads: the answer, its start and its end when it is long. */
export function speakPrompt(answer: string): string {
  const text = answer.trim()
  const kept = text.length > HEAD_MAX + TAIL_MAX ? `${text.slice(0, HEAD_MAX)}\n…\n${text.slice(-TAIL_MAX)}` : text
  return `The assistant answered:\n${kept}`
}

/** The summary as the window reads it: on one line without quotes; none for NONE, an empty or an overlong one. */
export function spokenOf(text: string): string | undefined {
  const line = text.replace(/\s+/g, ' ').trim().replace(/^["'«“]+|["'»”]+$/g, '').trim()
  if (!line || /^none\.?$/i.test(line) || line.length > SPOKEN_MAX) return undefined
  return line
}

/** Asks Haiku for the answer's spoken summary; none when it fails, declines or the answer is empty. */
export async function spokenSummary(complete: Complete, answer: string): Promise<string | undefined> {
  if (!answer.trim()) return undefined
  const reply = await complete({ model: SPEAK_MODEL, system: SYSTEM, prompt: speakPrompt(answer), maxTokens: 300, thinking: false })
  return reply.isAnswered ? spokenOf(reply.text) : undefined
}
