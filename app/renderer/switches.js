// The top bar's Remote Control and Auto-fix. The window cannot flip either itself: only the session's Claude has the
// app's tools for them. So each button's menu sends the chosen conversation a fixed message that asks for that alone,
// as your own message; the app may ask you to approve it, and the window says so while it waits.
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

export function setupSwitches(api, byId, chosen, tell) {
  const menus = []
  for (const kind of Object.keys(SWITCHES)) {
    const button = byId(`switch-${kind}`)
    const menu = byId(`switch-${kind}-menu`)
    menus.push(menu)
    button.addEventListener('click', event => {
      event.stopPropagation()
      const isOpening = menu.hidden
      for (const other of menus) other.hidden = true
      menu.hidden = !isOpening
    })
    for (const choice of menu.querySelectorAll('button[data-on]')) {
      choice.addEventListener('click', async () => {
        menu.hidden = true
        const session = chosen()
        if (session === undefined) return tell('Elige una conversación primero.')
        const isQueued = await api.prompt(session.sessionId, switchPrompt(kind, choice.dataset.on === 'true'))
        tell(isQueued === null ? 'No se pudo enviar: el hub no respondió.' : `Se lo pedí a Claude en la conversación elegida; la app puede pedirte que lo apruebes.`)
      })
    }
  }
  document.addEventListener('click', event => {
    for (const menu of menus) if (!menu.contains(event.target)) menu.hidden = true
  })
}
