// The window's own browser: a web view laid over the map, its address bar and its buttons.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import browserModule from '../browser.cjs'

const { HOME, createBrowser, typedAddress } = browserModule

function fakeView() {
  const calls = []
  const listeners = {}
  let openHandler
  let url = ''
  const history = { back: false, forward: false }
  const webContents = {
    loadURL: async address => {
      calls.push(['load', address])
      url = address
    },
    getURL: () => url,
    isDestroyed: () => false,
    close: () => calls.push(['close']),
    getTitle: () => `title of ${url}`,
    isLoading: () => false,
    reload: () => calls.push(['reload']),
    on: (name, listener) => (listeners[name] = listener),
    setWindowOpenHandler: handler => (openHandler = handler),
    navigationHistory: {
      canGoBack: () => history.back,
      canGoForward: () => history.forward,
      goBack: () => calls.push(['back']),
      goForward: () => calls.push(['forward']),
    },
  }
  return {
    calls,
    listeners,
    history,
    openHandler: details => openHandler(details),
    view: {
      webContents,
      setBounds: bounds => calls.push(['bounds', bounds]),
      setVisible: isVisible => calls.push(['visible', isVisible]),
    },
  }
}

function setup() {
  const fake = fakeView()
  const host = { added: [], addChildView: view => host.added.push(view) }
  const states = []
  let made = 0
  const browser = createBrowser({
    host,
    createView: () => {
      made += 1
      return fake.view
    },
    onState: state => states.push(state),
  })
  return { fake, host, states, browser, made: () => made }
}

test('a typed address opens as a web address; anything else is searched', () => {
  assert.equal(typedAddress('https://github.com/davshn'), 'https://github.com/davshn')
  assert.equal(typedAddress(' github.com/davshn '), 'https://github.com/davshn')
  assert.equal(typedAddress('localhost:5173/app'), 'http://localhost:5173/app')
  assert.equal(typedAddress('127.0.0.1:3000'), 'http://127.0.0.1:3000/')
  assert.equal(typedAddress('cómo validar un email'), 'https://www.google.com/search?q=c%C3%B3mo%20validar%20un%20email')
  assert.equal(typedAddress('electron'), 'https://www.google.com/search?q=electron')
  assert.equal(typedAddress('TypeError: x is undefined'), 'https://www.google.com/search?q=TypeError%3A%20x%20is%20undefined')
  assert.equal(typedAddress('note: electron views'), 'https://www.google.com/search?q=note%3A%20electron%20views')
  for (const text of ['', '   ', undefined, 42, 'javascript:alert(1)', 'file:///C:/Windows', 'https://user:pass@example.com/']) {
    assert.equal(typedAddress(text), undefined, String(text))
  }
})

test('opening shows the view once, at the home page, and placing it moves it where the panel is', async () => {
  const { fake, host, browser, made } = setup()
  await browser.open()
  await browser.open()
  assert.equal(made(), 1)
  assert.deepEqual(host.added, [fake.view])
  assert.deepEqual(fake.calls.filter(c => c[0] === 'load'), [['load', HOME]])

  browser.place({ x: 10.4, y: 20.6, width: 800.2, height: 500.7 })
  assert.deepEqual(fake.calls.at(-1), ['bounds', { x: 10, y: 21, width: 800, height: 501 }])
  browser.place({ x: 0, y: 0, width: -5, height: 'x' })
  assert.deepEqual(fake.calls.at(-1), ['bounds', { x: 10, y: 21, width: 800, height: 501 }])
})

test('the address bar, back, forward and reload go to the view; hiding keeps its page for next time', async () => {
  const { fake, browser } = setup()
  await browser.open()
  assert.equal(await browser.go('localhost:5173'), true)
  assert.equal(await browser.go('file:///C:/x'), false)
  fake.history.back = true
  browser.back()
  browser.forward()
  browser.reload()
  browser.hide()
  await browser.open()
  assert.deepEqual(fake.calls.filter(c => c[0] !== 'bounds'), [
    ['visible', true],
    ['load', HOME],
    ['load', 'http://localhost:5173/'],
    ['back'],
    ['reload'],
    ['visible', false],
    ['visible', true],
  ])
})

test('the page hears where the view is, and leaving the web is refused', async () => {
  const { fake, states, browser } = setup()
  await browser.open()
  fake.listeners['did-navigate']()
  assert.deepEqual(states.at(-1), { isOpen: true, url: HOME, title: `title of ${HOME}`, canGoBack: false, canGoForward: false, isLoading: false })

  let isPrevented = false
  fake.listeners['will-navigate']({ url: 'file:///C:/Windows/win.ini', preventDefault: () => (isPrevented = true) })
  assert.equal(isPrevented, true)
  isPrevented = false
  fake.listeners['will-navigate']({ url: 'https://example.com/', preventDefault: () => (isPrevented = true) })
  assert.equal(isPrevented, false)
  for (const url of ['about:blank', 'about:srcdoc', 'data:text/html,<p>x</p>', 'blob:https://example.com/1']) {
    isPrevented = false
    fake.listeners['will-frame-navigate']({ url, isMainFrame: false, preventDefault: () => (isPrevented = true) })
    assert.equal(isPrevented, false, url)
    fake.listeners['will-frame-navigate']({ url, isMainFrame: true, preventDefault: () => (isPrevented = true) })
    assert.equal(isPrevented, true, url)
  }
  isPrevented = false
  fake.listeners['will-frame-navigate']({ url: 'ms-settings:privacy', isMainFrame: false, preventDefault: () => (isPrevented = true) })
  assert.equal(isPrevented, true)
  for (const name of ['will-redirect', 'will-frame-navigate']) {
    isPrevented = false
    fake.listeners[name]({ url: 'ms-settings:privacy', preventDefault: () => (isPrevented = true) })
    assert.equal(isPrevented, true, name)
    isPrevented = false
    fake.listeners[name]({ url: 'https://example.com/next', preventDefault: () => (isPrevented = true) })
    assert.equal(isPrevented, false, name)
  }
})

test('closing the window closes the view, and nothing is said of it after', async () => {
  const { fake, states, browser } = setup()
  await browser.open()
  const said = states.length
  browser.destroy()
  browser.destroy()
  fake.listeners['did-navigate']()
  assert.equal(states.length, said)
  assert.deepEqual(fake.calls.filter(c => c[0] === 'close'), [['close']])
  assert.equal(await browser.go('github.com'), false)
})

test('a page that opens a new window opens it in the view instead, only a web address', async () => {
  const { fake, browser } = setup()
  await browser.open()
  assert.deepEqual(fake.openHandler({ url: 'https://example.com/login' }), { action: 'deny' })
  assert.deepEqual(fake.openHandler({ url: 'ms-settings:privacy' }), { action: 'deny' })
  assert.deepEqual(fake.calls.filter(c => c[0] === 'load').map(c => c[1]), [HOME, 'https://example.com/login'])
})

test('nothing happens to a browser never opened', async () => {
  const { browser, made } = setup()
  browser.back()
  browser.forward()
  browser.reload()
  browser.hide()
  browser.place({ x: 0, y: 0, width: 10, height: 10 })
  assert.equal(await browser.go('github.com'), false)
  assert.equal(made(), 0)
})

// Electron's session, standing in: it keeps the handlers and listeners it is given.
function fakeSession() {
  const kept = { listeners: {} }
  return {
    kept,
    setPermissionRequestHandler: handler => (kept.request = handler),
    setPermissionCheckHandler: handler => (kept.check = handler),
    on: (name, listener) => (kept.listeners[name] = listener),
  }
}

test("the browser's session refuses every permission a page asks for", () => {
  const pages = fakeSession()
  browserModule.lockSession(pages)

  for (const permission of ['media', 'geolocation', 'notifications', 'clipboard-read', 'fullscreen']) {
    const answers = []
    pages.kept.request({}, permission, answer => answers.push(answer))
    assert.deepEqual(answers, [false], permission)
    assert.equal(pages.kept.check({}, permission), false, permission)
  }
})

test("the browser's session cancels every download: a page saves nothing to the disk", () => {
  const pages = fakeSession()
  browserModule.lockSession(pages)

  let prevented = 0
  const item = { cancelled: 0, cancel: () => item.cancelled++, setSavePath: () => assert.fail('a save path was set') }
  pages.kept.listeners['will-download']({ preventDefault: () => prevented++ }, item, {})

  assert.equal(prevented, 1)
})
