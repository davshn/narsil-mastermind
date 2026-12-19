// Narsil Mastermind's window: Electron's main process. It holds the way to the
// hub (hub-client.cjs, with the token) and hands the page eight checked calls
// (bridge.cjs) through the preload, one of them the project record of a
// session's folder (project.cjs). While the window is open it beats, so the
// mods wait for your reply to a permission or a question, and it listens
// (voice/): the ear for "Narsil" and "Confirmo", Gemini for dictations and
// for the voice that reads aloud.
'use strict'

const { app, BrowserWindow, Menu, WebContentsView, clipboard, desktopCapturer, dialog, ipcMain, nativeTheme, powerMonitor, protocol, safeStorage, screen, session, shell } = require('electron')
const { promises: fsp, writeFileSync } = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { ATTACHED_MAX, attachmentsDir, createAttachments } = require('./attachments.cjs')
const { createCapture } = require('./capture.cjs')
const { createFinder } = require('./find-file.cjs')
const { createSessionFiles } = require('./session-files.cjs')
const { createBridge } = require('./bridge.cjs')
const { createBrowser, lockSession } = require('./browser.cjs')
const { createTerminal } = require('./terminal.cjs')
const { createSwitchReader, dataRoots } = require('./session-switches.cjs')
const { copyText } = require('./copy.cjs')
const { openInClaude, openNewConversation } = require('./claude-link.cjs')
const { callClaude, markCallButton, readMark, startCall } = require('./claude-call.cjs')
const { createLevelReader } = require('./claude-level.cjs')
const { webAddress } = require('./links.cjs')
const { followDaylight } = require('./daylight.cjs')
const { createAudit, nodeAuditDeps } = require('./vulns/audit.cjs')
const { createAuditWatch } = require('./vulns/watch.cjs')
const { bringToFront, followFocus } = require('./focus.cjs')
const { createHubClient, defaultStateDir } = require('./hub-client.cjs')
const { loadWindowKey } = require('./window-key.cjs')
const { isLocalDirectory, isLocalFolder } = require('./local-folder.cjs')
const { PAGE_SCHEME, PAGE_URL, pageResponse } = require('./page-protocol.cjs')
const { allowsPermission, cpuPercent } = require('./camera.cjs')
const { createMagnifier } = require('./magnifier.cjs')
const { bringClaudeForward, placeWindow, pressEnterInClaude, readScreen, saveScreen } = require('./placement.cjs')
const { followPresence } = require('./presence.cjs')
const { listRepos, projectsDir } = require('./repos.cjs')
const { createProjectReader } = require('./project.cjs')
const { createVoice } = require('./voice/controller.cjs')
const { readMuted, saveMuted } = require('./voice/muted.cjs')
const { endpointFrom, languageCodesFor, openDictation, readGeminiKey } = require('./voice/gemini.cjs')
const { createListener } = require('./voice/listener.cjs')
const { dictationVocabulary, projectNames } = require('./voice/vocabulary.cjs')
const { createSayer, readFishKey, readFishVoice, speechEndpointFrom, synthesize } = require('./voice/speech.cjs')
const { whenShown } = require('./shown.cjs')

// The hub counts the window as open for 10 s after a beat.
const BEAT_MS = 3000
// The page has an origin of its own (page-protocol.cjs), named before Electron is ready: secure, as file: was for
// the microphone, and standard, so its relative addresses resolve.
protocol.registerSchemesAsPrivileged([{ scheme: PAGE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }])
// Narsil's face (narsil-landing's icon), on the title bar, the taskbar and Alt+Tab.
const ICON = path.join(__dirname, 'assets', 'narsil-icon.png')
// MASTERMIND_SCREENSHOT=<file.png>: draw the window, save it, and quit; no
// beat, so a check of the layout never makes a real session wait.
const SCREENSHOT = process.env.MASTERMIND_SCREENSHOT
const SCREENSHOT_DELAY_MS = Number(process.env.MASTERMIND_SCREENSHOT_DELAY_MS ?? 3000)

// The window's own key for the hub, read once Electron can decrypt it: until then the window only reads.
let windowKey
function heldWindowKey() {
  if (windowKey === undefined && app.isReady()) windowKey = loadWindowKey({ dir: app.getPath('userData'), safeStorage })
  return windowKey
}

// Another program gave the hub a key before this window did: the hub takes no reply from here until it starts again.
function warnDisplaced() {
  void dialog.showMessageBox({
    type: 'warning',
    title: 'Narsil Mastermind',
    message: 'Otro programa se registró como la ventana ante el hub.',
    detail:
      'Esta ventana no puede responder permisos ni enviar mensajes hasta que el hub se reinicie. Si no abriste otra ventana de Narsil Mastermind, cierra las sesiones de Claude para reiniciarlo y revisa qué se ejecutó en ellas.',
  })
}

const hub = createHubClient({ windowKey: heldWindowKey, onDisplaced: warnDisplaced })
// The repository's vulnerabilities, as narsil-check finds them (OSV.dev, no key), audited again every 15 minutes.
const audits = createAuditWatch({ audit: createAudit(nodeAuditDeps()).audit })
const bridge = createBridge(hub, createProjectReader(), audits)

// Only the window's own page may call the hub, or the voice.
const isPage = event => event.senderFrame?.url === PAGE_URL
for (const name of Object.keys(bridge)) {
  ipcMain.handle(`hub:${name}`, (event, ...args) => (isPage(event) ? bridge[name](...args) : null))
}

// The window's voice while it is open. MASTERMIND_VOICE=off leaves the ear off;
// MASTERMIND_VOICE_SCRIPT runs another listener script in its place (a check).
const VOICE_OFF = { type: 'state', ear: 'off', dictation: 'idle' }
let voice
ipcMain.handle('voice:state', event => (isPage(event) ? (voice?.state() ?? VOICE_OFF) : null))
// The window the page is in, for the page to wait until it is shown before its start-up plays.
let pageWindow
ipcMain.handle('window:shown', event => (isPage(event) && pageWindow ? whenShown(pageWindow, { isNeverShown: Boolean(SCREENSHOT) }) : false))
ipcMain.handle('voice:dictate', (event, options) => {
  if (isPage(event)) voice?.dictate({ reply: options?.reply === true })
  return null
})
// The microphone's mute button: kept across restarts (voice/muted.cjs); answers the voice's state.
ipcMain.handle('voice:mute', (event, isOn) => {
  if (!isPage(event) || typeof isOn !== 'boolean') return null
  saveMuted(app.getPath('userData'), isOn)
  voice?.mute(isOn)
  return voice?.state() ?? VOICE_OFF
})
// The page reads aloud, or stopped: "Narsil" in its own voice opens no dictation.
ipcMain.handle('voice:speaking', (event, isOn) => {
  if (isPage(event) && typeof isOn === 'boolean') voice?.speaking(isOn)
  return null
})
// The piece the page starts playing: while one says "Narsil", the ear hearing it is the window's own voice.
ipcMain.handle('voice:saying', (event, text) => {
  if (isPage(event) && typeof text === 'string' && text.length <= 4000) voice?.saying(text)
  return null
})

// The camera's panel shows how much CPU the window spends while it recognizes gestures.
ipcMain.handle('camera:cpu', event => (isPage(event) ? cpuPercent(app.getAppMetrics(), os.cpus().length) : null))
// While the camera is on, the page keeps reading the hand with the window behind others: Chromium would slow its timers.
ipcMain.handle('camera:running', (event, isOn) => {
  if (isPage(event) && typeof isOn === 'boolean' && !pageWindow?.isDestroyed()) pageWindow?.webContents.setBackgroundThrottling(!isOn)
  return null
})

// Two fists stretched zoom Windows' Magnifier one step; a fist held sets it back. Only these keys, only for the page.
const magnifier = createMagnifier()
ipcMain.handle('magnifier:step', (event, direction) => {
  if (isPage(event)) magnifier.step(direction)
  return null
})
ipcMain.handle('magnifier:reset', event => {
  if (isPage(event)) magnifier.reset()
  return null
})
app.on('will-quit', () => magnifier.stop())
// How loud the Claude app sounds, for the voice band of the window that opened a call there, while it asks.
let levelOwner
const claudeLevel = createLevelReader({
  onLevel: value => {
    if (levelOwner && !levelOwner.isDestroyed()) levelOwner.webContents.send('claude-level', value)
  },
})
app.on('will-quit', () => claudeLevel.stop())

// The window's voice out: the page asks for each piece it reads, and gets the
// audio from Fish Audio. MASTERMIND_TTS_ENDPOINT points it at a stand-in (a check).
const speechEndpoint = speechEndpointFrom(process.env)
const say = createSayer({
  readKey: () => readFishKey({ stateDir: defaultStateDir() }),
  readVoice: () => readFishVoice({ stateDir: defaultStateDir() }),
  synthesize: options => synthesize({ ...options, endpoint: speechEndpoint }),
})
ipcMain.handle('voice:say', (event, text) => (isPage(event) ? say(text) : null))

// A session waits for your click on a card of the Claude app: the page brings Claude to the front.
ipcMain.handle('claude:front', event => (isPage(event) ? bringClaudeForward() : null))
// A conversation of Conversaciones opened in the Claude app, by its session id only.
ipcMain.handle('claude:open', (event, sessionId) => (isPage(event) ? openInClaude(sessionId, { openExternal: url => shell.openExternal(url) }) : null))
// The window's own browser (browser.cjs), laid over the map where the page's panel is; one per window.
let browser
ipcMain.handle('browser:open', event => (isPage(event) ? browser?.open() : null))
ipcMain.handle('browser:go', (event, text) => (isPage(event) ? (browser?.go(text) ?? false) : false))
ipcMain.handle('browser:back', event => (isPage(event) ? browser?.back() : null))
ipcMain.handle('browser:forward', event => (isPage(event) ? browser?.forward() : null))
ipcMain.handle('browser:reload', event => (isPage(event) ? browser?.reload() : null))
ipcMain.handle('browser:hide', event => (isPage(event) ? browser?.hide() : null))
ipcMain.handle('browser:place', (event, bounds) => (isPage(event) ? browser?.place(bounds) : null))

// Whether Remote Control and Auto-fix are on for a conversation, read from the Claude app's record of it.
const switchReader = createSwitchReader({ fs: require('node:fs/promises'), roots: dataRoots() })
ipcMain.handle('switches:read', (event, sessionId) => (isPage(event) ? switchReader.read(sessionId) : null))

// The window's own terminal (terminal.cjs): one PowerShell in the chosen conversation's folder; one per window.
let terminal
ipcMain.handle('terminal:open', (event, options) => (isPage(event) ? (terminal?.open(options) ?? null) : null))
ipcMain.handle('terminal:restart', (event, options) => (isPage(event) ? (terminal?.restart(options) ?? null) : null))
ipcMain.handle('terminal:write', (event, data) => (isPage(event) ? terminal?.write(data) : null))
ipcMain.handle('terminal:resize', (event, cols, rows) => (isPage(event) ? terminal?.resize(cols, rows) : null))
ipcMain.handle('terminal:close', event => (isPage(event) ? terminal?.close() : null))

function openTerminal(window) {
  terminal = createTerminal({
    spawn: (...args) => require('node-pty').spawn(...args),
    isFolder: isLocalDirectory,
    home: os.homedir(),
    send: (channel, payload) => {
      if (!window.isDestroyed()) window.webContents.send(channel, payload)
    },
  })
  window.on('closed', () => {
    terminal?.close()
    terminal = undefined
  })
}

function openBrowser(window) {
  const pages = session.fromPartition('persist:mastermind-browser')
  lockSession(pages)
  browser = createBrowser({
    host: window.contentView,
    createView: () => new WebContentsView({ webPreferences: { session: pages, contextIsolation: true, nodeIntegration: false, sandbox: true } }),
    onState: state => {
      if (!window.isDestroyed()) window.webContents.send('browser', state)
    },
  })
  window.on('closed', () => {
    browser?.destroy()
    browser = undefined
  })
}

// A chat message's Markdown or a code block's text written to the clipboard (copy.cjs); true when it was.
ipcMain.handle('clipboard:copy', (event, text) => (isPage(event) ? copyText(clipboard, text) : false))
// A link of the chat opened in the default browser: only a web address (links.cjs); true when it was opened.
ipcMain.handle('link:open', (event, text) => {
  const address = isPage(event) ? webAddress(text) : undefined
  if (address === undefined) return false
  void shell.openExternal(address).catch(() => {})
  return true
})

// The files a session wrote or sent you (session-files.cjs): the page names a session and a path of its list, never
// another path. A copy is saved where you choose, Descargas first.
let filesOwner
const sessionFiles = createSessionFiles({
  sessions: () => bridge.sessions(),
  shell,
  saveDialog: async name => {
    const chosen = await dialog.showSaveDialog(filesOwner, { title: 'Guardar una copia', defaultPath: path.join(app.getPath('downloads'), name) })
    return chosen.canceled ? undefined : chosen.filePath
  },
})
ipcMain.handle('files:list', (event, sessionId) => (isPage(event) ? sessionFiles.list(sessionId) : null))
ipcMain.handle('files:preview', (event, sessionId, file) => (isPage(event) ? sessionFiles.preview(sessionId, file) : null))
ipcMain.handle('files:reveal', (event, sessionId, file) => (isPage(event) ? sessionFiles.reveal(sessionId, file) : false))
ipcMain.handle('files:open', (event, sessionId, file) => (isPage(event) ? sessionFiles.open(sessionId, file) : false))
ipcMain.handle('files:save', (event, sessionId, file) => {
  if (!isPage(event)) return false
  filesOwner = BrowserWindow.fromWebContents(event.sender)
  return sessionFiles.save(sessionId, file)
})

// Files attached to the next message: picked with the clip, dropped on the chat or pasted. Each is copied into
// the attachments folder, the only one the mod lets Claude read without asking; the page gets { path, name, size }
// or { error } for each.
const attachments = createAttachments({ dir: attachmentsDir(defaultStateDir()) })
void attachments.prune()
// Picking copies only as many files as the message has room for (room, at most 10); the rest say so.
ipcMain.handle('attach:pick', async (event, room) => {
  if (!isPage(event)) return null
  const limit = Number.isInteger(room) ? Math.min(Math.max(room, 0), ATTACHED_MAX) : 0
  if (limit === 0) return []
  const owner = BrowserWindow.fromWebContents(event.sender)
  const picked = await dialog.showOpenDialog(owner, { title: 'Adjuntar archivos', properties: ['openFile', 'multiSelections'] })
  if (picked.canceled) return []
  return Promise.all(
    picked.filePaths.map(async (file, at) => ({
      name: path.basename(file),
      ...(at < limit ? await attachments.addFile(file) : { error: 'over-limit' }),
    })),
  )
})
ipcMain.handle('attach:file', (event, source) => (isPage(event) ? attachments.addFile(source) : null))
ipcMain.handle('attach:image', (event, bytes, mediaType) => (isPage(event) ? attachments.addImage(bytes, mediaType) : null))

// Attaching by voice: a screenshot of a screen or a window (capture.cjs), or a file found by its name in your
// folders or the shown session's repository (find-file.cjs). Several fits come back as choices by id; the page
// answers with an id, never a path.
const capture = createCapture({ desktopCapturer, screen, attachments })
// Made at the first search: the folders' paths are read once the app is ready.
let finder
const finderOf = () =>
  (finder ??= createFinder({
    places: { descargas: app.getPath('downloads'), escritorio: app.getPath('desktop'), documentos: app.getPath('documents'), imagenes: app.getPath('pictures') },
    attachments,
    repos: openFolders,
  }))
// The folders of the sessions the hub knows: the only repositories a file is looked for in.
async function openFolders() {
  const reply = await hub.request('GET', '/sessions')
  return reply.ok && Array.isArray(reply.json) ? reply.json.map(session => session?.cwd).filter(cwd => isLocalFolder(cwd)) : []
}
ipcMain.handle('attach:screenshot', (event, target) => (isPage(event) ? capture.screenshot(String(target ?? '')) : null))
ipcMain.handle('attach:screenshot-of', (event, id) => (isPage(event) ? capture.screenshotOf(String(id)) : null))
ipcMain.handle('attach:find', (event, query) => (isPage(event) ? finderOf().find(query && typeof query === 'object' ? query : {}) : null))
ipcMain.handle('attach:found', (event, id) => (isPage(event) ? finderOf().found(String(id)) : null))

// The repositories a conversation can be opened in by voice («abre una conversación en anduril»).
const PROJECTS_DIR = projectsDir()
ipcMain.handle('repos:list', event => (isPage(event) ? listRepos(PROJECTS_DIR) : null))
// A new conversation in one of those repositories, opened as the Claude app's own draft (claude-link.cjs).
ipcMain.handle('claude:new', (event, folder, prompt) =>
  isPage(event) ? openNewConversation({ folder, prompt }, { repos: listRepos(PROJECTS_DIR), openExternal: url => shell.openExternal(url) }) : false,
)
// The draft the Claude app shows, sent: Enter is pressed in its window only once that window is in front.
ipcMain.handle('claude:send-draft', event => (isPage(event) ? pressEnterInClaude() : false))
// A voice call asked by voice: the session shown opens in the Claude app, and its call button is clicked where it was
// marked, only while it still looks as it did then; once the call opens, the window comes back to the front.
ipcMain.handle('claude:call', (event, sessionId) =>
  isPage(event)
    ? callClaude(sessionId, {
        onStarted: () => {
          const owner = BrowserWindow.fromWebContents(event.sender)
          if (owner && !owner.isDestroyed()) bringToFront(owner)
        },
        mark: readMark(app.getPath('userData')),
        openSession: id => openInClaude(id, { openExternal: url => shell.openExternal(url) }),
        wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
        start: mark => startCall(mark),
      })
    : { outcome: 'failed' },
)
ipcMain.handle('claude:level', (event, isOn) => {
  if (!isPage(event)) return false
  if (isOn === true) {
    levelOwner = BrowserWindow.fromWebContents(event.sender)
    claudeLevel.start()
  } else claudeLevel.stop()
  return true
})
// The call button marked where the mouse rests on it, in Claude's window.
ipcMain.handle('claude:mark-call', event => (isPage(event) ? markCallButton({ dir: app.getPath('userData') }) : false))

// The open sessions' projects and the repositories, for the words a dictation expects (voice/vocabulary.cjs).
let projects = []
async function refreshProjects() {
  const repos = listRepos(PROJECTS_DIR).map(repo => repo.name)
  const reply = await hub.request('GET', '/sessions')
  projects = [...(reply.ok ? projectNames(reply.json) : []), ...repos]
}

// The window's own lines in MASTERMIND_VOICE_LOG, beside the ear's, timed the same way: what it did with each "Narsil".
function voiceTrace(text) {
  const file = process.env.MASTERMIND_VOICE_LOG
  if (!file) return
  const at = new Date()
  const time = [at.getHours(), at.getMinutes(), at.getSeconds()].map(n => String(n).padStart(2, '0')).join(':')
  void fsp.appendFile(file, `${time}.${String(at.getMilliseconds()).padStart(3, '0')} window: ${text}\r\n`).catch(() => undefined)
}

function startVoice(window) {
  if (process.env.MASTERMIND_VOICE === 'off') return
  const publish = event => {
    if (!window.isDestroyed() && window.webContents.getURL() === PAGE_URL) window.webContents.send('voice', event)
  }
  const script = process.env.MASTERMIND_VOICE_SCRIPT
  const ear = createListener({ onEvent: event => voice?.hear(event), ...(script ? { script } : {}) })
  const endpoint = endpointFrom(process.env)
  voice = createVoice({
    ear,
    publish,
    trace: voiceTrace,
    readKey: () => readGeminiKey({ stateDir: defaultStateDir() }),
    openDictation: options => {
      // The projects as last read: a dictation never waits for the hub.
      void refreshProjects()
      const vocabulary = dictationVocabulary({ stateDir: defaultStateDir(), projects })
      return openDictation({ ...options, endpoint, languageCodes: languageCodesFor(options.language, process.env), vocabulary })
    },
  })
  void refreshProjects()
  if (readMuted(app.getPath('userData'))) voice.mute(true)
  else voice.start()
  window.on('closed', () => {
    voice.stop()
    voice = undefined
  })
}

function openWindow() {
  const window = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: GROUND[nativeTheme.themeSource] ?? GROUND.dark,
    title: 'Narsil Mastermind',
    icon: ICON,
    // Shown once it is placed: maximized on Claude's screen (placement.cjs).
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })
  pageWindow = window
  // The page never leaves itself, nor opens another.
  window.webContents.on('will-navigate', event => event.preventDefault())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.loadURL(PAGE_URL)
  openBrowser(window)
  openTerminal(window)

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

  void placeWindow(window, { screen, saved: readScreen(app.getPath('userData')) }).catch(() => window.show())
  // The screen it is on, kept each time it is moved and as it closes, for the next start to open there.
  const keepScreen = () => {
    if (!window.isDestroyed() && window.isVisible()) saveScreen(app.getPath('userData'), screen.getDisplayMatching(window.getBounds()))
  }
  window.on('moved', keepScreen)
  window.on('close', keepScreen)
  void hub.beat()
  const beat = setInterval(() => void hub.beat(), BEAT_MS)
  window.on('closed', () => clearInterval(beat))
  // Only once the page listens: an ask read before would be lost.
  window.webContents.once('did-finish-load', () => window.on('closed', followFocus(window, { hub })))
  startVoice(window)
  // Away and back, for the page's briefing «Mientras no estabas…».
  const tellPage = event => {
    if (!window.isDestroyed() && window.webContents.getURL() === PAGE_URL) window.webContents.send('presence', event)
  }
  window.on('closed', followPresence(powerMonitor, { onAway: leftAt => tellPage({ type: 'away', leftAt }), onBack: () => tellPage({ type: 'back' }) }))
}

// The ground behind the page, before it paints (styles.css --bg of each scheme).
const GROUND = { light: '#f2f5f5', dark: '#070a0d' }

// Light by day and dark by night, like every Narsil (daylight.cjs); the styles and the map follow the page's
// color scheme. MASTERMIND_THEME=light|dark holds one, for screenshots.
followDaylight(nativeTheme, {
  fixed: process.env.MASTERMIND_THEME,
  onChange: scheme => BrowserWindow.getAllWindows().forEach(w => w.setBackgroundColor(GROUND[scheme])),
})
// Its own taskbar entry, so Windows shows the window's icon and not Electron's.
app.setAppUserModelId('narsil-mastermind')
// No File, Edit, View bar: on Windows the text fields keep copy and paste without it.
// One window: conversations that start together each open it, and every one after the first quits.
if (!app.requestSingleInstanceLock()) app.quit()
else
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    protocol.handle(PAGE_SCHEME, request => pageResponse(request, __dirname))
    // The camera goes to the page alone, for video only (camera.cjs).
    session.defaultSession.setPermissionRequestHandler((contents, permission, answer, details) => answer(allowsPermission(permission, details)))
    openWindow()
  })
app.on('window-all-closed', () => app.quit())
