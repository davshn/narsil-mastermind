// What a tool called with $.tool.call answered.

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object'

/** The text a tool call answered with: core's joined text, or the hook's own result. */
export function answerText(done: Record<string, unknown>): string {
  if (typeof done.text === 'string') return done.text
  const { result } = done
  if (typeof result === 'string') return result
  const blocks = Array.isArray(result) ? result : isRecord(result) && Array.isArray(result.content) ? (result.content as unknown[]) : []
  return blocks.map(block => (isRecord(block) && typeof block.text === 'string' ? block.text : '')).join('')
}

/** Why the tool did not do what was asked, undefined when it did: a refusal is a deny, and a tool's own error an answer marked isError. */
export function refusalOf(done: Record<string, unknown>): string | undefined {
  if (typeof done.deny === 'string' && done.deny) return done.deny
  const isError = done.isError === true || (isRecord(done.result) && done.result.isError === true)
  return isError ? answerText(done) || 'it answered with an error' : undefined
}
