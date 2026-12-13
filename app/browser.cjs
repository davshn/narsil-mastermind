// The window's own browser: a web view the main process lays over the map, where the page's panel says. It opens
// only web addresses (links.cjs), whether typed, followed, redirected to or in a frame; keeps its own cookies apart
// from the window's; is given no permission and saves no download; and opens a page's new windows in itself. Hidden, it keeps its page
// for the next time it opens.
'use strict'

const { webAddress } = require('./links.cjs')

const HOME = 'https://www.google.com/'
const SEARCH = 'https://www.google.com/search?q='
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i
const SCHEME = /^[a-z][a-z0-9+.-]*:(?!\d)/i

/**
 * What a typed address opens: a web address as written, a bare host over https (http for this computer), any other
 * text searched. A single word with another scheme (`file:`, `javascript:`) opens nothing; words with spaces are a
 * search even when the first ends in a colon, as a pasted error message does.
 */
function typedAddress(text) {
  if (typeof text !== 'string') return undefined
  const typed = text.trim()
  if (!typed) return undefined
  if (LOCAL.test(typed)) return webAddress(`http://${typed}`)
  if (SCHEME.test(typed) && !/\s/.test(typed)) return webAddress(typed)
  if (!/\s/.test(typed) && /^[^/]+\.[^/]+/.test(typed)) return webAddress(`https://${typed}`)
  return `${SEARCH}${encodeURIComponent(typed)}`
}

// A page's own frames also load blank, inline and in-memory documents; the page itself only web addresses.
const FRAME_SCHEMES = /^(about|data|blob):/i
const isAllowed = (url, isMainFrame) => webAddress(url) !== undefined || (!isMainFrame && FRAME_SCHEMES.test(String(url)))

function createBrowser({ host, createView, onState }) {
  let view
  let isOpen = false

  const state = () => {
    const contents = view.webContents
    return {
      isOpen,
      url: contents.getURL(),
      title: contents.getTitle(),
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward(),
      isLoading: contents.isLoading(),
    }
  }
  const tell = () => {
    if (view !== undefined && !view.webContents.isDestroyed()) onState(state())
  }

  function make() {
    view = createView()
    const contents = view.webContents
    contents.setWindowOpenHandler(({ url }) => {
      const address = webAddress(url)
      if (address !== undefined) void contents.loadURL(address).catch(() => {})
      return { action: 'deny' }
    })
    for (const name of ['will-navigate', 'will-redirect', 'will-frame-navigate']) {
      contents.on(name, event => {
        if (!isAllowed(event.url, event.isMainFrame !== false)) event.preventDefault()
      })
    }
    for (const name of ['did-navigate', 'did-navigate-in-page', 'page-title-updated', 'did-start-loading', 'did-stop-loading']) {
      contents.on(name, tell)
    }
    host.addChildView(view)
  }

  return {
    async open() {
      const isNew = view === undefined
      if (isNew) make()
      isOpen = true
      view.setVisible(true)
      if (isNew) await view.webContents.loadURL(HOME).catch(() => {})
      tell()
    },
    async go(text) {
      const address = view === undefined ? undefined : typedAddress(text)
      if (address === undefined) return false
      await view.webContents.loadURL(address).catch(() => {})
      return true
    },
    back() {
      if (view?.webContents.navigationHistory.canGoBack()) view.webContents.navigationHistory.goBack()
    },
    forward() {
      if (view?.webContents.navigationHistory.canGoForward()) view.webContents.navigationHistory.goForward()
    },
    reload() {
      view?.webContents.reload()
    },
    hide() {
      if (view === undefined) return
      isOpen = false
      view.setVisible(false)
      tell()
    },
    destroy() {
      if (view === undefined) return
      const contents = view.webContents
      view = undefined
      isOpen = false
      if (!contents.isDestroyed()) contents.close()
    },
    place(bounds) {
      if (view === undefined) return
      const rounded = {}
      for (const key of ['x', 'y', 'width', 'height']) rounded[key] = Math.round(Number(bounds?.[key]))
      if (Object.values(rounded).some(n => !Number.isFinite(n) || n < 0)) return
      view.setBounds(rounded)
    },
  }
}

/** What the browser's session never does: every permission a page asks for is refused, and every download cancelled. */
function lockSession(pages) {
  pages.setPermissionRequestHandler((contents, permission, answer) => answer(false))
  pages.setPermissionCheckHandler(() => false)
  pages.on('will-download', event => event.preventDefault())
}

module.exports = { HOME, createBrowser, lockSession, typedAddress }
