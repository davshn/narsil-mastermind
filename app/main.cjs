// Narsil Mastermind's window: Electron's main process. It holds the way to the
// hub (hub-client.cjs, with the token) and hands the page seven checked calls
// (bridge.cjs) through the preload, one of them the project record of a
// session's folder (project.cjs). While the window is open it beats, so the
// mods wait for your reply to a permission or a question.
'use strict'

const { app, BrowserWindow, ipcMain, nativeTheme } = require('electron')
const { writeFileSync } = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const { createBridge } = require('./bridge.cjs')
const { createHubClient } = require('./hub-client.cjs')
const { createProjectReader } = require('./project.cjs')

// The hub counts the window as open for 10 s after a beat.
const BEAT_MS = 3000
const PAGE = path.join(__dirname, 'renderer', 'index.html')
const PAGE_URL = pathToFileURL(PAGE).href
// MASTERMIND_SCREENSHOT=<file.png>: draw the window, save it, and quit; no
// beat, so a check of the layout never makes a real session wait.
const SCREENSHOT = process.env.MASTERMIND_SCREENSHOT
const SCREENSHOT_DELAY_MS = Number(process.env.MASTERMIND_SCREENSHOT_DELAY_MS ?? 3000)

const hub = createHubClient()
const bridge = createBridge(hub, createProjectReader())

// Only the window's own page may call the hub.
for (const name of Object.keys(bridge)) {
  ipcMain.handle(`hub:${name}`, (event, ...args) => (event.senderFrame?.url === PAGE_URL ? bridge[name](...args) : null))
}

function openWindow() {
  const window = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: '#061114',
    title: 'Narsil Mastermind',
    show: !SCREENSHOT,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })
  // The page never leaves itself, nor opens another.
  window.webContents.on('will-navigate', event => event.preventDefault())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.loadFile(PAGE)

  if (SCREENSHOT) {
    window.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        const image = await window.webContents.capturePage()
        writeFileSync(SCREENSHOT, image.toPNG())
        app.quit()
      }, SCREENSHOT_DELAY_MS)
    })
    return
  }

  void hub.beat()
  const beat = setInterval(() => void hub.beat(), BEAT_MS)
  window.on('closed', () => clearInterval(beat))
}

// The concept is dark only; the map's drawing follows the page's color scheme.
nativeTheme.themeSource = 'dark'
app.whenReady().then(openWindow)
app.on('window-all-closed', () => app.quit())
