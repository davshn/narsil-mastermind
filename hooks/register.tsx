import type { EngineInterface, Register } from 'claude-code'
import { attachmentsDir, isAttachment } from './attachments'
import { touchesHub } from './hub-guard'
import { chatFromMessages, fitting } from './chat'
import { bossSections, isOrchestrator, noteBrief, planLimits, registerBoss, reportStatus, startBoss } from './boss/register'
import { readBranch, readCi, readPrs } from './boss/repo'
import type { Branch, Ci, OpenPr } from './boss/repo'
import { CODE_CHECK_MS, HUB_PORT, ensureHub, hubFetch, isHubUp, restartStaleHub } from './hub'
import { ideaOpeningNote, ideaSections, registerIdea, startIdea } from './idea/register'
import { permissionSummary } from './label'
import { cacheField, cacheMinutesFor, contextField } from './usage'
import type { CacheField } from './usage'
import { hostSessionId, isWindowOpen, openWindow } from './window'
import { XP_GAIN, XP_KEY, isTestCommand, progressOf, xpOf } from './xp'
import type { XpReason } from './xp'
import { endMood, isAskingTool, isQuietTool, toolMood } from './mood'
import { spokenSummary } from './speak'
import { guessNext } from './suggest'
import { takeArchives } from './archive'
import type { Mood } from './mood'
import { fileFields, followFile, startFiles } from './files/register'
import { PROPOSE_TOOL_NAME, applyDecisions, hasProposals, projectName, proposalFields, proposeIdea, readTasks, startProposals } from './proposals/register'
import { WARNINGS_TOOL_NAME, clearNext, followCall, setWarnings, startWork, workFields, workSections } from './work/register'
import {
  feedCompactEnd,
  feedCompactStart,
  feedContextAdded,
  feedPreToolUse,
  feedPromptSubmit,
  feedReset,
  feedSkill,
  feedStepEnd,
  feedStepStart,
  feedToolEnd,
  feedToolStart,
  feedTurnComplete,
  feedTurnStart,
} from './map/feed'

type Status = 'error' | 'waiting' | 'working' | 'done' | 'idle'
type Decision = { decision: { behavior: 'allow' } | { behavior: 'deny'; message: string } }

const ASK_ID = /^[A-Za-z0-9-]{1,64}$/
const BEAT_MS = 5000
// How often a running turn asks the hub whether the window stopped it.
const STOP_MS = 1000
// How often, while the conversation's turn runs, the reply being written goes to the hub for the window's chat.
const LIVE_MS = 500
// The newest messages read to rebuild the chat: enough for its 200 entries, tool calls between them included.
const SEED_MESSAGES = 2400
// A permission has no time limit while the window is open: the mod asks the hub in rounds this long (under its 30 s
// cap) and, between them, checks the window is still open and the turn still running. The hub's wait costs the hook
// nothing; a sleep of its own counts against the engine's 10 s budget, so only a round the hub answered at once is
// followed by this pause.
const ASK_ROUND_MS = 25_000
const ROUND_PAUSE_MS = 1000
// A question waits this long at most: the engine ends a tool.call hook's calls at 20 minutes, and an ask it cut would
// stay open in the window.
const QUESTION_WAIT_MS = 19 * 60_000
// The repository (pull request checks, branch behind) is read at most this often: gh and ls-remote ask GitHub.
const REPO_EVERY_MS = 120_000

// This session as the hub knows it, set at session.start. The module's own
// variables start over on a hot reload, and session.start runs again then.
let sessionId = ''
let cwd = ''
// What the last turn came to; shown while no turn runs.
let outcome: Status = 'idle'
let isTurnRunning = false
// The main loop's running turn, which the window's Detener ends; and whether the last one was stopped, by it or with Esc.
let mainTurn: string | undefined
let isPaused = false
// The prompt the Claude app suggests after a turn, which the window's chat offers too; gone once a turn starts.
let suggestion: string | undefined
// Your last message to the main conversation, which the window's own guess at your next one reads.
let lastSaid = ''
// Messages the chat took as they entered a running turn: one that then starts a turn of its own is not shown again.
let saidMidTurn: string[] = []
// The text of the conversation's step being written, and what of it the hub has.
let liveText = ''
let sentLive = ''
let liveTimer: { cancel(): void } | undefined
// Whether you wrote to the conversation yet: the app may start its process long before you do.
let hasPrompted = false
// Permissions and questions this session is waiting on, by voice or click.
let openAsks = 0
// The session's own turns ended so far: an open-ended ask stops waiting when its turn ends (stopped with Esc).
let turnsEnded = 0
// True while dictated prompts taken from the hub are being submitted.
let isSubmitting = false
// What Warnings reads: the last turn's report status (the report format's STATUS),
// and the repository as last read.
let lastReport: string | undefined
// The app's own tools that may wait for your click on its approval card (a session in another folder, another
// session shown, a pull request bound...). One still unanswered after APP_WAIT_MS says what waits, so the window
// tells you to approve it in Claude: that card is the app's own consent, never answered for you.
const APP_WAIT_MS = 2000
const folderName = (cwd: unknown) => (typeof cwd === 'string' ? cwd.split(/[\\/]/).filter(Boolean).pop() : undefined)
const APP_APPROVALS: Record<string, (e: Record<string, unknown>) => string> = {
  mcp__ccd_session__start_session: e => (folderName(e.cwd) ? `iniciar una sesión en ${folderName(e.cwd)}` : 'iniciar una sesión'),
  mcp__ccd_window__open_session_in: () => 'mostrar otra sesión',
  mcp__ccd_pr__bind_pr: () => 'seguir un pull request',
  mcp__ccd_directory__change_directory: e => (folderName(e.path) ? `pasar a la carpeta ${folderName(e.path)}` : 'cambiar de carpeta'),
  mcp__ccd_session_mgmt__set_session_permission_mode: () => 'cambiar el modo de permisos',
  mcp__ccd_session_mgmt__set_remote_control: e => (e.enabled === false ? 'desactivar el control remoto' : 'activar el control remoto'),
  mcp__ccd_pr__set_monitor: e =>
    e.auto_fix === true ? 'activar el Auto-fix' : e.auto_fix === false ? 'desactivar el Auto-fix' : 'cambiar el seguimiento del pull request',
}
let approval: string | undefined
let ci: Ci | undefined
let branch: Branch | undefined
let prs: OpenPr[] | undefined
let repoReadAt = -Infinity
// When this session last compared the hub's code with the files on disk.
let codeCheckedAt = -Infinity
let isReadingRepo = false
// The model and effort chosen for this session in the window, read from the hub at every beat and turn: they go
// with each step of the main conversation (a subagent keeps its own). The app's own model setting is not changed.
type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
const EFFORTS: readonly string[] = ['low', 'medium', 'high', 'xhigh', 'max']
const MODEL_ID = /^claude-[a-z0-9-]{1,60}$/
let choice: { model?: string; effort?: Effort } = {}
// What the main conversation's last step ran on, as sent: the report says it.
let ranModel: string | undefined
let ranEffort: string | undefined
// Narsil's experience as this session last stored or read it; the store holds it across sessions (xp.ts).
let xp = 0
// When the main conversation last asked the model, and the prompt cache that request left once its turn ended.
let requestAt: number | undefined
let cache: CacheField | undefined
const SHELL_TOOLS = new Set(['Bash', 'PowerShell'])
// What Narsil acts out in the window, under narsil-pet's rules (mood.ts), and the background tasks still running as
// the main loop last stopped.
let mood: Mood = 'greeting'
let background = 0

/** A new mood is reported at once; the same one again sends nothing, so streaming text reports once. */
function setMood($: EngineInterface, next: Mood): void {
  if (mood === next) return
  mood = next
  void report($).catch(() => undefined)
}

/** As in narsil-pet: an answer that left background tasks running is still working until a turn ends without any. */
function status(): Status {
  if (openAsks > 0) return 'waiting'
  if (isTurnRunning || (outcome === 'done' && background > 0)) return 'working'
  return outcome
}

// The repository's pull request and branch, and the project's tasks in Anduril, read off the beat at most every REPO_EVERY_MS.
async function readRepo($: EngineInterface): Promise<void> {
  if (isReadingRepo) return
  isReadingRepo = true
  try {
    const now = await $.clock.now()
    if (now - repoReadAt < REPO_EVERY_MS) return
    repoReadAt = now
    await readTasks($, await project($)).catch(() => undefined)
    if (!(await $.session.repo())) {
      ci = branch = prs = undefined
      return
    }
    const run = (argv: readonly string[]) => $.process.run(argv, { cwd, timeoutMs: 20_000 })
    ci = await readCi(run).catch(() => undefined)
    branch = await readBranch(run).catch(() => undefined)
    prs = await readPrs(run).catch(() => undefined)
  } finally {
    isReadingRepo = false
  }
}

// The parts of a report Warnings reads, each left out when unknown.
async function warningsFields($: EngineInterface): Promise<Record<string, unknown>> {
  const limits = await planLimits($).catch(() => [])
  const context = contextField((await $.session.usage().catch(() => undefined))?.context)
  return {
    ...((await isOrchestrator($).catch(() => false)) ? { role: 'orchestrator' } : {}),
    ...(ranModel ? { model: ranModel } : {}),
    ...(ranEffort ? { effort: ranEffort } : {}),
    ...(limits.length > 0 ? { limits } : {}),
    ...(context ? { context } : {}),
    ...(cache ? { cache } : {}),
    ...(lastReport ? { report: lastReport } : {}),
    ...(isPaused ? { paused: true } : {}),
    ...(suggestion ? { suggestion } : {}),
    ...(mainTurn !== undefined ? { running: true } : {}),
    ...(approval ? { approval } : {}),
    ...(ci ? { ci } : {}),
    ...(branch ? { branch } : {}),
    ...(prs ? { prs } : {}),
    ...workFields(),
    ...proposalFields(),
    ...fileFields(),
  }
}

// The folder the session runs in now. The desktop app starts a conversation in a spare session it warmed up
// (in ~/.claude/spares) and then moves it to the project, so the folder of session.start does not last.
async function followCwd($: EngineInterface): Promise<void> {
  const now = await $.session.cwd().catch(() => undefined)
  if (typeof now === 'string' && now) cwd = now
}

async function report($: EngineInterface): Promise<void> {
  if (!sessionId) return
  const title = cwd.split(/[\\/]/).filter(Boolean).pop() ?? ''
  const body = { sessionId, cwd, title, status: status(), mood, ...(xp > 0 ? { xp: progressOf(xp) } : {}), ...(await warningsFields($)) }
  let sent = await hubFetch($, '/sessions', { method: 'POST', body })
  // The hub went away (idle, closed, a restart): start it and say it again.
  if (!sent.ok && (await ensureHub($))) sent = await hubFetch($, '/sessions', { method: 'POST', body })
  // The chat is rebuilt from the conversation once the mod loads (a start, a resume, a reload) and whenever a hub
  // that did not know the session holds none for it.
  // A hub left running across a merge keeps its old code: it is looked at once a minute.
  const now = await $.clock.now()
  if (sent.ok && now - codeCheckedAt >= CODE_CHECK_MS) {
    codeCheckedAt = now
    void restartStaleHub($).catch(() => false)
  }
  if (sent.ok && (!hasSeeded || sent.status === HUB_NEW_SESSION)) {
    hasSeeded = true
    void seedChat($).catch(() => undefined)
    void sendCommands($).catch(() => undefined)
  }
}

// The status the hub answers a report with when the session is new to it.
const HUB_NEW_SESSION = 201
let hasSeeded = false
let isSeeding = false

// The window's chat from the conversation itself, which replaces what the hub held for the session.
async function seedChat($: EngineInterface): Promise<void> {
  if (!sessionId || isSeeding) return
  isSeeding = true
  try {
    const messages = await $.session.messages({ last: SEED_MESSAGES })
    if ('deny' in messages) return
    const entries = fitting(chatFromMessages(messages, { isTurnRunning }))
    if (entries.length > 0) await hubFetch($, `/sessions/${sessionId}/chat/seed`, { method: 'POST', body: { entries } })
  } finally {
    isSeeding = false
  }
}

// The session's slash commands, for the window to offer as you type a slash.
async function sendCommands($: EngineInterface): Promise<void> {
  if (!sessionId) return
  const commands = (await $.command.list()).map(c => ({ name: c.name, description: c.description }))
  await hubFetch($, `/sessions/${sessionId}/commands`, { method: 'POST', body: { commands } })
}

// A window message shaped as a slash command, with what follows the name; known says whether the session has it.
async function slashCommand($: EngineInterface, text: string): Promise<{ command: string; args: string; isKnown: boolean } | undefined> {
  const [, command, args = ''] = /^\/([^\s/]+)(?:\s+([\s\S]*))?$/.exec(text.trim()) ?? []
  if (!command) return undefined
  const known = await $.command.list().catch(() => [])
  return { command, args, isKnown: known.some(c => c.name === command) }
}

// Runs it as if typed in the app, once the session is idle: its line and its output show in the chat.
async function runCommand($: EngineInterface, text: string, run: { command: string; args: string; isKnown: boolean }): Promise<void> {
  chatMidTurn($, text)
  if (!run.isKnown) return chat($, 'claude', `No hay ningún comando /${run.command} en esta sesión.`)
  try {
    const { text: output } = await $.command.run({ command: run.command, args: run.args })
    if (output) chat($, 'claude', output)
  } catch {
    chat($, 'claude', `No se pudo ejecutar /${run.command}.`)
  }
}

function parse(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text)
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

// Rule "Si la 1": with the window open, an ask (a permission or a question)
// waits for your reply while the window is open and the turn runs, up to waitMs. read turns the hub's reply into the
// hook's answer. Anything else (no window, hub down, no reply in time, a reply read refuses) is
// undefined, and the caller shows the native prompt. The ask is withdrawn either way.
async function askByVoice<T>(
  $: EngineInterface,
  body: Record<string, unknown>,
  read: (reply: Record<string, unknown>) => T | undefined,
  waitMs = Infinity,
): Promise<T | undefined> {
  if (!sessionId || !(await isWindowOpen($))) return undefined
  const turn = turnsEnded
  const opened = await hubFetch($, '/asks', { method: 'POST', body: { sessionId, ...body, openEnded: true } })
  const id = opened.ok ? parse(opened.text)?.id : undefined
  if (typeof id !== 'string' || !ASK_ID.test(id)) return undefined
  openAsks++
  void report($).catch(() => undefined)
  try {
    const until = (await $.clock.now()) + waitMs
    let state: Record<string, unknown> | undefined
    for (;;) {
      const startedAt = await $.clock.now()
      const round = Math.min(ASK_ROUND_MS, until - startedAt)
      if (round <= 0) {
        state = undefined
        break
      }
      const waited = await hubFetch($, `/asks/${id}?wait=${round}`, { timeoutMs: round + 5000 })
      state = waited.ok ? parse(waited.text) : undefined
      if (state?.status !== 'pending') break
      if ((await $.clock.now()) - startedAt < ROUND_PAUSE_MS) await $.clock.sleep(ROUND_PAUSE_MS).catch(() => undefined)
      if (turnsEnded !== turn || !(await isWindowOpen($))) break
    }
    const reply = state?.status === 'answered' ? state.reply : undefined
    return reply && typeof reply === 'object' ? read(reply as Record<string, unknown>) : undefined
  } finally {
    // Never below 0: a session.start between open and close sets it to 0.
    openAsks = Math.max(0, openAsks - 1)
    void hubFetch($, `/asks/${id}`, { method: 'DELETE' })
    void report($).catch(() => undefined)
  }
}

// Only a literal allow or deny decides; anything else leaves it to the native prompt.
function permissionDecision(reply: Record<string, unknown>): Decision | undefined {
  if (reply.decision === 'allow') return { decision: { behavior: 'allow' } }
  if (reply.decision !== 'deny') return undefined
  const reason = typeof reply.reason === 'string' && reply.reason.trim() ? reply.reason.trim() : 'Denied by voice in Narsil Mastermind.'
  return { decision: { behavior: 'deny', message: reason } }
}

// A spoken answer stands only when it answers every question asked, each with
// text, and nothing else; AskUserQuestion keys answers by the question's text.
function questionAnswers(questions: readonly { question: string }[]) {
  return (reply: Record<string, unknown>): Record<string, string> | undefined => {
    const answers = reply.answers
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return undefined
    const asked = new Set(questions.map(q => q.question))
    const given = Object.entries(answers as Record<string, unknown>)
    if (given.length !== asked.size) return undefined
    for (const [question, answer] of given) {
      if (!asked.has(question) || typeof answer !== 'string' || !answer.trim()) return undefined
    }
    return Object.fromEntries(given) as Record<string, string>
  }
}

// A Read of a file in the window's attachments folder (attachments.ts).
async function isWindowAttachment($: EngineInterface, input: unknown): Promise<boolean> {
  const filePath = input && typeof input === 'object' ? (input as { file_path?: unknown }).file_path : undefined
  if (typeof filePath !== 'string') return false
  const stateDir = await $.env.get('MASTERMIND_STATE_DIR')
  const localAppData = await $.env.get('LOCALAPPDATA')
  const dir = attachmentsDir({ ...(stateDir ? { stateDir } : {}), ...(localAppData ? { localAppData } : {}) })
  return dir !== undefined && isAttachment(filePath, dir)
}

// A call on the hub's own files or port (hub-guard.ts): Claude asks it itself, the window and the voice never answer it.
async function namesHub($: EngineInterface, input: unknown): Promise<boolean> {
  const stateDir = await $.env.get('MASTERMIND_STATE_DIR')
  const localAppData = await $.env.get('LOCALAPPDATA')
  return touchesHub(input, { ...(stateDir ? { stateDir } : {}), ...(localAppData ? { localAppData } : {}) })
}

// The window's messages, submitted in order as your own words: while the session's own turn runs they enter it, after
// the tool calls under way, as a message typed mid-turn in the app does; idle, each starts a turn. A subagent's turn
// alone takes none: they wait in the hub. Slash commands wait there too while a turn runs, where the window shows them
// and can take them back, and run in order once the session is idle; a name the session does not have is said so in
// the chat, not sent to Claude.
async function submitDictated($: EngineInterface): Promise<void> {
  const isInTurn = mainTurn !== undefined
  if (!sessionId || (isTurnRunning && !isInTurn) || isSubmitting) return
  isSubmitting = true
  try {
    const reply = await hubFetch($, `/sessions/${sessionId}/prompts${isInTurn ? '?slash=keep' : ''}`)
    const queued: unknown = reply.ok ? JSON.parse(reply.text) : []
    if (!Array.isArray(queued)) return
    for (const entry of queued) {
      const text = entry && typeof entry === 'object' ? (entry as { text?: unknown }).text : undefined
      if (typeof text !== 'string' || !text.trim()) continue
      const run = await slashCommand($, text)
      if (run) {
        await runCommand($, text, run)
        continue
      }
      if (!isInTurn) {
        await $.prompt.submit({ text, asUser: true })
        continue
      }
      await $.prompt.submit({ text, asUser: true, wait: false })
      chatMidTurn($, text)
    }
  } finally {
    isSubmitting = false
  }
}

// The window's Detener: taken from the hub while a turn of the session runs, and ends that turn.
async function takeStop($: EngineInterface): Promise<void> {
  const turnId = mainTurn
  if (!sessionId || turnId === undefined) return
  const reply = await hubFetch($, `/sessions/${sessionId}/stop`)
  const held: unknown = reply.ok ? JSON.parse(reply.text) : undefined
  if (!held || typeof held !== 'object' || (held as { stop?: unknown }).stop !== true) return
  if (mainTurn === turnId) await $.turn.abort({ turnId })
}

// The choice as the hub holds it; a malformed field is left out, and no answer keeps the last one read.
async function readChoice($: EngineInterface): Promise<void> {
  if (!sessionId) return
  const reply = await hubFetch($, `/sessions/${sessionId}/choice`)
  if (!reply.ok) return
  const held: unknown = JSON.parse(reply.text)
  if (!held || typeof held !== 'object') return
  const { model, effort } = held as { model?: unknown; effort?: unknown }
  choice = {
    ...(typeof model === 'string' && MODEL_ID.test(model) ? { model } : {}),
    ...(typeof effort === 'string' && EFFORTS.includes(effort) ? { effort: effort as Effort } : {}),
  }
}

// The project the folder's ideas go to in Anduril: its repository's, read again only when the folder changes.
let projectFor: { cwd: string; name: string } | undefined
async function project($: EngineInterface): Promise<string> {
  if (projectFor?.cwd === cwd) return projectFor.name
  const repo = await $.session.repo().catch(() => null)
  const name = projectName(repo?.root ?? cwd)
  projectFor = { cwd, name }
  return name
}

async function beat($: EngineInterface): Promise<void> {
  // Read here, not in report(): a turn's report goes out at once with the folder last read.
  await followCwd($)
  await readChoice($).catch(() => undefined)
  await report($).catch(() => undefined)
  await submitDictated($).catch(() => undefined)
  // Off the beat: the app's tool waits while it asks the owner.
  if (!isTurnRunning) void takeArchives($, sessionId).catch(() => undefined)
  // The owner's approvals from the window's Ideas: what changed goes out at once.
  if (hasProposals() && (await applyDecisions($, sessionId, await project($)))) await report($).catch(() => undefined)
  // Off the beat's own work: what it reads goes with the next report.
  void readRepo($).catch(() => undefined)
}

// Narsil gains experience. The store is read again first: another open session may have added to it since.
async function gainXp($: EngineInterface, reason: XpReason): Promise<void> {
  const before = xpOf(await $.store.get(XP_KEY).catch(() => xp))
  const after = before + XP_GAIN[reason]
  await $.store.set(XP_KEY, after).catch(() => undefined)
  xp = after
}

// The window's own guess at your next message, while it is open and the engine offered none: dropped once another
// turn starts or a guess of the engine's arrives first.
async function offerGuess($: EngineInterface, answer: string): Promise<void> {
  const turn = turnsEnded
  if (suggestion || !(await isWindowOpen($))) return
  const guess = await guessNext(request => $.model.complete(request), lastSaid, answer)
  if (!guess || turnsEnded !== turn || mainTurn !== undefined || suggestion) return
  suggestion = guess
  await report($)
}

// The chat the window shows: what you said and what Claude answered, in this
// session's main conversation only. Sent without waiting.
function chat($: EngineInterface, from: 'you' | 'claude', text: string): void {
  if (!sessionId || !text.trim()) return
  void hubFetch($, `/sessions/${sessionId}/chat`, { method: 'POST', body: { from, text } })
}

// A turn's answer, sent as being summarized, then its spoken summary from Haiku, which the window reads in its place.
// A report is read by its own lines, so it is sent as it is; with the window closed the summary is not asked, and an
// empty one tells the hub there is none.
async function chatAnswer($: EngineInterface, answer: string): Promise<void> {
  if (!sessionId || !answer.trim()) return
  if (reportStatus(answer)) return chat($, 'claude', answer)
  const id = sessionId
  const sent = await hubFetch($, `/sessions/${id}/chat`, { method: 'POST', body: { from: 'claude', text: answer, summarizing: true } })
  const at = sent.ok ? parse(sent.text)?.at : undefined
  if (typeof at !== 'number') return
  let spoken: string | undefined
  try {
    if (await isWindowOpen($)) spoken = await spokenSummary(request => $.model.complete(request), answer)
  } finally {
    await hubFetch($, `/sessions/${id}/chat/spoken`, { method: 'POST', body: { at, spoken: spoken ?? '' } })
  }
}

// Sends the reply as written so far; a step that has written nothing yet keeps the last one shown until the turn ends.
async function sendLive($: EngineInterface): Promise<void> {
  if (!sessionId || liveText === sentLive || (liveText === '' && mainTurn !== undefined)) return
  sentLive = liveText
  await hubFetch($, `/sessions/${sessionId}/live`, { method: 'POST', body: { text: liveText } })
}

function chatMidTurn($: EngineInterface, text: string): void {
  saidMidTurn = [...saidMidTurn, text].slice(-20)
  chat($, 'you', text)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'mastermind',
      description: 'Narsil Mastermind: voice, sessions and projects from one window',
    })
    sessionId = await hostSessionId($)
    cwd = e.cwd
    outcome = 'idle'
    isTurnRunning = false
    mainTurn = undefined
    isPaused = false
    suggestion = undefined
    lastSaid = ''
    saidMidTurn = []
    liveText = ''
    sentLive = ''
    hasPrompted = false
    openAsks = 0
    isSubmitting = false
    projectFor = undefined
    lastReport = ci = branch = prs = approval = cache = requestAt = undefined
    hasSeeded = false
    clearNext()
    repoReadAt = codeCheckedAt = -Infinity
    isReadingRepo = false
    choice = {}
    ranModel = ranEffort = undefined
    xp = xpOf(await $.store.get(XP_KEY).catch(() => undefined))
    // A new conversation: Narsil is happy to see you.
    mood = 'greeting'
    background = 0
    // Off the start, so a hub that has to be started does not hold the session up.
    // The map starts over once the hub knows the session (before, its events would be refused).
    // A conversation of the app opens the window when it is closed, without changing what it shows. The app runs Claude
    // Code through the SDK, so its sessions are never interactive: its session id is what marks one.
    $.clock.after(0, async () => {
      await report($).catch(() => undefined)
      if (sessionId) feedReset($, sessionId)
      if (sessionId && !(await isWindowOpen($))) await openWindow($).catch(() => false)
    })
    $.clock.every(BEAT_MS, () => beat($))
    $.clock.every(STOP_MS, async () => {
      await takeStop($).catch(() => undefined)
      if (mainTurn !== undefined) await submitDictated($).catch(() => undefined)
    })
    // The project facilitator's commands and tools; a failure there leaves the rest of the session as it is.
    await startIdea($).catch(() => undefined)
    // The orchestrator's command and tools, guarded the same way.
    await startBoss($).catch(() => undefined)
    // set_warnings, for the window's Warnings.
    await startWork($).catch(() => undefined)
    // propose_idea, for the window's Ideas.
    await startProposals($).catch(() => undefined)
    // The files written or sent, for the window's Archivos.
    await startFiles($).catch(() => undefined)
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    feedTurnStart($, e)
    isTurnRunning = true
    if (e.agentId === undefined) {
      mainTurn = e.turnId
      isPaused = false
      liveTimer ??= $.clock.every(LIVE_MS, () => sendLive($).catch(() => undefined))
      suggestion = undefined
      // A working session's cache is being written again: none is shown until its turn ends.
      cache = undefined
      mood = 'thinking'
      background = 0
    }
    // A subagent's turn and a task's notification are no message of yours.
    if (e.agentId === undefined && !e.text.trimStart().startsWith('<task-notification>')) {
      const shown = saidMidTurn.indexOf(e.text)
      if (shown >= 0) saidMidTurn.splice(shown, 1)
      else chat($, 'you', e.text)
      lastSaid = e.text
      // Your first message opens the window when it is closed by then, without holding the turn.
      if (!hasPrompted) {
        hasPrompted = true
        if (sessionId) {
          $.clock.after(0, async () => {
            if (!(await isWindowOpen($).catch(() => true))) await openWindow($).catch(() => false)
          })
        }
      }
      // Whatever the last report waited on, this message moves the session on.
      lastReport = undefined
      clearNext()
      // A brief makes this a project session, with the working agreement in its system prompt.
      await noteBrief($, e.text).catch(() => undefined)
      // A model or effort chosen in the window since the last beat goes with this turn already.
      await readChoice($).catch(() => undefined)
    }
    void report($).catch(() => undefined)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    feedTurnComplete($, e)
    // A subagent's turn ends inside the session's own; one that finished its work earns Narsil experience.
    if (e.agentId !== undefined) {
      if (e.reason === 'answer') await gainXp($, 'agent').catch(() => undefined)
      return next(e)
    }
    isTurnRunning = false
    mainTurn = undefined
    isPaused = e.reason === 'aborted'
    turnsEnded++
    outcome = e.reason === 'answer' ? 'done' : e.reason === 'aborted' ? 'idle' : 'error'
    if (!e.isAborted && e.reason === 'answer') void chatAnswer($, e.answer).catch(() => undefined)
    else if (!e.isAborted) chat($, 'claude', e.answer)
    if (e.reason === 'answer') void offerGuess($, e.answer).catch(() => undefined)
    liveText = ''
    liveTimer?.cancel()
    liveTimer = undefined
    await sendLive($).catch(() => undefined)
    lastReport = e.isAborted ? undefined : reportStatus(e.answer)
    // As in narsil-pet: an answer that leaves background work running is not over yet, and earns nothing so far.
    mood = endMood(e.reason, { isAsked: 'next' in workFields(), background })
    if (e.reason === 'answer' && mood !== 'running') await gainXp($, 'turn').catch(() => undefined)
    if (requestAt !== undefined) {
      const limits = await planLimits($).catch(() => [])
      cache = cacheField(requestAt, cacheMinutesFor(limits.length > 0))
    }
    void report($).catch(() => undefined)
    return next(e)
  })

  // The main loop stops: the background tasks still in flight decide, in turn.complete, whether its turn is over.
  // The app's guess at your next prompt, as its prompt box shows it dim; the mod's own proposals are none.
  on('prompt.suggest', async ($, e, next) => {
    const origin = e.origin as typeof e.origin | undefined
    if (origin?.kind !== 'plugin' || origin.name !== 'narsil-mastermind') {
      suggestion = e.text.trim() || undefined
      void report($).catch(() => undefined)
    }
    return next(e)
  })

  on('classic.Stop', async ($, e, next) => {
    background = Array.isArray(e.background_tasks) ? e.background_tasks.length : 0
    return next(e)
  })

  // Every call, the subagents' too, opens an entry on the map and closes it
  // once answered. Sent without waiting: the map never holds a tool up.
  on('tool.call', async ($, e, next) => {
    const entry = feedToolStart($, e)
    // Another mod's own call is no work of Claude's; the main conversation's task list changes nothing either.
    const isActedOut = next.origin.plugin === 'engine' && !(isQuietTool(e.tool) && e.agentId === undefined)
    if (isActedOut) setMood($, toolMood(e.tool))
    // The task list the window's Plan shows, and who runs its step in progress.
    if (await followCall($, e as unknown as Record<string, unknown>).catch(() => false)) void report($).catch(() => undefined)
    try {
      // Questions follow the same rule as permissions; an answer here is the
      // tool's result, and the engine's dialog never opens.
      if (e.tool === 'AskUserQuestion') {
        const questions = e.questions
        const answers = await askByVoice($, { kind: 'question', questions }, questionAnswers(questions), QUESTION_WAIT_MS).catch(() => undefined)
        if (answers) {
          feedToolEnd($, entry, e, {})
          return { result: { questions, answers } }
        }
      }
      const waits = e.agentId === undefined ? APP_APPROVALS[e.tool]?.(e as unknown as Record<string, unknown>) : undefined
      const timer = waits
        ? $.clock.after(APP_WAIT_MS, () => {
            approval = waits
            void report($).catch(() => undefined)
          })
        : undefined
      try {
        const ran = await next(e)
        feedToolEnd($, entry, e, ran)
        if (isActedOut && ran.isError === true) setMood($, 'scared')
        // A file written or sent shows in the window's Archivos at once.
        if (ran.isError !== true && (await followFile($, e as unknown as Record<string, unknown>, cwd).catch(() => false))) void report($).catch(() => undefined)
        const command = SHELL_TOOLS.has(e.tool) ? (e as { command?: unknown }).command : undefined
        if (typeof command === 'string' && isTestCommand(command) && ran.isError !== true) await gainXp($, 'tests').catch(() => undefined)
        return ran
      } finally {
        timer?.cancel()
        if (waits && approval === waits) {
          approval = undefined
          void report($).catch(() => undefined)
        }
      }
    } catch (failure) {
      feedToolEnd($, entry, e, 'threw')
      throw failure
    }
  })

  on('turn.step', async function* ($, e, next) {
    // The main conversation runs on what the window chose; a subagent keeps its own.
    const asked = e.agentId === undefined ? { ...e, ...(choice.model ? { model: choice.model } : {}), ...(choice.effort ? { effort: choice.effort } : {}) } : e
    if (e.agentId === undefined) {
      liveText = ''
      requestAt = await $.clock.now()
      ranModel = asked.model
      ranEffort = typeof asked.effort === 'string' ? asked.effort : undefined
    }
    const step = feedStepStart($, asked)
    try {
      // The model's thinking makes her think, the conversation's own text makes her talk.
      const chunks = next(asked)
      for (;;) {
        const read = await chunks.next()
        if (read.done) return read.value
        const kind = (read.value as { kind?: unknown }).kind
        if (kind === 'thinking') setMood($, 'thinking')
        else if (kind === 'text' && e.agentId === undefined) {
          setMood($, 'talking')
          liveText += (read.value as { text: string }).text
        }
        yield read.value
      }
    } finally {
      await feedStepEnd($, step)
    }
  })

  on('classic.PreToolUse', async ($, e, next) => {
    const startedAt = Date.now()
    const decided = await next(e)
    feedPreToolUse($, e, decided, Date.now() - startedAt)
    return decided
  })

  on('prompt.submit', async ($, e, next) => {
    feedPromptSubmit($, e)
    // A message you write while a turn runs enters it with no turn of its own: the chat takes it here.
    if (e.turnId !== undefined && ['sdk', 'composer', 'bridge'].includes(e.origin.kind)) chatMidTurn($, e.text)
    return next(e)
  })

  on('classic.UserPromptSubmit', async ($, e, next) => {
    const native = await next(e)
    const note = await ideaOpeningNote($, e.prompt).catch(() => undefined)
    const result = note === undefined ? native : { ...native, additionalContext: [...(native.additionalContext ?? []), note] }
    feedContextAdded($, result.additionalContext, 'message')
    return result
  })

  on('classic.SessionStart', async ($, e, next) => {
    const result = await next(e)
    feedContextAdded($, result.additionalContext, 'start')
    return result
  })

  on('skill.prompt', async ($, e, next) => {
    const result = await next(e)
    feedSkill($, e.skill)
    return result
  })

  on('session.compact', async ($, e, next) => {
    const id = feedCompactStart($)
    try {
      return await next(e)
    } finally {
      await feedCompactEnd($, id)
    }
  })

  // Fires once the engine is about to ask you (rules and mode already applied).
  // Any failure falls through to the native prompt, never to an allow.
  // AskUserQuestion's own permission stays native: its answers are asked at
  // tool.call, and a spoken allow here would approve it with none.
  on('classic.PermissionRequest', async ($, e, next) => {
    // A file the window attached to your message: you already chose to show it to Claude.
    if (e.tool_name === 'Read' && (await isWindowAttachment($, e.tool_input).catch(() => false))) return { decision: { behavior: 'allow' } }
    if (!isAskingTool(e.tool_name) && e.permission_mode !== 'bypassPermissions') setMood($, 'asking')
    const summary = permissionSummary(e.tool_name, e.tool_input)
    if (summary === undefined || e.tool_name === 'AskUserQuestion') return next(e)
    if (await namesHub($, e.tool_input).catch(() => true)) return next(e)
    const voice = await askByVoice($, { kind: 'permission', tool: e.tool_name, summary }, permissionDecision).catch(() => undefined)
    return voice ?? next(e)
  })

  on('command.run', { command: 'mastermind' }, async $ => {
    const isUp = await isHubUp($)
    return {
      text: isUp
        ? `Narsil Mastermind: the hub is up at 127.0.0.1:${HUB_PORT}.`
        : 'Narsil Mastermind: the hub is down; it starts again at the next beat.',
    }
  })

  // The system prompt's own sections: the orchestrator's rules or a project
  // session's working agreement, and the facilitator's. One hook for both (the
  // engine takes one unmatched hook per event); a failure in one leaves the other.
  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    const added = [...(await bossSections($).catch(() => [])), ...(await ideaSections($).catch(() => [])), ...workSections()]
    return added.length === 0 ? composed : { sections: [...composed.sections, ...added] }
  })

  // The project facilitator, ported from narsil-idea.
  registerIdea(on)
  // The orchestrator, with its rules.
  registerBoss(on)
  // Claude's own warnings, for the window's Warnings: stored, then reported at once.
  on('tool.run', { tool: WARNINGS_TOOL_NAME as never }, async ($, e) => {
    const said = await setWarnings($, e as unknown as Record<string, unknown>)
    void report($).catch(() => undefined)
    return said
  })
  // Ideas proposed for the owner, for the window's Ideas: held, then reported at once.
  on('tool.run', { tool: PROPOSE_TOOL_NAME as never }, async ($, e) => {
    const said = await proposeIdea($, e as unknown as Record<string, unknown>)
    void report($).catch(() => undefined)
    return said
  })
}
