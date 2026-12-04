// The page's only way out: the seven calls of bridge.cjs, by name, and the
// voice (what it hears, and the microphone button). Runs sandboxed; the token,
// the Gemini key and every check stay in the main process.
'use strict'

const { contextBridge, ipcRenderer } = require('electron')

const call = name => (...args) => ipcRenderer.invoke(`hub:${name}`, ...args)

contextBridge.exposeInMainWorld('mastermind', {
  sessions: call('sessions'),
  events: call('events'),
  chat: call('chat'),
  asks: call('asks'),
  prompt: call('prompt'),
  reply: call('reply'),
  project: call('project'),
  voice: {
    state: () => ipcRenderer.invoke('voice:state'),
    dictate: () => ipcRenderer.invoke('voice:dictate'),
    // Calls back with each voice event; returns how to stop.
    listen: callback => {
      const listener = (_, event) => callback(event)
      ipcRenderer.on('voice', listener)
      return () => ipcRenderer.removeListener('voice', listener)
    },
  },
})
