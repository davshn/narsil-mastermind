// The page's only way out: the sixteen calls of bridge.cjs, by name, and the
// voice (what it hears, the microphone button, and what it reads aloud). Runs sandboxed; the token,
// the Gemini and Fish Audio keys and every check stay in the main process.
'use strict'

const { contextBridge, ipcRenderer, webUtils } = require('electron')

const call = name => (...args) => ipcRenderer.invoke(`hub:${name}`, ...args)

contextBridge.exposeInMainWorld('mastermind', {
  sessions: call('sessions'),
  events: call('events'),
  chat: call('chat'),
  asks: call('asks'),
  prompt: call('prompt'),
  decide: call('decide'),
  reply: call('reply'),
  choose: call('choose'),
  forget: call('forget'),
  live: call('live'),
  commands: call('commands'),
  queue: call('queue'),
  unqueue: call('unqueue'),
  stop: call('stop'),
  archive: call('archive'),
  project: call('project'),
  audit: call('audit'),
  // Calls back with the session the window is asked to show (idea or orchestrator mode opened there).
  onFocus: callback => {
    const listener = (_, sessionId) => callback(sessionId)
    ipcRenderer.on('focus', listener)
    return () => ipcRenderer.removeListener('focus', listener)
  },
  // Brings the Claude app to the front, for a card of its own that waits for a click.
  showClaude: () => ipcRenderer.invoke('claude:front'),
  // Opens a session in the Claude app (Conversaciones' arrow): true once Windows took the link.
  openInClaude: sessionId => ipcRenderer.invoke('claude:open', sessionId),
  // The window's own browser, laid over the map: open shows it, place moves it where the panel is, onState hears
  // its address, title and history.
  browser: {
    open: () => ipcRenderer.invoke('browser:open'),
    go: text => ipcRenderer.invoke('browser:go', String(text ?? '')),
    back: () => ipcRenderer.invoke('browser:back'),
    forward: () => ipcRenderer.invoke('browser:forward'),
    reload: () => ipcRenderer.invoke('browser:reload'),
    hide: () => ipcRenderer.invoke('browser:hide'),
    place: bounds => ipcRenderer.invoke('browser:place', bounds),
    onState: listener => {
      const heard = (event, state) => listener(state)
      ipcRenderer.on('browser', heard)
      return () => ipcRenderer.removeListener('browser', heard)
    },
  },
  // The camera: the window's CPU as a share of the computer (null when unknown), and whether the camera is on, so the
  // window keeps reading the hand when it is behind others.
  camera: {
    cpu: () => ipcRenderer.invoke('camera:cpu'),
    running: isOn => ipcRenderer.invoke('camera:running', isOn === true),
  },
  // Windows' Magnifier, zoomed by an L on each hand: one of its steps 'in' or 'out', or back to 100 % and closed.
  magnifier: {
    step: direction => ipcRenderer.invoke('magnifier:step', direction),
    reset: () => ipcRenderer.invoke('magnifier:reset'),
  },
  // Whether Remote Control and Auto-fix are on for a conversation: { remote, autoFix, pr? }, or null when unknown.
  switches: sessionId => ipcRenderer.invoke('switches:read', sessionId),
  // The window's own terminal: open starts PowerShell in a folder (or keeps the running one), restart starts it
  // again; onData and onExit hear its output and its end.
  terminal: {
    open: options => ipcRenderer.invoke('terminal:open', options),
    restart: options => ipcRenderer.invoke('terminal:restart', options),
    write: data => ipcRenderer.invoke('terminal:write', String(data ?? '')),
    resize: (cols, rows) => ipcRenderer.invoke('terminal:resize', cols, rows),
    close: () => ipcRenderer.invoke('terminal:close'),
    onData: listener => {
      const heard = (event, data) => listener(data)
      ipcRenderer.on('terminal:data', heard)
      return () => ipcRenderer.removeListener('terminal:data', heard)
    },
    onExit: listener => {
      const heard = (event, end) => listener(end)
      ipcRenderer.on('terminal:exit', heard)
      return () => ipcRenderer.removeListener('terminal:exit', heard)
    },
  },
  // A chat message or code block written to the clipboard; resolves whether it was.
  copy: text => ipcRenderer.invoke('clipboard:copy', String(text ?? '')),
  // A chat link opened in the default browser, only when it is a web address; resolves whether it opened.
  openLink: address => ipcRenderer.invoke('link:open', String(address ?? '')),
  // Files for the next message, each answered { path, name, size } or { error }: pick opens the file dialog,
  // add takes a dropped or pasted file (by its path on disk, or as an image's bytes when it has none).
  attach: {
    pick: room => ipcRenderer.invoke('attach:pick', room),
    add: async file => {
      const source = webUtils.getPathForFile(file)
      if (source) return ipcRenderer.invoke('attach:file', source)
      return ipcRenderer.invoke('attach:image', new Uint8Array(await file.arrayBuffer()), file.type)
    },
    // By voice: a screenshot of what was said, or a file found by its name ({ name, place?, repo? }); several fits
    // come back as { choices: [{ id, … }] }, and the id picked is taken or attached.
    screenshot: target => ipcRenderer.invoke('attach:screenshot', target),
    screenshotOf: id => ipcRenderer.invoke('attach:screenshot-of', id),
    find: query => ipcRenderer.invoke('attach:find', query),
    found: id => ipcRenderer.invoke('attach:found', id),
  },
  // The files a session wrote or sent you, for Archivos: list answers [{ path, name, folder, at, via, size, kind,
  // canOpen }]; the rest take the session and one of those paths. preview answers { kind, text?, src?, isCut? }.
  files: {
    list: sessionId => ipcRenderer.invoke('files:list', String(sessionId ?? '')),
    preview: (sessionId, file) => ipcRenderer.invoke('files:preview', String(sessionId ?? ''), String(file ?? '')),
    reveal: (sessionId, file) => ipcRenderer.invoke('files:reveal', String(sessionId ?? ''), String(file ?? '')),
    open: (sessionId, file) => ipcRenderer.invoke('files:open', String(sessionId ?? ''), String(file ?? '')),
    save: (sessionId, file) => ipcRenderer.invoke('files:save', String(sessionId ?? ''), String(file ?? '')),
  },
  // The repositories a conversation can be opened in: [{ name, path }].
  repos: () => ipcRenderer.invoke('repos:list'),
  // A new conversation in a repository of repos(), as a draft of the Claude app with what it is for; resolves whether it opened.
  newConversation: (folder, prompt) => ipcRenderer.invoke('claude:new', String(folder ?? ''), String(prompt ?? '')),
  // Sends the draft the Claude app shows: 'sent', 'not-front' when Claude's window could not come to the front, else false.
  sendDraft: () => ipcRenderer.invoke('claude:send-draft'),
  // A voice call in a session, clicking the marked call button: { outcome, difference? }, the outcome one of 'started',
  // 'no-mark', 'no-session', 'not-front', 'resized', 'changed', 'moved' (nothing clicked) or 'failed'.
  callClaude: sessionId => ipcRenderer.invoke('claude:call', String(sessionId ?? '')),
  // Starts (true) or stops reading how loud the Claude app sounds, for the voice band during a call.
  claudeLevel: isOn => ipcRenderer.invoke('claude:level', isOn === true),
  // Calls back with each level (0 to 1) of the Claude app's sound while it is read.
  onClaudeLevel: callback => {
    const listener = (_, value) => callback(value)
    ipcRenderer.on('claude-level', listener)
    return () => ipcRenderer.removeListener('claude-level', listener)
  },
  // Marks the call button under the mouse in Claude's window: 'marked', 'not-on-claude', 'too-plain', else false.
  markCallButton: () => ipcRenderer.invoke('claude:mark-call'),
  // Resolves true once the window is shown (it loads hidden while it is placed), false if it closes first.
  whenShown: () => ipcRenderer.invoke('window:shown'),
  // Calls back with { type: 'away', leftAt } when you leave the computer and { type: 'back' } when you return.
  onPresence: callback => {
    const listener = (_, event) => callback(event)
    ipcRenderer.on('presence', listener)
    return () => ipcRenderer.removeListener('presence', listener)
  },
  voice: {
    state: () => ipcRenderer.invoke('voice:state'),
    // { reply: true }: the microphone opened by itself for a reply, only when no dictation goes on.
    dictate: options => ipcRenderer.invoke('voice:dictate', { reply: options?.reply === true }),
    // Mutes the microphone (true) or turns it back on (false), kept across restarts; answers the voice's state.
    mute: isOn => ipcRenderer.invoke('voice:mute', isOn === true),
    // Tells the voice whether the page is reading aloud, so "Narsil" in its own voice opens nothing.
    speaking: isOn => ipcRenderer.invoke('voice:speaking', isOn === true),
    // Tells the voice the piece the page starts playing, so "Narsil" in it opens nothing.
    saying: text => ipcRenderer.invoke('voice:saying', String(text ?? '')),
    // Fish Audio's voice for a piece of text: { audio, tier? } (base64 MP3) or { error, message?, tier? };
    // tier 'paid' when the paid model read it.
    say: text => ipcRenderer.invoke('voice:say', text),
    // Calls back with each voice event; returns how to stop.
    listen: callback => {
      const listener = (_, event) => callback(event)
      ipcRenderer.on('voice', listener)
      return () => ipcRenderer.removeListener('voice', listener)
    },
  },
})
