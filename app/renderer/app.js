// The page: reads the hub through the preload's seven calls, follows a session,
// draws its mind map, its chat and its folder's project, and queues what the
// person writes or dictates.
import { createCards } from './cards.js'
import { PANELS, createPanels } from './panels.js'
import { createBoards } from './map/board.js'
import { describeMap, drawMap } from './map/draw.js'
import { narsilFor } from './map/narsil.js'
import { AUTO, chatChanged, pickSession, sessionLabel } from './view.js'
import { micFor, voiceNote } from './voice.js'
import { orchestrationWarnings } from './warnings.js'

const api = window.mastermind
const POLL_MS = 1000
/** The map is redrawn at most this often, as in narsil-check: each redraw replaces the whole SVG. */
const REDRAW_MS = 400
/** Even with nothing new, a redraw now and then drops what has faded out. */
const REFRESH_MS = 10_000

const $ = id => document.getElementById(id)
const picker = $('session')
const hub = $('hub')
const map = $('map')
const log = $('chat-log')
const form = $('chat-form')
const input = $('chat-input')
const note = $('chat-note')
const mic = $('mic')

let names = new Map()
const cards = createCards($('asks'), {
  reply: (askId, answer) => api.reply(askId, answer),
  nameOf: sessionId => names.get(sessionId) ?? 'otra sesión',
})

const panels = createPanels(
  Object.fromEntries(PANELS.map(name => [name, { content: $(name).querySelector('.content'), panel: $(name) }])),
)
// Which session's project the panels show (another one redraws them without the glow), and the name of the
// concept picture they hold.
let projectOf
let heldPicture
// The record the panels show, drawn again with new warnings while the record has no news.
let shownProject = null

const boards = createBoards()
let chosen = AUTO
let current
let isHubDown = false
/** The chat as drawn; undefined until the first draw for the session shown. */
let drawnChat
let drawnBoard
let drawnAt = 0

function showHub(isUp, count = 0) {
  hub.classList.toggle('down', !isUp)
  hub.textContent = isUp ? `Hub conectado · ${count} ${count === 1 ? 'sesión' : 'sesiones'}` : 'El hub no responde'
}

function showSessions(sessions) {
  const options = [new Option('Seguir la que más te necesita', AUTO), ...sessions.map(s => new Option(sessionLabel(s), s.sessionId))]
  const same = picker.options.length === options.length && options.every((o, i) => picker.options[i].value === o.value && picker.options[i].text === o.text)
  if (!same) picker.replaceChildren(...options)
  picker.value = sessions.some(s => s.sessionId === chosen) ? chosen : AUTO
}

function showChat(entries) {
  if (drawnChat !== undefined && !chatChanged(drawnChat, entries)) return
  drawnChat = entries
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40
  const items = entries.map(m => {
    const li = document.createElement('li')
    li.className = m.from === 'you' ? 'you' : 'claude'
    li.textContent = m.text
    return li
  })
  if (items.length === 0) {
    const li = document.createElement('li')
    li.className = 'empty-chat'
    li.textContent = current === undefined ? 'Sin sesiones: abre Claude Code con el mod.' : 'Sin mensajes en esta sesión todavía.'
    items.push(li)
  }
  log.replaceChildren(...items)
  if (atBottom) log.scrollTop = log.scrollHeight
}

function drawBoard(force = false) {
  const board = boards.of(current?.sessionId ?? '')
  const now = Date.now()
  const isStale = now - drawnAt >= REFRESH_MS
  if (!force && board === drawnBoard && !isStale) return
  if (now - drawnAt < REDRAW_MS && !force) return
  drawnBoard = board
  drawnAt = now
  // The drawing is narsil-check's own SVG: its labels are escaped as XML, its pictures are files beside the page.
  map.innerHTML = drawMap(board, now, narsilFor(board))
  map.setAttribute('aria-label', describeMap(board))
}

async function tick() {
  const sessions = await api.sessions()
  if (sessions === null) {
    isHubDown = true
    showHub(false)
    return
  }
  // A hub that came back may be a new one, numbering its events from 1 again.
  if (isHubDown) boards.restart()
  isHubDown = false
  showHub(true, sessions.length)
  showSessions(sessions)
  names = new Map(sessions.map(s => [s.sessionId, sessionLabel(s).split(' · ')[0]]))
  const asks = await api.asks()
  if (asks !== null) cards.show(asks)

  const events = await api.events(boards.since)
  if (events !== null) boards.take(events)

  const before = current?.sessionId
  current = pickSession(sessions, chosen)
  if (current?.sessionId !== before) drawnChat = undefined
  const chat = current === undefined ? [] : await api.chat(current.sessionId)
  if (chat !== null) showChat(chat)
  drawBoard(current?.sessionId !== before)

  // null is no news (a record being written, the hub away): the panels keep what they show. The picture
  // already drawn is named so it is not sent again; another session starts without one.
  // Warnings also says what every session needs: the spending brake, what waits on you, CI and branches.
  const alerts = orchestrationWarnings(sessions)
  const isNewSession = current?.sessionId !== projectOf
  const known = isNewSession ? undefined : heldPicture
  const record = current === undefined ? { project: null } : await api.project(current.sessionId, known)
  if (record !== null) {
    panels.show(record.project, { isNewSession, alerts })
    projectOf = current?.sessionId
    shownProject = record.project
    heldPicture = record.project?.concept?.picture ?? undefined
  } else if (!isNewSession) {
    // No news of the record: it stays as drawn, and the picture drawn stays (src left out).
    panels.show(shownProject && { ...shownProject, concept: shownProject.concept && { ...shownProject.concept, src: undefined } }, { alerts })
  }
}

async function loop() {
  try {
    await tick()
  } catch {
    showHub(false)
  }
  setTimeout(loop, POLL_MS)
}

picker.addEventListener('change', () => {
  chosen = picker.value
  void tick()
})

/** Queues a prompt for the session shown; whether the hub took it, with the note saying so. */
async function sendToShown(text) {
  if (current === undefined) {
    note.textContent = 'No hay sesión a la que enviarlo.'
    return false
  }
  const isQueued = await api.prompt(current.sessionId, text)
  note.textContent = isQueued ? `Enviado a ${sessionLabel(current).split(' · ')[0]}.` : 'No se pudo enviar: el hub no lo aceptó.'
  return isQueued
}

form.addEventListener('submit', async event => {
  event.preventDefault()
  const text = input.value.trim()
  if (text === '') return
  if (await sendToShown(text)) input.value = ''
})

// The voice: "Narsil" or the microphone opens a dictation; its text goes to the session shown, as the chat
// box's does. A dictation that cannot be sent waits in the box, never lost.
function showVoice(state) {
  const look = micFor(state)
  mic.disabled = look.disabled
  mic.setAttribute('aria-pressed', String(look.pressed))
  mic.title = look.title
  mic.setAttribute('aria-label', look.title)
}

async function sendDictation(text) {
  if (await sendToShown(text)) return
  input.value = input.value.trim() === '' ? text : `${input.value} ${text}`
}

if (api.voice) {
  api.voice.listen(event => {
    if (event.type === 'state') showVoice(event)
    if (event.type === 'done') return void sendDictation(event.text)
    const text = voiceNote(event)
    if (text !== undefined) note.textContent = text
  })
  void api.voice.state().then(state => state && showVoice(state))
  mic.addEventListener('click', () => void api.voice.dictate())
}

setInterval(() => drawBoard(), REDRAW_MS)
void loop()
