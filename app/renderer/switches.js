// The top bar's Remote Control and Auto-fix switches, for the chosen conversation. The window reads whether each is on
// from the Claude app's record of the conversation, but cannot flip either itself: only the session's Claude has the
// app's tools for them. So a click sends the conversation a fixed message that asks for that alone, as your own
// message, and the switch waits until the app's record shows the change; the app may ask you to approve it.
export const POLL_MS = 2000
export const PENDING_MS = 120_000

export const SWITCHES = {
  remote: {
    label: 'Control remoto',
    ask: isOn =>
      `${isOn ? 'Activa' : 'Desactiva'} el control remoto de esta sesión: llama a mcp__ccd_session_mgmt__set_remote_control con session_id "self" y enabled ${isOn}.`,
  },
  autofix: {
    label: 'Auto-fix',
    ask: isOn =>
      `${isOn ? 'Activa' : 'Desactiva'} el Auto-fix del pull request de esta sesión: lee su URL con mcp__ccd_pr__get_status y llama a mcp__ccd_pr__set_monitor con esa url, auto_fix ${isOn} y address_comments ${isOn}. Si la sesión no tiene un pull request, dilo.`,
  },
}

export function switchPrompt(kind, isOn) {
  const known = Object.hasOwn(SWITCHES, kind) ? SWITCHES[kind] : undefined
  if (known === undefined || typeof isOn !== 'boolean') return undefined
  return `${known.ask(isOn)} Haz solo eso y dime cómo quedó.`
}

/**
 * How a switch shows: `read` is what the app's record says (`null` when it cannot tell, `undefined` with no
 * conversation chosen), `pending` the change asked and when, `now` the time.
 */
export function switchView(kind, read, pending, now) {
  const off = title => ({ isOn: false, isDisabled: true, isBusy: false, title })
  if (read === undefined) return off('Elige una conversación.')
  if (read === null) return off('No se sabe: la app de Claude no guarda el estado de esta conversación donde la ventana lo lee.')
  const value = kind === 'remote' ? read.remote : read.autoFix
  if (value === null) return off('Esta conversación no tiene un pull request abierto.')
  if (pending !== undefined && pending.isOn !== value && now - pending.at < PENDING_MS) {
    return { isOn: pending.isOn, isDisabled: false, isBusy: true, title: `Esperando a que Claude lo ${pending.isOn ? 'active' : 'desactive'}…` }
  }
  const where = kind === 'autofix' && Number.isInteger(read.pr) ? ` en el pull request #${read.pr}` : ''
  return {
    isOn: value,
    isDisabled: false,
    isBusy: false,
    title: `${SWITCHES[kind].label} ${value ? 'activado' : 'desactivado'}${where}. Pulsa para ${value ? 'desactivarlo' : 'activarlo'}.`,
  }
}

export function setupSwitches(api, byId, chosen, tell) {
  const pending = new Map()
  let read
  let readFor

  const show = () => {
    const sessionId = chosen()?.sessionId
    for (const kind of Object.keys(SWITCHES)) {
      const view = switchView(kind, sessionId === readFor ? read : undefined, pending.get(`${sessionId}:${kind}`), Date.now())
      const button = byId(`switch-${kind}`)
      button.setAttribute('aria-checked', String(view.isOn))
      button.setAttribute('aria-busy', String(view.isBusy))
      button.disabled = view.isDisabled
      button.title = view.title
    }
  }

  const refresh = async () => {
    const sessionId = chosen()?.sessionId
    const value = sessionId === undefined ? undefined : ((await api.switches(sessionId).catch(() => null)) ?? null)
    if (chosen()?.sessionId !== sessionId) return
    read = value
    readFor = sessionId
    show()
  }

  for (const kind of Object.keys(SWITCHES)) {
    byId(`switch-${kind}`).addEventListener('click', async () => {
      const session = chosen()
      if (session === undefined) return
      const view = switchView(kind, session.sessionId === readFor ? read : undefined, pending.get(`${session.sessionId}:${kind}`), Date.now())
      if (view.isDisabled || view.isBusy) return
      const isQueued = await api.prompt(session.sessionId, switchPrompt(kind, !view.isOn))
      if (isQueued === null) return tell('No se pudo enviar: el hub no respondió.')
      pending.set(`${session.sessionId}:${kind}`, { isOn: !view.isOn, at: Date.now() })
      tell('Se lo pedí a Claude en la conversación elegida; la app puede pedirte que lo apruebes.')
      show()
    })
  }
  setInterval(() => void refresh(), POLL_MS)
  void refresh()
  return refresh
}
