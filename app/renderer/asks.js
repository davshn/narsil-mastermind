// The logic of the permission and question cards, apart from the DOM: the
// replies they send (the shapes the bridge accepts, nothing more), the
// questions they can show, and how long the session still waits for a click.

/** How long a session waits for the window's reply before showing its own prompt (the mod's VOICE_WAIT_MS). */
export const ASK_WAIT_MS = 30_000

export const ALLOW = Object.freeze({ decision: 'allow' })
/** What Claude reads when a permission is denied here. */
export const DENY = Object.freeze({ decision: 'deny', reason: 'Denied from the Narsil Mastermind window.' })

const isText = v => typeof v === 'string'

/**
 * The questions of an AskUserQuestion ask the card can show: each with its text, header, options (label and
 * description) and whether it takes several choices. Anything else the mod passed on is left out.
 */
export function questionsOf(ask) {
  if (!Array.isArray(ask?.questions)) return []
  return ask.questions.flatMap(q => {
    if (!q || !isText(q.question) || !Array.isArray(q.options)) return []
    const options = q.options.filter(o => o && isText(o.label)).map(o => ({ label: o.label, description: isText(o.description) ? o.description : '' }))
    return [{ question: q.question, header: isText(q.header) ? q.header : '', multiSelect: q.multiSelect === true, options }]
  })
}

/**
 * The answers to send, keyed by each question's text as AskUserQuestion keys them, or undefined while any
 * question has none. `picks[question]` is `{ chosen: labels[], other: text }`: a written answer replaces the
 * choice of a single question and joins the choices of a multiple one.
 */
export function answersFrom(questions, picks) {
  // Entries, not assignments: a question whose text is `__proto__` keeps its answer as its own key.
  const answers = []
  for (const q of questions) {
    const pick = picks[q.question]
    const other = pick?.other?.trim() ?? ''
    const chosen = pick?.chosen ?? []
    const parts = q.multiSelect ? [...chosen, ...(other ? [other] : [])] : other ? [other] : chosen.slice(0, 1)
    if (parts.length === 0) return undefined
    answers.push([q.question, parts.join(', ')])
  }
  return Object.fromEntries(answers)
}

/** Whole seconds until the session gives up on the window and asks natively. */
export function secondsLeft(ask, now) {
  // Open-ended: the session waits while the window is open.
  if (ask.openEnded === true) return Infinity
  if (typeof ask.openedAt !== 'number') return 0
  return Math.max(0, Math.min(ASK_WAIT_MS / 1000, Math.ceil((ask.openedAt + ASK_WAIT_MS - now) / 1000)))
}
