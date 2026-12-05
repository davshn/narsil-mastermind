// The model and effort of the session shown, chosen from Narsil at the center of the map. The session's mod sends
// them with each step of its main conversation from its next answer on; the app's own model setting stays as it is.
// No DOM: app.js draws the panel.

/** The models to choose, the session's own first: ids as the app's model picker names them. */
export const MODELS = Object.freeze([
  { id: '', name: 'El de la sesión' },
  { id: 'claude-opus-5-5', name: 'Opus 5.5' },
  { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5' },
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5' },
  { id: 'claude-fable-5-2', name: 'Fable 5.2' },
  { id: 'claude-mythos-5-2', name: 'Mythos 5.2' },
])

/** The effort levels, the session's own first. */
export const EFFORTS = Object.freeze([
  { id: '', name: 'El de la sesión' },
  { id: 'low', name: 'Bajo' },
  { id: 'medium', name: 'Medio' },
  { id: 'high', name: 'Alto' },
  { id: 'xhigh', name: 'Muy alto' },
  { id: 'max', name: 'Máximo' },
])

/** A model by its name; one the list does not hold, as it comes. A context mark ([1m]) is not part of the name. */
export function modelName(id) {
  const bare = String(id ?? '').replace(/\[[^\]]*\]$/, '')
  return MODELS.find(model => model.id !== '' && model.id === bare)?.name ?? String(id ?? '')
}

/** An effort level by its name, in lower case for a sentence. */
export function effortName(id) {
  return EFFORTS.find(effort => effort.id !== '' && effort.id === id)?.name.toLowerCase() ?? String(id ?? '')
}

/** What the session runs on now, from its report: the model and effort of its last step. */
export function nowRunning(session) {
  if (!session?.model) return 'Todavía no sé qué modelo usa: lo sabré en su próxima respuesta.'
  return session.effort ? `Ahora usa ${modelName(session.model)} con esfuerzo ${effortName(session.effort)}.` : `Ahora usa ${modelName(session.model)}.`
}

/** Where the selectors start: what the window chose for the session, else its own ('' each). */
export function picked(session) {
  const model = session?.choice?.model
  const effort = session?.choice?.effort
  return {
    model: MODELS.some(item => item.id !== '' && item.id === model) ? model : '',
    effort: EFFORTS.some(item => item.id !== '' && item.id === effort) ? effort : '',
  }
}

/** What the selectors send ({ model, effort }, null for the session's own) and what the note says of it. */
export function choiceFrom(model, effort) {
  const choice = { model: model || null, effort: effort || null }
  if (!model && !effort) return { choice, said: 'Desde su próxima respuesta vuelve a su propio modelo y esfuerzo.' }
  const runs = model ? modelName(model) : 'su propio modelo'
  const thinks = effort ? `con esfuerzo ${effortName(effort)}` : 'con su propio esfuerzo'
  return { choice, said: `Desde su próxima respuesta usa ${runs} ${thinks}.` }
}
