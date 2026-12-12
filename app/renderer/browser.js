// The window's own browser panel over the map: the top bar's button opens and closes it, its bar goes back, forward,
// reloads and takes an address or a search, and the main process lays the web view where the panel's view area is.
// The web view covers anything under it, so while a permission or question waits on the map, the briefing shows or a
// top bar menu is open, the panel steps aside and comes back once they are gone.
export function setupBrowser(api, byId) {
  const panel = byId('browser')
  const area = byId('browser-view')
  const address = byId('browser-address')
  const back = byId('browser-back')
  const forward = byId('browser-forward')
  const toggle = byId('open-browser')
  const asks = byId('asks')
  const briefing = byId('briefing')
  let isWanted = false

  const place = () => {
    if (panel.hidden) return
    const box = area.getBoundingClientRect()
    void api.browser.place({ x: box.left, y: box.top, width: box.width, height: box.height })
  }
  new ResizeObserver(place).observe(area)
  window.addEventListener('resize', place)

  const menus = [...document.querySelectorAll('.top-menu')]
  const isBlocked = () => asks.childElementCount > 0 || !briefing.hidden || menus.some(menu => !menu.hidden)
  const apply = async () => {
    const isShown = isWanted && !isBlocked()
    toggle.classList.toggle('on', isWanted)
    toggle.setAttribute('aria-pressed', String(isWanted))
    toggle.title = isWanted && !isShown ? 'El navegador vuelve cuando respondas lo que espera en el mapa' : 'Abrir el navegador sobre el mapa'
    if (isShown === !panel.hidden) return
    panel.hidden = !isShown
    if (!isShown) return api.browser.hide()
    place()
    await api.browser.open()
    place()
  }
  new MutationObserver(() => void apply()).observe(asks, { childList: true })
  for (const shown of [briefing, ...menus]) new MutationObserver(() => void apply()).observe(shown, { attributes: true, attributeFilter: ['hidden'] })

  toggle.addEventListener('click', () => {
    isWanted = !isWanted
    if (isWanted) window.dispatchEvent(new CustomEvent('tool-panel', { detail: 'browser' }))
    void apply()
  })
  window.addEventListener('tool-panel', event => {
    if (event.detail === 'browser' || !isWanted) return
    isWanted = false
    void apply()
  })
  byId('browser-close').addEventListener('click', () => {
    isWanted = false
    void apply()
  })
  back.addEventListener('click', () => void api.browser.back())
  forward.addEventListener('click', () => void api.browser.forward())
  byId('browser-reload').addEventListener('click', () => void api.browser.reload())
  byId('browser-bar').addEventListener('submit', async event => {
    event.preventDefault()
    if (await api.browser.go(address.value)) address.blur()
  })
  address.addEventListener('focus', () => address.select())

  api.browser.onState(state => {
    if (document.activeElement !== address) address.value = state.url
    back.disabled = !state.canGoBack
    forward.disabled = !state.canGoForward
    panel.classList.toggle('loading', state.isLoading)
    panel.title = state.title
  })
}
