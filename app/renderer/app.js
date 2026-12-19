// The page: reads the hub through the preload's eight calls, follows a session,
// draws its mind map, its chat and its folder's project, and queues what the
// person writes or dictates, reads aloud what is new, and approves by voice.
import { activityHead, activityMark, createActivity, withActivity } from './activity.js'
import { approvalNote, createApprover, spokenName } from './approve.js'
import { briefing, briefingText, pickSnapshot, snapshotOf } from './briefing.js'
import { setupBrowser } from './browser.js'
import { setupSwitches } from './switches.js'
import { setupTerminal } from './terminal.js'
import { setupFiles } from './files.js'
import { setupCamera } from './camera.js'
import { createDwell, gestureAction } from './hands.js'
import { createCards } from './cards.js'
import { cacheShort, conversationRows, keptOrder, neighborOf } from './conversations.js'
import { createAwayJoin } from './presence.js'
import { createHeard } from './heard.js'
import { planLimits } from './limits.js'
import { markdownElements } from './markdown.js'
import { replyFor } from './nextstep.js'
import { callFrom, callRefusedFor, marksCallFrom, newSessionIn, openFrom, prFrom, sendsDraftFrom } from './open.js'
import { createNotices } from './notices.js'
import { PANELS, createPanels } from './panels.js'
import { scheduleFrom, scheduleOrder } from './schedule.js'
import { createReplier } from './reply.js'
import { createBoards } from './map/board.js'
import { CORE_AT, describeMap, drawMap } from './map/draw.js'
import { EFFORTS, MODELS, choiceFrom, nowRunning, picked } from './tune.js'
import { sprite } from './narsil/sprite.js'
import { MILESTONE_MS, moodOf, spriteBox } from './pet.js'
import { celebrationOf, levelText, narsilLevel } from './level.js'
import { countsParts, createTrend, pingText, sparkPaths, stateCounts } from './telemetry.js'
import { createReader, createSpeaker } from './speech.js'
import { createLevelPulse, createVoicePulse } from './voice-pulse.js'
import { RESUME_TEXT, chatChanged, commandMatches, isComposing, liveText, nextShown, pauseAction, placeOf, scrollsToEnd, sendsOnEnter, sessionName, suggestionFor, takesSuggestion } from './view.js'
import { chimeFor, micFor, muteFor, speakerFor, speechNote, tierNote, voiceNote } from './voice.js'
import { createAttachVoice } from './attach-voice.js'
import { ATTACHED_MAX, attachError, sizeLabel, withAttachments } from './attachments.js'
import { playChime } from './chime.js'
import { createSwitcher } from './switch.js'
import { orchestrationWarnings } from './warnings.js'
import { createDecipher, textNodesOf } from './decipher.js'

const api = window.mastermind

// The start-up plays once the window is shown, as it loads hidden while it is placed; the page stays hidden until
// then (styles.css), and starts anyway after START_WAIT_MS. Its class goes once it is over, so a part shown again
// later does not replay it.
const START_WAIT_MS = 10_000
const START_MS = 3000
// The titles decipher as they come in: the window's with the bar, each panel's with its own title (styles.css).
const TOP_TITLE_MS = 100
const PANEL_TITLE_MS = 600
const decipher = createDecipher({
  frame: requestAnimationFrame,
  cancel: cancelAnimationFrame,
  now: () => performance.now(),
  isReduced: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
})
const decipherText = element => decipher(element, textNodesOf(element))
let hasStarted = false
const startUp = () => {
  if (hasStarted) return
  hasStarted = true
  document.documentElement.classList.replace('preboot', 'booting')
  setTimeout(() => document.documentElement.classList.remove('booting'), START_MS)
  const top = document.querySelector('.top h1')
  if (top) setTimeout(() => decipherText(top), TOP_TITLE_MS)
  for (const panel of document.querySelectorAll('.panel')) {
    const title = panel.querySelector('h2')
    const delay = parseFloat(getComputedStyle(panel).getPropertyValue('--boot')) || 0
    if (title) setTimeout(() => decipherText(title), delay + PANEL_TITLE_MS)
  }
}
void Promise.resolve(api.whenShown?.()).then(startUp, startUp)
setTimeout(startUp, START_WAIT_MS)
const POLL_MS = 1000
const ASK_POLL_MS = 250
/** The map is redrawn at most this often, as in narsil-check: each redraw replaces the whole SVG. */
const REDRAW_MS = 400
/** Even with nothing new, a redraw now and then drops what has faded out. */
const REFRESH_MS = 10_000

const $ = id => document.getElementById(id)
const hub = $('hub')
const limits = $('limits')
const level = $('level')
// Narsil over the map's core: narsil-pet's sprite, in a shadow root so her styles and the page's stay apart.
const narsil = $('narsil')
const narsilRoot = narsil.attachShadow({ mode: 'open' })
const map = $('map')
const log = $('chat-log')
const form = $('chat-form')
const input = $('chat-input')
const note = $('chat-note')
// The session shown. Declared before the setups below: the switches read it as soon as they are set up.
let current
setupBrowser(api, $)
setupTerminal(api, $, () => current?.cwd)
setupFiles(api, $, () => current?.sessionId)
// An open palm held up stops the reading aloud, as speaking does, or with a panel enlarged only sets it back; the
// index pointing up opens a dictation, as "Narsil" does, turning a muted microphone back on first; an L on each hand
// (index and thumb out) stretched apart or together zooms Windows' Magnifier in or out a step at a time, and one fist
// held a second sets it back; a hand swiped to your right shows the next conversation of Conversaciones, to your left
// the one before; a victory held points at a panel to enlarge it; a thumb down mutes the microphone and the voice, a
// thumb up turns both back on. No gesture answers a permission or a question.
setupCamera(api, $, {
  onGesture: gesture => {
    const isEnlarged = Boolean(document.querySelector('.is-enlarged'))
    const action = gestureAction(gesture, { dictation: dictationPhase, isMicMuted, isEnlarged, isInCall })
    if (action === 'stop') speaker.stop()
    else if (action === 'shrink') shrinkPanel()
    else if (action === 'dictate') void api.voice?.dictate()
    else if (action === 'unmute') void unmuteAndDictate()
    else if (action === 'unzoom') void api.magnifier?.reset()
    else if (action === 'mute') void muteAll(true)
    else if (action === 'unmute-all') void muteAll(false)
  },
  onStretch: direction => void api.magnifier?.step(direction),
  // Not while you write or dictate: the message goes to the conversation you wrote it for.
  onSwipe: direction => {
    const id = neighborOf(conversationRowsShown, direction)
    if (id && !composing()) showSession(id)
  },
  onPresence: event => cameraPresence(event),
  onPoint: point => pointAt(point),
})

// A victory held points: a ring follows the hand over the window and fills as it stays on a panel; a second on one
// enlarges it to the whole window, and an open palm, or Esc, sets it back.
const ENLARGEABLE = '#brief, #ideas, #chat, #conversations, #plan, #warnings, #files'
const pointerRing = Object.assign(document.createElement('div'), { className: 'hand-pointer', hidden: true })
document.body.append(pointerRing)
const dwell = createDwell()
function pointAt(point) {
  const now = performance.now()
  if (!point) {
    pointerRing.hidden = true
    dwell.see(null, now)
    return
  }
  const x = point.x * window.innerWidth
  const y = point.y * window.innerHeight
  pointerRing.hidden = false
  pointerRing.style.transform = `translate(${x}px, ${y}px)`
  const target = document.elementFromPoint(x, y)?.closest(ENLARGEABLE)
  const chosen = dwell.see(target?.id ?? null, now)
  pointerRing.style.setProperty('--progress', String(dwell.progress(now)))
  if (chosen) enlargePanel(document.getElementById(chosen))
}
function enlargePanel(panel) {
  if (!panel || panel.classList.contains('is-enlarged')) return
  shrinkPanel()
  panel.classList.add('is-enlarged')
}
function shrinkPanel() {
  document.querySelector('.is-enlarged')?.classList.remove('is-enlarged')
}
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.querySelector('.is-enlarged')) shrinkPanel()
})
const refreshSwitches = setupSwitches(api, $, () => current, text => (note.textContent = text))
const pauseButton = $('pause')
const attachedList = $('attached')
const attachButton = $('attach')
const chatPanel = $('chat')
const mic = $('mic')
const micMute = $('mic-mute')
const speakerButton = $('speaker')

let names = new Map()
const cards = createCards($('asks'), {
  reply: (askId, answer) => api.reply(askId, answer),
  nameOf: sessionId => names.get(sessionId) ?? 'otra sesión',
})

// New warnings decipher, line by line.
const panels = createPanels(
  Object.fromEntries(PANELS.map(name => [name, { content: $(name).querySelector('.content'), panel: $(name) }])),
  {
    reveal: (name, content) => {
      if (name !== 'warnings') return
      for (const line of content.querySelectorAll('li, p')) decipher(line, textNodesOf(line, { isDeep: true }))
    },
  },
)
// Which session's project the panels show (another one redraws them without the glow), and the name of the
// concept picture they hold.
let projectOf
let heldPicture
// The record the panels show, drawn again with new warnings while the record has no news.
let shownProject = null

const boards = createBoards()
// The session the window stays on, and one asked for that the hub may not know yet: { sessionId, until }.
let chosen
let awaited
// How long a session asked for (idea, orchestrator) is waited for.
const AWAIT_MS = 30_000
// The ideas you approved or discarded in Ideas, hidden while the session's mod takes the decision.
const decided = new Set()
// The hub's sessions at the last poll, for a dictation that names one.
let knownSessions = []
let isHubDown = false
/** The chat as drawn; undefined until the first draw for the session shown. */
let drawnChat
/** The session whose chat was drawn last: another one shown opens at its end. */
let drawnChatSession
let drawnBoard
let drawnAt = 0
/** Narsil's experience as last shown: her stage draws her at the core. */
let shownXp
/** A new level or stage she is celebrating, until its time is up. */
let celebrating
let celebrationTimer
/** What her drawing shows now: mood, stage and celebration. */
let drawnNarsil

// The window's voice out: Fish Audio reads the shown session's new answers (reports with the decision first) and new
// warnings. The speaker button mutes it (kept across restarts); a dictation stops it.
const MUTED_KEY = 'mastermind.muted'
let audioContext
// The voice goes through this on its way out, so the core's pulse can follow how loud it is.
let voiceMeter
/** Plays base64 audio (MP3 or WAV); done resolves when it ends, is stopped, or cannot play. */
function play(audio) {
  audioContext ??= new AudioContext()
  if (!voiceMeter) {
    voiceMeter = audioContext.createAnalyser()
    voiceMeter.fftSize = 1024
    voiceMeter.connect(audioContext.destination)
  }
  const bytes = Uint8Array.from(atob(audio), c => c.charCodeAt(0))
  let source
  let isStopped = false
  let finish
  const done = new Promise(resolve => (finish = resolve))
  audioContext.decodeAudioData(bytes.buffer).then(
    buffer => {
      if (isStopped) return finish()
      source = audioContext.createBufferSource()
      source.buffer = buffer
      source.connect(voiceMeter)
      source.onended = () => finish()
      source.start()
    },
    () => finish(),
  )
  return {
    done,
    stop() {
      isStopped = true
      try {
        source?.stop()
      } catch {
        // Not started yet.
      }
      finish()
    },
  }
}

const voiceSamples = new Float32Array(1024)
const voiceFrequencies = new Uint8Array(512)
const voicePulse = createVoicePulse({
  read: () => {
    if (!voiceMeter) return undefined
    voiceMeter.getFloatTimeDomainData(voiceSamples)
    voiceMeter.getByteFrequencyData(voiceFrequencies)
    return { samples: voiceSamples, frequencies: voiceFrequencies, sampleRate: audioContext.sampleRate }
  },
  frame: run => requestAnimationFrame(run),
  cancel: id => cancelAnimationFrame(id),
  set: (level, bands) => {
    map.style.setProperty('--voice', level.toFixed(3))
    bands.forEach((band, k) => map.style.setProperty(`--b${k}`, band.toFixed(3)))
  },
})

let isSpeaking = false
const showSpeaker = () => {
  const look = speakerFor({ isMuted: speaker.isMuted(), isSpeaking })
  speakerButton.setAttribute('aria-pressed', String(look.pressed))
  speakerButton.classList.toggle('speaking', look.speaking)
  speakerButton.title = look.title
  speakerButton.setAttribute('aria-label', look.title)
}
const reader = createReader()
// «pet terminó.», «pet tiene un error.»: the sessions not shown, in a few words.
const notices = createNotices()
// The session you switched to, by voice or in the selector: its last answer is read once it is shown.
let readOnShow
// Once the answer to a message you dictated is read, the microphone opens for your reply.
const replier = createReplier()
// «Recibido, arranco.» when a session takes a dictation, under the chat too, so a muted voice still tells you.
const heard = createHeard()
function tell(text) {
  note.textContent = text
  void speaker.first(text)
}
// Whether an ask holds the voice: it waits for «Confirmo» or a dictated answer.
let isAskHeld = false
let isMicMuted = false
// From a call with Claude opened by voice until the microphone is on again: Mastermind stays silent meanwhile, so the
// call neither hears it nor gets its dictations, and the index pointing up opens nothing.
let isInCall = false
// During that call, the voice band moves with the Claude app's sound, as it does with Narsil's voice.
const callPulse = createLevelPulse({
  set: (level, bands) => {
    map.style.setProperty('--voice', level.toFixed(3))
    bands.forEach((band, k) => map.style.setProperty(`--b${k}`, band.toFixed(3)))
    map.classList.toggle('voicing', level > 0)
  },
})
api.onClaudeLevel?.(value => {
  if (isInCall) callPulse.feed(value)
})
function setInCall(isOn) {
  if (isInCall === isOn) return
  isInCall = isOn
  void api.claudeLevel?.(isOn)
  if (!isOn) callPulse.stop()
}
// Which of Fish Audio's models read the last piece: 'free' or 'paid'.
let readingTier = 'free'
const speaker = createSpeaker({
  say: async text => {
    if (!api.voice?.say) return { error: 'no-voice' }
    const result = await api.voice.say(text)
    // Says when the paid model starts reading, and when the free one is back.
    const change = tierNote(readingTier, result)
    if (change) note.textContent = change
    if (result?.tier === 'paid') readingTier = 'paid'
    else if (result?.audio) readingTier = 'free'
    return result
  },
  play,
  onPiece: text => void api.voice?.saying?.(text),
  onState: state => {
    isSpeaking = state === 'speaking'
    void api.voice?.speaking?.(isSpeaking)
    map.classList.toggle('voicing', isSpeaking)
    if (isSpeaking) voicePulse.start()
    else voicePulse.stop()
    showSpeaker()
    if (state === 'idle' && replier.idle({ shown: current?.sessionId, isMuted: speaker.isMuted(), isHeld: isAskHeld })) {
      void api.voice?.dictate({ reply: true })
    }
  },
  onError: failure => {
    if (failure.error !== 'no-voice') note.textContent = speechNote(failure)
  },
})
speaker.setMuted(localStorage.getItem(MUTED_KEY) === 'true')
showSpeaker()
// Approving by voice: a waiting permission or question is read ahead of anything else; «Confirmo» approves
// what was just read, and a dictation answers the question waiting for it. Its card says what the voice does.
const approver = createApprover({
  speak: text => speaker.first(text),
  reply: (askId, answer) => api.reply(askId, answer),
  nameOf: sessionId => names.get(sessionId) ?? 'Otra sesión',
  hold: isHeld => {
    isAskHeld = isHeld
    speaker.hold(isHeld)
  },
  onStep: (askId, step, detail) => cards.note(askId, approvalNote(step, detail)),
  // A question read whole opens the microphone for its answer, as a reply does: no «Narsil» needed.
  listen: () => void api.voice?.dictate({ reply: true }),
  canHear: () => !isMicMuted,
})

speakerButton.addEventListener('click', () => {
  speaker.setMuted(!speaker.isMuted())
  localStorage.setItem(MUTED_KEY, String(speaker.isMuted()))
  replier.drop()
  showSpeaker()
})

// «Mientras no estabas…»: the sessions are noted every minute while you are here, the last note kept across
// restarts. Coming back to the computer, or opening the window, compares the hub's sessions with the note of when
// you left; what changed shows on a card over the map and is read aloud.
const SEEN_KEY = 'mastermind.seen'
const SNAPSHOT_EVERY_MS = 60_000
// Enough minutes to reach back past the 15 minutes without use that say you left.
const SNAPSHOTS_KEPT = 20
const briefingCard = $('briefing')
let snapshots = []
let isAway = false
function readSeen() {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? 'null') ?? undefined
  } catch {
    return undefined
  }
}
const saveSeen = snapshot => localStorage.setItem(SEEN_KEY, JSON.stringify(snapshot))
// The note to compare with at the next poll: the last one of the window, when it opens.
let compareWith = readSeen()

function showBriefing(said) {
  const card = document.createElement('div')
  card.className = 'card'
  const head = document.createElement('div')
  head.className = 'card-head'
  const tag = document.createElement('span')
  tag.className = 'tag'
  tag.textContent = 'Mientras no estabas'
  const since = document.createElement('span')
  since.className = 'left'
  since.textContent = `desde las ${said.since}`
  head.append(tag, since)
  const list = document.createElement('ul')
  list.append(...said.lines.map(line => Object.assign(document.createElement('li'), { textContent: line })))
  const actions = document.createElement('div')
  actions.className = 'actions'
  const close = Object.assign(document.createElement('button'), { type: 'button', className: 'secondary', textContent: 'Entendido' })
  close.addEventListener('click', () => {
    briefingCard.hidden = true
    briefingCard.replaceChildren()
  })
  actions.append(close)
  card.append(head, list, actions)
  briefingCard.replaceChildren(card)
  briefingCard.hidden = false
  speaker.add(briefingText(said))
}

function followBriefing(sessions) {
  if (isAway) return
  const now = Date.now()
  if (compareWith !== undefined) {
    const said = briefing(compareWith, sessions)
    compareWith = undefined
    if (said) showBriefing(said)
  }
  if (snapshots.length === 0 || now - snapshots.at(-1).at >= SNAPSHOT_EVERY_MS) {
    const snapshot = snapshotOf(sessions, now)
    snapshots = [...snapshots, snapshot].slice(-SNAPSHOTS_KEPT)
    saveSeen(snapshot)
  }
}

// Away while the computer says so (idle 15 minutes, locked or asleep) or the camera does (nobody seen 30 seconds).
const awayJoin = createAwayJoin()
function presenceChanged(source, event) {
  const change = awayJoin.update(source, event)
  if (change?.type === 'away') {
    isAway = true
    // The note of when you left stays saved: a window closed while you are away still tells you when it opens.
    const left = pickSnapshot(snapshots, change.leftAt)
    if (left) saveSeen(left)
  } else if (change?.type === 'back') {
    isAway = false
    compareWith = readSeen()
    snapshots = []
  }
}
api.onPresence?.(event => presenceChanged('computer', event))

// Nobody in front of the camera: the window reads nothing aloud until someone is back, your own mute kept as it was.
function cameraPresence(event) {
  if (event.type === 'away') speaker.setMuted(true)
  else if (event.type === 'back') speaker.setMuted(localStorage.getItem(MUTED_KEY) === 'true')
  showSpeaker()
  presenceChanged('camera', event)
}

// The hub's telemetry: the sessions working, waiting on you and in error, deciphering each time a count changes;
// how many worked over the last ten minutes; and how long the hub took to answer, beating at each answer.
const hubCounts = hub.querySelector('.hub-counts')
const hubArea = hub.querySelector('.hub-area')
const hubLine = hub.querySelector('.hub-line')
const hubPing = hub.querySelector('.hub-ping')
const SPARK = { width: 96, height: 18 }
const trend = createTrend()
let hubText
function showHub(sessions, ping) {
  const isUp = sessions !== null
  hub.classList.toggle('down', !isUp)
  const parts = isUp ? countsParts(stateCounts(sessions)) : []
  if (isUp) {
    const now = Date.now()
    trend.add(now, parts[0].count)
    const spark = sparkPaths(trend.points(now), SPARK)
    hubLine.setAttribute('d', spark.line)
    hubArea.setAttribute('d', spark.area)
    hubPing.textContent = pingText(ping)
    hubPing.classList.remove('beat')
    void hubPing.offsetWidth
    hubPing.classList.add('beat')
  }
  const text = isUp ? parts.map(part => part.text).join(' ') : 'El hub no responde'
  if (text === hubText) return
  hubText = text
  hubCounts.replaceChildren(...(isUp ? parts.map(countElement) : [text]))
  decipher(hubCounts, textNodesOf(hubCounts, { isDeep: true }))
}

function countElement(part) {
  const element = document.createElement('span')
  element.className = `hub-count state-${part.state}${part.count > 0 ? ' is-live' : ''}`
  const dot = document.createElement('span')
  dot.className = 'hub-dot'
  element.append(dot, part.text)
  return element
}

/** The plan's 5-hour and weekly limits, as the sessions last read them. */
function showLimits(sessions) {
  const chips = planLimits(sessions).map(limit => {
    const chip = document.createElement('span')
    chip.className = limit.isHigh ? 'limit high' : 'limit'
    chip.style.setProperty('--used', `${Math.min(100, Math.max(0, limit.percent))}%`)
    chip.textContent = limit.text
    return chip
  })
  const same = chips.length === limits.children.length && chips.every((chip, i) => limits.children[i].textContent === chip.textContent && limits.children[i].className === chip.className)
  if (!same) limits.replaceChildren(...chips)
}

// Narsil's level at the top, and her celebration over the core when she levels up or grows.
function showLevel(sessions) {
  const xp = narsilLevel(sessions)
  if (xp === undefined) {
    level.hidden = true
    return
  }
  const text = levelText(xp)
  if (level.textContent !== text) level.textContent = text
  level.hidden = false
  const celebration = celebrationOf(shownXp, xp)
  shownXp = xp
  if (celebration) {
    celebrating = celebration
    clearTimeout(celebrationTimer)
    celebrationTimer = setTimeout(() => {
      celebrating = undefined
      drawNarsil()
    }, MILESTONE_MS[celebration.kind])
  }
  drawNarsil()
}

// Narsil acts out the shown session's mood at her stage, as narsil-pet draws her. Redrawn only when that changes:
// a new drawing starts her animations over.
function drawNarsil() {
  const mood = moodOf(current)
  const stage = shownXp?.stage ?? 1
  const key = [mood, stage, celebrating?.kind, celebrating?.level, celebrating?.stage].join('|')
  if (key === drawnNarsil) return
  drawnNarsil = key
  narsilRoot.innerHTML = `<style>:host{display:block}svg{display:block;width:100%;height:100%}</style>${sprite(mood, stage, celebrating)}`
  narsil.setAttribute('aria-label', celebrating?.text ?? `Narsil: ${mood}`)
}

// Her box over the core, in the page's pixels, wherever the map's drawing is scaled to.
function placeNarsil() {
  const toPage = map.querySelector('svg')?.getScreenCTM()
  const area = narsil.offsetParent?.getBoundingClientRect()
  if (!toPage || !area) return
  const box = spriteBox(CORE_AT)
  const at = new DOMPoint(box.x, box.y).matrixTransform(toPage)
  Object.assign(narsil.style, {
    left: `${at.x - area.left}px`,
    top: `${at.y - area.top}px`,
    width: `${box.width * toPage.a}px`,
    height: `${box.height * toPage.d}px`,
  })
}

// Claude's actions between two messages, one row each: closed it names the last, opened it lists them all.
const activity = createActivity()
const openRuns = new Set()
let drawnActions

function activityRow(actions) {
  const key = actions[0].id
  const details = Object.assign(document.createElement('details'), { open: openRuns.has(key) })
  details.addEventListener('toggle', () => (details.open ? openRuns.add(key) : openRuns.delete(key)))
  const summary = Object.assign(document.createElement('summary'), { textContent: activityHead(actions) })
  const list = document.createElement('ul')
  list.append(
    ...actions.map(a =>
      Object.assign(document.createElement('li'), {
        className: a.status,
        textContent: `${activityMark(a.status)} ${a.isAgent ? 'Agente: ' : ''}${a.label}`,
      }),
    ),
  )
  details.append(summary, list)
  const li = Object.assign(document.createElement('li'), { className: 'activity' })
  li.append(details)
  return li
}

function showChat(entries) {
  const actions = current === undefined ? [] : activity.of(current.sessionId)
  const actionsKey = actions.map(a => `${a.id}:${a.status}`).join(',')
  if (drawnChat !== undefined && !chatChanged(drawnChat, entries) && actionsKey === drawnActions) return
  drawnChat = entries
  drawnActions = actionsKey
  const atBottom = scrollsToEnd({
    drawn: drawnChatSession,
    shown: current?.sessionId,
    below: log.scrollHeight - log.scrollTop - log.clientHeight,
  })
  drawnChatSession = current?.sessionId
  const items = withActivity(entries, actions).map(({ message: m, actions: run }) => {
    if (run) return activityRow(run)
    const li = document.createElement('li')
    li.className = m.from === 'you' ? 'you' : 'claude'
    // Claude's answers as their Markdown reads; yours as you wrote them. Each copies as written, each code block alone.
    if (m.from === 'you') li.textContent = m.text
    else li.append(...markdownElements(document, m.text))
    for (const pre of li.querySelectorAll('pre')) pre.append(copyButton(() => pre.querySelector('code')?.textContent ?? '', 'Copiar código'))
    li.append(copyButton(() => m.text, 'Copiar mensaje'))
    return li
  })
  if (items.length === 0) {
    const li = document.createElement('li')
    li.className = 'empty-chat'
    li.textContent = current === undefined ? 'Sin sesiones: abre Claude Code con el mod.' : 'Sin mensajes en esta sesión todavía.'
    items.push(li)
  }
  log.replaceChildren(...items)
  if (drawnLive !== undefined) log.append(liveItem)
  log.append(...queuedItems)
  if (atBottom) log.scrollTop = log.scrollHeight
}

// The reply the shown session is writing, as a last dim bubble after its chat: read twice a second while its turn
// runs, gone once Claude's answer reaches the chat.
const LIVE_MS = 500
const liveItem = Object.assign(document.createElement('li'), { className: 'claude live' })
let drawnLive
function showLive(text) {
  if (text === drawnLive) return
  drawnLive = text
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40
  if (text === undefined) liveItem.remove()
  else {
    liveItem.replaceChildren(...markdownElements(document, text))
    let end = liveItem
    while (end.lastElementChild) end = end.lastElementChild
    end.append(Object.assign(document.createElement('span'), { className: 'caret' }))
    log.append(liveItem)
  }
  if (atBottom) log.scrollTop = log.scrollHeight
}

async function liveLoop() {
  const shown = current
  try {
    const live = shown?.running === true ? await api.live(shown.sessionId) : null
    if (current?.sessionId === shown?.sessionId) showLive(liveText(current, live))
  } catch {
    showLive(undefined)
  }
  setTimeout(liveLoop, LIVE_MS)
}

// A copy button: the text goes to the clipboard through the main process, and the button says so for a moment.
function copyButton(textOf, title) {
  const button = Object.assign(document.createElement('button'), { type: 'button', className: 'copy', textContent: '⧉', title })
  button.addEventListener('click', async event => {
    event.stopPropagation()
    const isCopied = await api.copy(textOf())
    button.textContent = isCopied ? '✓ Copiado' : '✗ No se copió'
    button.classList.add('done')
    setTimeout(() => {
      button.textContent = '⧉'
      button.classList.remove('done')
    }, 1500)
  })
  return button
}

// Your messages still waiting in the hub, after the chat: dim, each with a pencil that takes it back into the box and
// a cross that cancels it. One the session took meanwhile is said so.
let queuedItems = []
let drawnQueue = ''

function showQueue(queue) {
  const key = queue.map(p => p.id).join(',')
  if (key === drawnQueue) return
  drawnQueue = key
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40
  for (const item of queuedItems) item.remove()
  queuedItems = queue.map(queuedItem)
  log.append(...queuedItems)
  if (atBottom) log.scrollTop = log.scrollHeight
}

function queuedItem(prompt) {
  const li = Object.assign(document.createElement('li'), { className: 'you queued' })
  const tag = Object.assign(document.createElement('span'), { className: 'queued-tag', textContent: 'En cola' })
  const edit = Object.assign(document.createElement('button'), { type: 'button', className: 'queued-edit', textContent: '✎', title: 'Editar: vuelve al cuadro' })
  const cancel = Object.assign(document.createElement('button'), { type: 'button', className: 'queued-cancel', textContent: '✕', title: 'Cancelar' })
  edit.addEventListener('click', () => takeBack(prompt, true))
  cancel.addEventListener('click', () => takeBack(prompt, false))
  li.append(Object.assign(document.createElement('span'), { textContent: prompt.text }), tag, edit, cancel)
  return li
}

async function takeBack(prompt, isEdit) {
  if (current === undefined) return
  const taken = await api.unqueue(current.sessionId, prompt.id)
  if (taken === false) note.textContent = 'Ya lo tomó: el mensaje entró en la conversación.'
  else if (taken === null) note.textContent = 'No se pudo quitar de la cola: el hub no respondió.'
  else if (isEdit) {
    input.value = input.value.trim() === '' ? prompt.text : `${input.value}\n${prompt.text}`
    fitInput()
    input.focus()
    note.textContent = 'Lo saqué de la cola: edítalo y envíalo de nuevo.'
  } else note.textContent = 'Mensaje cancelado.'
  const queue = await api.queue(current.sessionId)
  if (queue !== null) showQueue(queue)
}

// The question the shown session's last wrap_up left you, above the box. A reply sent stays marked until the session
// takes it (its question clears with your message); another question draws a new card.
const nextStepCard = $('next-step')
let drawnNextStep
let sentReply
function showNextStep(session, sent) {
  const next = session?.next
  const key = next ? JSON.stringify([session.sessionId, next.ask, next.replies]) : undefined
  if (sent !== undefined) sentReply = { key, text: sent }
  else if (key !== drawnNextStep) sentReply = undefined
  else return
  drawnNextStep = key
  if (!next) {
    nextStepCard.hidden = true
    nextStepCard.replaceChildren()
    return
  }
  const ask = Object.assign(document.createElement('p'), { className: 'ask', textContent: next.ask })
  const replies = document.createElement('div')
  replies.className = 'replies'
  next.replies.forEach((reply, index) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: index === 0 ? 'primary' : 'secondary', textContent: reply })
    button.disabled = sentReply !== undefined
    button.addEventListener('click', async () => {
      if (await sendToShown(reply)) showNextStep(session, reply)
    })
    replies.append(button)
  })
  const hint = document.createElement('p')
  hint.className = 'hint'
  hint.textContent =
    sentReply !== undefined
      ? `Respondiste: ${sentReply.text}`
      : next.replies.length > 0
        ? 'Toca una respuesta o dila en voz alta.'
        : 'Responde en el chat o por voz.'
  nextStepCard.replaceChildren(ask, replies, hint)
  nextStepCard.hidden = false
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
  map.innerHTML = drawMap(board, now, null)
  map.setAttribute('aria-label', describeMap(board))
  placeNarsil()
}

async function tick() {
  const asked = performance.now()
  const sessions = await api.sessions()
  if (sessions === null) {
    isHubDown = true
    showHub(null)
    return
  }
  // A hub that came back may be a new one, numbering its events from 1 again.
  if (isHubDown) {
    boards.restart()
    activity.restart()
  }
  isHubDown = false
  showHub(sessions, performance.now() - asked)
  followOpening(sessions)
  followApprovals(sessions)
  const next = nextShown({ sessions, chosen, awaited, now: Date.now(), isHeld: composing() })
  chosen = next.chosen
  awaited = next.awaited
  showConversations(sessions, next.shown?.sessionId)
  showLimits(sessions)
  showLevel(sessions)
  knownSessions = sessions
  followBriefing(sessions)
  for (const line of notices.sessions(sessions, next.shown?.sessionId)) speaker.add(line)
  names = new Map(sessions.map(s => [s.sessionId, sessionName(s, sessions)]))
  const events = await api.events(boards.since)
  if (events !== null) {
    boards.take(events)
    activity.take(events)
  }

  const before = current?.sessionId
  current = next.shown
  if (current?.sessionId !== before) {
    drawnChat = undefined
    void refreshSwitches()
  }
  const chat = current === undefined ? [] : await api.chat(current.sessionId)
  if (chat !== null) showChat(chat)
  const queue = current === undefined ? [] : await api.queue(current.sessionId)
  if (queue !== null) showQueue(queue)
  showNextStep(current)
  showPause(current)
  showSuggestion(current)
  if (chat !== null && current !== undefined) {
    const taken = heard.chat(current.sessionId, chat)
    if (taken) tell(taken)
    const answers = reader.chat(current.sessionId, sessionName(current), chat)
    if (answers.length > 0 && !speaker.isMuted()) replier.answered(current.sessionId, chat, { isAsked: (current.next?.replies.length ?? 0) > 0 })
    for (const text of answers) speaker.add(text)
    if (readOnShow === current.sessionId) {
      readOnShow = undefined
      // An answer read already is not read again: only a newer one is.
      const last = reader.last(current.sessionId, sessionName(current), chat)
      if (last !== null) speaker.add(last ?? 'Todavía no tiene respuestas.')
    }
  }
  drawBoard(current?.sessionId !== before)
  drawNarsil()
  // The panel speaks of the session it was opened for: another one shown closes it.
  if (!tune.hidden) {
    if (current?.sessionId !== tunedFor) closeTune()
    else tuneNow.textContent = nowRunning(current)
  }

  // null is no news (a record being written, the hub away): the panels keep what they show. The picture
  // already drawn is named so it is not sent again; another session starts without one.
  // Warnings also says what every session needs: the spending brake, what waits on you, CI and branches.
  const alerts = orchestrationWarnings(sessions)
  for (const line of reader.warnings(alerts)) speaker.add(line)
  const isNewSession = current?.sessionId !== projectOf
  const known = isNewSession ? undefined : heldPicture
  const record = current === undefined ? { project: null } : await api.project(current.sessionId, known)
  // Plan: the conversation's own task list; Warnings: what Claude flagged and the repository's vulnerabilities.
  const work = {
    steps: current?.steps ?? [],
    prs: current?.prs,
    // An idea you decided leaves at once; one Anduril refused comes back under a new id.
    proposals: (current?.proposals ?? []).filter(idea => !decided.has(idea.id)),
    anduril: current?.anduril,
    branchPr: current?.ci?.pr,
    notes: current?.notes ?? [],
    audit: current === undefined ? null : await api.audit(current.sessionId),
  }
  if (record !== null) {
    panels.show(record.project, { isNewSession, alerts, ...work })
    projectOf = current?.sessionId
    shownProject = record.project
    // The concept picture is no panel's now; naming the one held still keeps it from crossing over every second.
    heldPicture = record.project?.concept?.picture ?? undefined
  } else {
    // No news of the record: it stays as drawn. Another session's record not readable yet still shows that session's
    // Plan and Warnings, which are no part of the record; the record follows once it reads.
    panels.show(isNewSession ? null : shownProject, { isNewSession, alerts, ...work })
    if (isNewSession) {
      projectOf = current?.sessionId
      shownProject = null
    }
  }
}

async function loop() {
  try {
    await tick()
  } catch {
    showHub(null)
  }
  if (!isAsking) {
    isAsking = true
    void askLoop()
  }
  setTimeout(loop, POLL_MS)
}

// The asks are fetched on their own and often, so a permission is read as soon as it arrives; they start once the
// first round has named the sessions.
let isAsking = false
async function askLoop() {
  try {
    const asks = await api.asks()
    if (asks !== null) {
      cards.show(asks)
      approver.asks(asks)
    }
  } catch {
    // The main round says when the hub is down.
  }
  setTimeout(askLoop, ASK_POLL_MS)
}

// Shows a session, picked in Conversaciones or by voice, and reads its last answer unless it was read already.
function showSession(id) {
  chosen = id
  readOnShow = id
  awaited = undefined
  void tick()
}

// Every conversation with its state, context and cache, each in its kept place: a click shows it, its arrow opens it
// in Claude, its ✕ removes it.
const conversationList = document.querySelector('#conversations .conversations')
const ORDER_KEY = 'mastermind.conversationOrder'
let conversationOrder = readOrder()
function readOrder() {
  try {
    const order = JSON.parse(localStorage.getItem(ORDER_KEY) ?? '[]')
    return Array.isArray(order) ? order.filter(id => typeof id === 'string') : []
  } catch {
    return []
  }
}
const saveOrder = () => localStorage.setItem(ORDER_KEY, JSON.stringify(conversationOrder))
let drawnConversations
let conversationRowsShown = []
function showConversations(sessions, shownId) {
  const order = keptOrder(conversationOrder, sessions)
  if (order.length !== conversationOrder.length || order.some((id, at) => id !== conversationOrder[at])) {
    conversationOrder = order
    saveOrder()
  }
  const rows = conversationRows(sessions, shownId, Date.now(), conversationOrder)
  conversationRowsShown = rows
  const key = JSON.stringify(rows)
  if (key === drawnConversations) return
  drawnConversations = key
  const items = rows.map(row => {
    const li = document.createElement('li')
    li.className = `conversation state-${row.state}${row.isShown ? ' is-shown' : ''}`
    const main = document.createElement('button')
    main.type = 'button'
    main.className = 'conversation-main'
    main.title = row.isShown ? 'La conversación que ves' : 'Ver esta conversación'
    if (row.isShown) main.setAttribute('aria-current', 'true')
    const state = document.createElement('span')
    state.className = 'conversation-state'
    state.textContent = `● ${row.label}`
    const name = document.createElement('span')
    name.className = 'conversation-name'
    name.textContent = row.isOrchestrator ? `${row.name} · orquestadora` : row.name
    const meta = document.createElement('span')
    meta.className = 'conversation-meta'
    meta.append(state)
    if (row.context) {
      const bar = document.createElement('span')
      bar.className = `conversation-bar level-${row.context.level}`
      bar.style.setProperty('--fill', `${row.context.percent}%`)
      const percent = document.createElement('span')
      percent.className = `conversation-percent level-${row.context.level}`
      percent.textContent = `${row.context.percent} %`
      if (row.context.note) percent.title = bar.title = `Contexto: ${row.context.note}`
      meta.append(bar, percent)
    } else {
      const none = document.createElement('span')
      none.className = 'conversation-percent'
      none.textContent = 'Contexto: —'
      meta.append(none)
    }
    if (row.cache) {
      const cache = document.createElement('span')
      cache.className = 'conversation-cache'
      cache.textContent = cacheShort(row.cache)
      cache.title = row.cache
      meta.append(cache)
    }
    main.append(name)
    if (row.isShown) {
      const here = document.createElement('span')
      here.className = 'conversation-here'
      here.textContent = 'aquí'
      main.append(here)
    }
    main.append(meta)
    main.addEventListener('click', () => {
      if (!row.isShown) showSession(row.sessionId)
    })
    const open = document.createElement('button')
    open.type = 'button'
    open.className = 'conversation-open'
    open.textContent = '↗'
    open.title = 'Abrir en Claude'
    open.setAttribute('aria-label', `Abrir ${row.name} en Claude`)
    open.addEventListener('click', () => void api.openInClaude?.(row.sessionId))
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'conversation-open conversation-remove'
    remove.textContent = '✕'
    remove.title = 'Quitar y archivar en Claude'
    remove.setAttribute('aria-label', `Quitar ${row.name} y archivarla en Claude`)
    remove.addEventListener('click', () => void removeConversation(row))
    li.append(main, open, remove)
    return li
  })
  if (items.length === 0) {
    const empty = document.createElement('li')
    empty.className = 'empty'
    empty.textContent = 'Sin conversaciones: abre Claude Code con el mod.'
    items.push(empty)
  }
  conversationList.replaceChildren(...items)
}

// The model and effort of the session shown, from Narsil at the core of the map.
const tune = $('tune')
const tuneModel = $('tune-model')
const tuneEffort = $('tune-effort')
const tuneNow = $('tune-now')
for (const model of MODELS) tuneModel.add(new Option(model.name, model.id))
for (const effort of EFFORTS) tuneEffort.add(new Option(effort.name, effort.id))
// The session the panel was opened for.
let tunedFor

// Whether a pointer is on the core, in the map's own units.
function isOnCore(event) {
  const svg = map.querySelector('svg')
  const toMap = svg?.getScreenCTM()?.inverse()
  if (!toMap) return false
  const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(toMap)
  return Math.hypot(at.x - CORE_AT.x, at.y - CORE_AT.y) <= CORE_AT.r
}

function openTune() {
  tunedFor = current.sessionId
  const at = picked(current)
  tuneModel.value = at.model
  tuneEffort.value = at.effort
  $('tune-title').textContent = `Modelo y esfuerzo de ${sessionName(current, knownSessions)}`
  tuneNow.textContent = nowRunning(current)
  tune.hidden = false
  tuneModel.focus()
}

function closeTune() {
  tune.hidden = true
  tunedFor = undefined
}

map.addEventListener('click', event => {
  if (current !== undefined && isOnCore(event)) openTune()
})
map.addEventListener('mousemove', event => map.classList.toggle('on-core', current !== undefined && isOnCore(event)))
map.addEventListener('mouseleave', () => map.classList.remove('on-core'))
$('tune-close').addEventListener('click', closeTune)
tune.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeTune()
})
tune.addEventListener('submit', async event => {
  event.preventDefault()
  if (tunedFor === undefined) return
  const { choice, said } = choiceFrom(tuneModel.value, tuneEffort.value)
  const held = await api.choose(tunedFor, choice)
  note.textContent = held === null ? 'No se pudo cambiar: el hub no lo aceptó.' : said
  if (held !== null) closeTune()
  void tick()
})

// Idea or orchestrator mode opened in a session: show it, as soon as the hub knows it.
api.onFocus(sessionId => {
  awaited = { sessionId, until: Date.now() + AWAIT_MS }
  void tick()
})

const PAUSE_LABELS = { stop: 'Detener la conversación', resume: 'Reanudar la conversación' }

/** The chat's Detener or Reanudar for the session shown, or none. */
function showPause(session) {
  const action = pauseAction(session)
  pauseButton.hidden = action === undefined
  const shown = `${session?.sessionId} ${action}`
  if (action === undefined || pauseButton.dataset.shown === shown) return
  pauseButton.dataset.shown = shown
  pauseButton.dataset.action = action
  pauseButton.disabled = false
  pauseButton.title = PAUSE_LABELS[action]
  pauseButton.setAttribute('aria-label', PAUSE_LABELS[action])
}

pauseButton.addEventListener('click', async () => {
  const session = current
  const action = pauseAction(session)
  if (action === undefined) return
  pauseButton.disabled = true
  const isTaken = action === 'stop' ? await api.stop(session.sessionId) : await sendToShown(RESUME_TEXT)
  if (action === 'stop') note.textContent = isTaken ? `Deteniendo ${sessionName(session, knownSessions)}…` : 'No se pudo detener: el hub no lo aceptó.'
  if (!isTaken) pauseButton.disabled = false
})

const PLACEHOLDER = input.placeholder
// The suggestion each session had up when a message went to it: not offered again.
const passedSuggestions = new Map()

/** The session's suggested prompt, dim in the empty box, for the right arrow or Tab to take. */
function showSuggestion(session) {
  const suggestion = suggestionFor(session, passedSuggestions)
  input.placeholder = suggestion ?? PLACEHOLDER
  input.title = suggestion ? 'Flecha derecha o Tab: usar la sugerencia' : ''
}

/** Fits the box to its lines, up to the most the styles let it grow. */
function fitInput() {
  input.style.height = 'auto'
  input.style.height = `${input.scrollHeight + input.offsetHeight - input.clientHeight}px`
}

input.addEventListener('input', fitInput)

// The session's slash commands, over the box while it starts with a slash: ↑ and ↓ choose, Tab or a click completes
// the name, Enter completes a pickedCommand one or else sends, Esc closes. Each session's list is read again after a while.
const commandList = $('command-list')
const COMMANDS_STALE_MS = 30_000
const commandsOf = new Map()
let offered = []
let pickedCommand = -1
let dismissed

function showCommands() {
  const id = current?.sessionId
  const cached = id === undefined ? undefined : commandsOf.get(id)
  if (id !== undefined && input.value.startsWith('/') && (!cached || Date.now() - cached.at > COMMANDS_STALE_MS)) {
    commandsOf.set(id, { at: Date.now(), commands: cached?.commands ?? [] })
    void api.commands(id).then(list => {
      if (!Array.isArray(list)) return
      commandsOf.set(id, { at: Date.now(), commands: list })
      showCommands()
    })
  }
  offered = input.value === dismissed ? [] : commandMatches(cached?.commands ?? [], input.value)
  if (pickedCommand >= offered.length) pickedCommand = -1
  commandList.replaceChildren(
    ...offered.map((command, index) => {
      const li = Object.assign(document.createElement('li'), { role: 'option' })
      li.setAttribute('aria-selected', String(index === pickedCommand))
      li.append(
        Object.assign(document.createElement('span'), { className: 'name', textContent: `/${command.name}` }),
        Object.assign(document.createElement('span'), { className: 'description', textContent: command.description }),
      )
      li.addEventListener('mousedown', event => {
        event.preventDefault()
        completeCommand(command.name)
      })
      return li
    }),
  )
  commandList.hidden = offered.length === 0
}

function completeCommand(name) {
  input.value = `/${name} `
  input.setSelectionRange(input.value.length, input.value.length)
  pickedCommand = -1
  fitInput()
  showCommands()
}

input.addEventListener('input', () => {
  pickedCommand = -1
  showCommands()
})

input.addEventListener('keydown', event => {
  if (commandList.hidden || event.isComposing) return
  const moves = { ArrowDown: 1, ArrowUp: -1 }
  if (event.key in moves) {
    // The box itself is one more stop on the ring, before the first command.
    const stops = offered.length + 1
    pickedCommand = ((pickedCommand + 1 + moves[event.key] + stops) % stops) - 1
    showCommands()
  } else if (event.key === 'Tab' && !event.shiftKey) completeCommand(offered[Math.max(pickedCommand, 0)].name)
  else if (event.key === 'Enter' && !event.shiftKey && pickedCommand >= 0) completeCommand(offered[pickedCommand].name)
  else if (event.key === 'Escape') {
    dismissed = input.value
    showCommands()
  } else return
  event.preventDefault()
  event.stopImmediatePropagation()
})

input.addEventListener('keydown', event => {
  if (!sendsOnEnter({ key: event.key, shiftKey: event.shiftKey, isComposing: event.isComposing })) return
  event.preventDefault()
  form.requestSubmit()
})

input.addEventListener('keydown', event => {
  const suggestion = suggestionFor(current, passedSuggestions)
  if (!takesSuggestion({ key: event.key, value: input.value, suggestion, shiftKey: event.shiftKey, isComposing: event.isComposing })) return
  event.preventDefault()
  input.value = suggestion
  input.setSelectionRange(suggestion.length, suggestion.length)
  fitInput()
})

/** Queues a prompt for the session shown; whether the hub took it, with the note saying so. */
async function sendToShown(text) {
  if (current === undefined) {
    note.textContent = chosen === undefined ? 'No hay sesión a la que enviarlo.' : 'La conversación a la que escribías ya no está: el mensaje queda en el cuadro.'
    return false
  }
  // It would wait in the session's queue behind the app's card, sent only once you click it: it stays in the box.
  if (current.approval) {
    tell('Esa conversación espera que apruebes en la app de Claude; tu mensaje queda en el cuadro hasta entonces.')
    void api.showClaude?.()
    return false
  }
  const sent = attached
  const count = sent.length
  const isQueued = await api.prompt(current.sessionId, withAttachments(text, sent))
  if (isQueued && current.suggestion) {
    passedSuggestions.set(current.sessionId, current.suggestion)
    showSuggestion(current)
  }
  const to = sessionName(current, knownSessions)
  const files = count === 0 ? '' : count === 1 ? ' con 1 adjunto' : ` con ${count} adjuntos`
  note.textContent = isQueued ? `Enviado a ${to}${files}.` : 'No se pudo enviar: el hub no lo aceptó.'
  if (isQueued && count > 0) {
    // A file attached while it was being sent waits for the next message.
    attached = attached.filter(file => !sent.includes(file))
    showAttached()
  }
  return isQueued
}

// A link in Claude's answers opens in the default browser; the main process opens only web addresses.
log.addEventListener('click', async event => {
  const link = event.target.closest?.('li.claude a[title]')
  if (!link) return
  event.preventDefault()
  if (!(await api.openLink(link.title))) note.textContent = 'Ese enlace no es una dirección web: no lo abrí.'
})

// An idea proposed in Ideas: ✓ sends it to Anduril through the session's mod, ✗ drops it.
$('ideas').addEventListener('click', async event => {
  const button = event.target.closest?.('button.approve[data-id], button.discard[data-id]')
  if (!button || !current) return
  const id = button.dataset.id
  const isApproved = button.classList.contains('approve')
  decided.add(id)
  button.closest('li')?.remove()
  const isQueued = await api.decide(current.sessionId, id, isApproved)
  if (isQueued) note.textContent = isApproved ? 'Idea aprobada: se guarda en Anduril.' : 'Idea descartada.'
  else {
    decided.delete(id)
    note.textContent = 'No se pudo enviar la decisión: el hub no la aceptó.'
  }
})

// A pull request listed in Plan opens in the default browser.
$('plan').addEventListener('click', async event => {
  const button = event.target.closest?.('button.pr[title]')
  if (!button) return
  if (!(await api.openLink(button.title))) note.textContent = 'Ese PR no tiene una dirección web: no lo abrí.'
})

form.addEventListener('submit', async event => {
  event.preventDefault()
  const text = input.value.trim()
  if (text === '' && attached.length === 0) return
  if (await sendToShown(text)) {
    input.value = ''
    fitInput()
    showCommands()
  }
})

// Files for the next message, typed or dictated: picked with the clip, dropped on the chat or pasted. Each is a
// copy in Mastermind's attachments folder; the message lists their paths, and Claude opens them with Read.
let attached = []

function showAttached() {
  attachedList.hidden = attached.length === 0
  attachedList.replaceChildren(
    ...attached.map(file => {
      const li = document.createElement('li')
      li.className = 'attached-file'
      li.title = file.path
      const name = document.createElement('span')
      name.className = 'attached-name'
      name.textContent = file.name
      const size = document.createElement('span')
      size.className = 'attached-size'
      size.textContent = sizeLabel(file.size)
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'attached-remove'
      remove.textContent = '✕'
      remove.title = `Quitar «${file.name}»`
      remove.setAttribute('aria-label', remove.title)
      remove.addEventListener('click', () => {
        attached = attached.filter(other => other !== file)
        showAttached()
      })
      li.append(name, size, remove)
      return li
    }),
  )
}

/** Keeps what was attached and says what was not. */
function took(result, name) {
  if (result?.error) note.textContent = attachError(result.name ?? name, result.error)
  else if (result) attached = [...attached, result]
}

// A file is copied only while the message has room for it: a copy left over would be one Claude may read.
const room = () => ATTACHED_MAX - attached.length
const sayFull = name => (note.textContent = attachError(name, 'over-limit'))

// «Agrega un pantallazo de Chrome», «agrega el archivo informe que está en Descargas»: attached by voice, as the
// clip does; the repository looked into is the shown session's folder.
const attachVoice = createAttachVoice({
  speak: text => sayOpen(text),
  capture: { screenshot: async target => api.attach.screenshot(target), screenshotOf: async id => api.attach.screenshotOf(id) },
  files: { find: async query => api.attach.find(query), found: async id => api.attach.found(id) },
  attach: file => {
    attached = [...attached, file]
    showAttached()
  },
  room,
  repo: () => current?.cwd,
})

async function attachFiles(files) {
  if (!api.attach) return
  for (const file of files) {
    const name = file.name || 'imagen pegada'
    if (room() <= 0) {
      sayFull(name)
      break
    }
    took(await api.attach.add(file).catch(() => ({ error: 'unreadable' })), name)
  }
  showAttached()
}

attachButton.addEventListener('click', async () => {
  if (!api.attach) return
  if (room() <= 0) {
    sayFull('archivo')
    return
  }
  for (const result of (await api.attach.pick(room()).catch(() => [])) ?? []) took(result, 'archivo')
  showAttached()
})

// A file dropped anywhere else would only make the window try to open it.
for (const type of ['dragover', 'drop']) document.addEventListener(type, event => event.preventDefault())
chatPanel.addEventListener('dragover', event => {
  if (event.dataTransfer?.types.includes('Files')) chatPanel.classList.add('dropping')
})
chatPanel.addEventListener('dragleave', event => {
  if (!chatPanel.contains(event.relatedTarget)) chatPanel.classList.remove('dropping')
})
chatPanel.addEventListener('drop', event => {
  chatPanel.classList.remove('dropping')
  const files = [...(event.dataTransfer?.files ?? [])]
  if (files.length > 0) void attachFiles(files)
})
// A pasted image or file is attached; pasted text goes in the box as usual, even when the clipboard also holds a
// picture of it (Word, Excel and web pages put both). Another field of the window (a card's answer) is left alone.
document.addEventListener('paste', event => {
  if (event.target !== input && event.target?.closest?.('input, textarea, [contenteditable]')) return
  const files = [...(event.clipboardData?.files ?? [])]
  if (files.length === 0 || event.clipboardData.getData('text/plain').trim() !== '') return
  event.preventDefault()
  void attachFiles(files)
})

// A thumb down mutes the microphone and the voice, a thumb up turns both back on: each kept, as its button keeps it.
async function muteAll(isOn) {
  speaker.setMuted(isOn)
  localStorage.setItem(MUTED_KEY, String(isOn))
  replier.drop()
  showSpeaker()
  const state = await api.voice?.mute(isOn)
  if (state) showVoice(state)
  note.textContent = isOn ? 'Micrófono y voz silenciados: el pulgar arriba los activa.' : 'Micrófono y voz activados.'
}

// The index pointing up with the microphone muted: on again, kept as its button keeps it, then a dictation.
async function unmuteAndDictate() {
  const state = await api.voice?.mute(false)
  if (state) showVoice(state)
  void api.voice?.dictate()
}

// The voice: "Narsil" or the microphone opens a dictation; its text goes to the session shown, as the chat
// box's does. A dictation that cannot be sent waits in the box, never lost.
function showVoice(state) {
  isMicMuted = state.ear === 'muted'
  if (!isMicMuted) setInCall(false)
  for (const [button, look] of [
    [mic, micFor(state)],
    [micMute, muteFor(state)],
  ]) {
    button.disabled = look.disabled
    button.setAttribute('aria-pressed', String(look.pressed))
    button.title = look.title
    button.setAttribute('aria-label', look.title)
  }
}

// Changing the session shown by voice. What it says shows under the chat too, so a muted voice still tells you.
const switcher = createSwitcher({
  speak: text => {
    note.textContent = text
    void speaker.first(text)
  },
  show: showSession,
})

// «Abre una conversación en anduril (para …)»: the Claude app opens a draft of a new conversation in that repository,
// with what it is for written in it; you send it, and the window shows it once it reports in that folder.
const OPEN_AWAIT_MS = 300_000
let repos = []
const readRepos = async () => {
  repos = (await api.repos?.()) ?? repos
}
void readRepos()
// { path, name, known, until }: the folder a new session is awaited in, and the sessions there were before.
let openingIn
// How long after the draft opens a «Confirmo» still sends it.
const DRAFT_SEND_MS = 120_000
// { name, until }: the draft with something written in it that a «Confirmo» sends.
let draft
const SURE_WORD = new Set(['High', 'Medium'])
function sayOpen(text) {
  note.textContent = text
  void speaker.first(text)
}

/** Whether the dictation asked to open one of the shown repository's open pull requests; then it is done here. */
function opensPr(text) {
  const number = prFrom(text)
  if (number === undefined) return false
  const name = current ? sessionName(current, knownSessions) : 'esta conversación'
  const pr = current?.prs?.find(open => open.number === number)
  if (!pr) {
    sayOpen(`No veo el PR ${number} abierto en ${name}.`)
    return true
  }
  void api.openLink(pr.url).then(isOpen => sayOpen(isOpen ? `Abrí el PR ${number} en el navegador.` : `No pude abrir el PR ${number}.`))
  return true
}

/** Whether the dictation asked for a voice call with Claude in the shown conversation; then it is done here. */
function calls(text) {
  if (!callFrom(text)) return false
  const refused = callRefusedFor(current)
  if (refused === 'none' || !api.callClaude) {
    sayOpen('No hay conversación en la que abrir la llamada.')
    return true
  }
  const name = sessionName(current, knownSessions)
  if (refused === 'waiting') {
    sayOpen(`${name} espera tu respuesta a un permiso o una pregunta: no abro la llamada.`)
    return true
  }
  const said = {
    'no-mark': 'Primero marca el botón: pon el ratón sobre Hablar con Claude, en la app de Claude, y di «el botón de llamada está aquí».',
    'not-front': 'Claude no se puso delante: no pulsé nada.',
    resized: 'La ventana de Claude cambió de tamaño: no pulsé nada. Vuelve a marcar el botón.',
    moved: 'El ratón se movió justo antes del clic: no pulsé nada.',
  }
  void api
    .callClaude(current.sessionId)
    .catch(() => ({ outcome: 'failed' }))
    .then(async ({ outcome, difference } = {}) => {
      if (outcome === 'started') {
        setInCall(true)
        await muteAll(true)
        note.textContent = `Abrí la llamada con Claude en ${name}. Micrófono y voz de Mastermind silenciados: el pulgar arriba los activa.`
        return
      }
      if (outcome === 'changed') return sayOpen(`No veo el botón donde lo marcaste${difference === undefined ? '' : ` (diferencia ${difference})`}: no pulsé nada.`)
      sayOpen(said[outcome] ?? `No pude abrir la llamada en ${name}: ábrela en la app de Claude.`)
    })
  return true
}

/** Whether the dictation marked the call button under the mouse; then it is done here. */
function marksCall(text) {
  if (!marksCallFrom(text)) return false
  if (!api.markCallButton) return false
  void api
    .markCallButton()
    .catch(() => false)
    .then(outcome => {
      if (outcome === 'marked') return sayOpen('Guardé dónde está el botón de llamada.')
      if (outcome === 'not-on-claude') return sayOpen('Pon el ratón sobre Hablar con Claude, en la app de Claude, y vuelve a decirlo.')
      if (outcome === 'too-plain') return sayOpen('Ahí no veo ningún botón: pon el ratón justo encima del icono de Hablar con Claude y vuelve a decirlo.')
      sayOpen('No pude guardar el botón de llamada.')
    })
  return true
}

/** Whether the dictation asked to open a conversation; then it is done here. */
function opens(text) {
  const asked = openFrom(text, repos)
  if (!asked) return false
  if (asked.unknown) {
    sayOpen(`No encuentro el repositorio ${asked.unknown}.`)
    void readRepos()
    return true
  }
  openConversation(asked.repo, asked.task)
  return true
}

// The conversation told to act for the window: the orchestrator, else the session shown, never the one acted on.
/**
 * Opens a draft of a new conversation in the repository in the Claude app, then follows it once it reports; `purpose`
 * says what the draft is for («para programar la tarea»).
 */
function openConversation(repo, task, purpose = '') {
  const name = spokenName(repo.name)
  draft = undefined
  void api.newConversation(repo.path, task).then(isOpen => {
    if (!isOpen) return sayOpen(`No se pudo abrir la app de Claude en ${name}.`)
    openingIn = { path: repo.path, name, known: new Set(knownSessions.map(session => session.sessionId)), until: Date.now() + OPEN_AWAIT_MS }
    if (!task) return sayOpen(`Abrí una conversación en ${name} en la app de Claude: escribe para qué es y envíala.`)
    draft = { name, until: Date.now() + DRAFT_SEND_MS }
    sayOpen(`Abrí una conversación en ${name}${purpose ? ` ${purpose}` : ''} en la app de Claude. ¿La envío? Di «Confirmo», o envíala tú.`)
  })
}

/** A «Confirmo» for the draft just opened; true when it was taken for it. */
function sendsDraft(event) {
  return event.isolated === true && SURE_WORD.has(event.confidence) && sendDraft()
}

/** «Narsil, confirmo» dictated while a draft waits; true when it sent it instead of going to the conversation. */
function sendsDraftDictated(text) {
  if (!sendsDraftFrom(text) || !draft || Date.now() > draft.until) return false
  if (!knownSessions.some(session => session.approval)) return sendDraft()
  tell('Esa aprobación es de la app de Claude: apruébala con un clic en Claude.')
  void api.showClaude?.()
  return true
}

/** Sends the draft just opened, if one still waits; true when it does. */
function sendDraft() {
  if (!draft || Date.now() > draft.until) return false
  const { name } = draft
  draft = undefined
  void api.sendDraft().then(outcome => {
    if (outcome === 'sent') return sayOpen(`Envié la conversación en ${name}.`)
    if (outcome === 'not-front') return sayOpen(`No pude traer la app de Claude al frente: envía tú la conversación en ${name}.`)
    sayOpen(`No pude enviar la conversación en ${name}: envíala en la app de Claude.`)
  })
  return true
}

// Conversaciones' +: the repository and, optionally, what the conversation is for.
const newButton = $('new-conversation')
const newForm = $('new-conversation-form')
const newRepo = $('new-conversation-repo')
const newTask = $('new-conversation-task')
function closeNewForm() {
  newForm.hidden = true
  newButton.setAttribute('aria-expanded', 'false')
}
newButton.addEventListener('click', async () => {
  if (!newForm.hidden) return closeNewForm()
  await readRepos()
  const here = placeOf(current?.cwd).repository
  newRepo.replaceChildren(...repos.map(repo => new Option(repo.name, repo.path, false, repo.name === here)))
  newTask.value = ''
  newForm.hidden = false
  newButton.setAttribute('aria-expanded', 'true')
  newRepo.focus()
})
$('new-conversation-cancel').addEventListener('click', closeNewForm)
newForm.addEventListener('submit', event => {
  event.preventDefault()
  const repo = repos.find(known => known.path === newRepo.value)
  if (!repo) return
  closeNewForm()
  openConversation(repo, newTask.value.trim() || undefined)
})

/** Removes a conversation from the list and has the hub ask a session's mod to archive it in the Claude app. */
async function removeConversation(row) {
  if (!window.confirm(`¿Quitar ${row.name} de la lista y archivarla en Claude?`)) return
  const isAsked = (await api.archive(row.sessionId)) === true
  await api.forget(row.sessionId)
  conversationOrder = conversationOrder.filter(id => id !== row.sessionId)
  saveOrder()
  if (chosen === row.sessionId) chosen = undefined
  const name = spokenName(row.name)
  sayOpen(isAsked ? `Quité ${name}; la estoy archivando en Claude.` : `Quité ${name} de la lista; no pude pedir que la archiven en Claude.`)
  void tick()
}

/** Whether the dictation asked to schedule a cloud task («programa una tarea en backend para …»); then it is done here. */
function schedules(text) {
  const asked = scheduleFrom(text, repos)
  if (!asked) return false
  if (asked.unknown) {
    sayOpen(`No encuentro el repositorio ${asked.unknown}.`)
    void readRepos()
    return true
  }
  const name = spokenName(asked.repo.name)
  if (!asked.task) {
    sayOpen(`Dime qué debe hacer la tarea en ${name} y cuándo.`)
    return true
  }
  openConversation(asked.repo, scheduleOrder(asked.repo, asked.task), 'para programar la tarea')
  return true
}

// The cards of the Claude app a session waits on (approval): each new one brings Claude to the front, and Warnings
// reads it aloud. Only a click in Claude answers them; «Confirmo» says so.
let approvalsSeen = new Set()
function followApprovals(sessions) {
  const now = new Set(sessions.filter(session => session.approval).map(session => `${session.sessionId}
${session.approval}`))
  if ([...now].some(key => !approvalsSeen.has(key))) void api.showClaude?.()
  approvalsSeen = now
}

function followOpening(sessions) {
  if (!openingIn || composing()) return
  const found = newSessionIn(sessions, openingIn)
  if (found) {
    chosen = found.sessionId
    awaited = undefined
    sayOpen(`Ya estás en ${openingIn.name}.`)
    openingIn = draft = undefined
  } else if (Date.now() > openingIn.until) {
    sayOpen(`La conversación en ${openingIn.name} no empezó: su borrador sigue en la app de Claude.`)
    openingIn = undefined
  }
}

async function sendDictation(said) {
  const target = current?.sessionId
  const status = current?.status
  // A reply the session's question offers, said aloud or by its place, goes as its button writes it.
  const text = replyFor(said, current?.next?.replies ?? []) ?? said
  if (await sendToShown(text)) {
    if (text !== said) showNextStep(current, text)
    if (target === undefined) return
    replier.dictated(target, text)
    const now = heard.sent(target, text, status)
    if (now) tell(now)
    return
  }
  input.value = input.value.trim() === '' ? text : `${input.value} ${text}`
  fitInput()
}

// The dictation's phase as last shown: what a chime compares the next event with.
let dictationPhase = 'idle'
/** Whether you write or dictate a message now: meanwhile the conversation shown changes only by your click or voice. */
function composing() {
  return isComposing({ dictation: dictationPhase, draft: input.value })
}

if (api.voice) {
  api.voice.listen(event => {
    // You hear the microphone open and close, unless the window's voice is muted.
    const chime = chimeFor(dictationPhase, event)
    if (chime && !speaker.isMuted()) playChime((audioContext ??= new AudioContext()), chime)
    if (event.type === 'state') {
      dictationPhase = event.dictation
      showVoice(event)
    }
    // You speak: the window stops reading.
    if (event.type === 'state' && (event.dictation === 'connecting' || event.dictation === 'listening')) speaker.stop()
    // While a session waits on an approval of the Claude app, «Confirmo» never presses a key there: the card wants a click.
    if (event.type === 'confirm' && !approver.confirm(event)) {
      if (event.isolated === true && knownSessions.some(session => session.approval)) {
        tell('Esa aprobación es de la app de Claude: apruébala con un clic en Claude.')
        return void api.showClaude?.()
      }
      sendsDraft(event)
    }
    // A question waiting for its spoken answer takes the dictation; otherwise it goes to the session.
    // Then «ve a la conversación…» and a session's name shows that session; anything else is sent to the one shown.
    if (event.type === 'done') {
      return void (approver.dictation(event.text) || sendsDraftDictated(event.text) || opensPr(event.text) || marksCall(event.text) || calls(event.text) || opens(event.text) || schedules(event.text) || attachVoice.dictation(event.text) || switcher.dictation(event.text, knownSessions, current?.sessionId) || sendDictation(event.text))
    }
    const text = voiceNote(event)
    if (text !== undefined) note.textContent = text
  })
  void api.voice.state().then(state => {
    if (!state) return
    dictationPhase = state.dictation
    showVoice(state)
  })
  mic.addEventListener('click', () => void api.voice.dictate())
  // The mute closes the microphone itself: no «Narsil», no «Confirmo», no dictation until it is pressed again.
  micMute.addEventListener('click', async () => {
    const state = await api.voice.mute(micMute.getAttribute('aria-pressed') !== 'true')
    if (!state) return
    showVoice(state)
    note.textContent = state.ear === 'muted' ? 'Micrófono silenciado: no escucho nada hasta que lo actives.' : 'Micrófono activado.'
  })
}

setInterval(() => drawBoard(), REDRAW_MS)
// The map's drawing scales with the window: Narsil follows its core.
new ResizeObserver(() => placeNarsil()).observe(map)
drawNarsil()
void loop()
void liveLoop()
