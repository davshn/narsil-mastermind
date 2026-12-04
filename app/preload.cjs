// The page's only way out: the seven calls of bridge.cjs, by name. Runs
// sandboxed; the token and every check stay in the main process.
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
})
