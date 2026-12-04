// Narsil Mastermind's window. This first version opens the page and nothing else.
'use strict'

const { app, BrowserWindow } = require('electron')
const path = require('node:path')

function openWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    backgroundColor: '#020809',
    title: 'Narsil Mastermind',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  window.loadFile(path.join(__dirname, 'index.html'))
}

app.whenReady().then(openWindow)
app.on('window-all-closed', () => app.quit())
