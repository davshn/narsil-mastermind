// The page's choices that need no DOM: which session it follows and how it names one.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { RESUME_TEXT, chatChanged, commandMatches, isComposing, liveText, nextShown, pauseAction, scrollsToEnd, sendsOnEnter, sessionDoing, sessionName, suggestionFor, takesSuggestion } from '../renderer/view.js'

const s = (sessionId, status, extra = {}) => ({ sessionId, status, cwd: '', title: '', at: 0, ...extra })

test('the window opens on the session that needs you most, and stays on it as the order changes', () => {
  // The hub already sorts them: error, waiting, working, done, idle, then the latest.
  const first = nextShown({ sessions: [s('w', 'waiting'), s('r', 'working'), s('i', 'idle')], now: 0 })
  assert.equal(first.shown.sessionId, 'w')
  assert.equal(first.chosen, 'w')
  const later = nextShown({ sessions: [s('r', 'waiting'), s('i', 'working'), s('w', 'idle')], chosen: first.chosen, now: 1 })
  assert.equal(later.shown.sessionId, 'w')
  assert.equal(nextShown({ sessions: [], now: 0 }).shown, undefined)
})

test('a session picked stays shown; one that is gone gives way to the first, which then stays', () => {
  const list = [s('w', 'waiting'), s('r', 'working'), s('i', 'idle')]
  assert.equal(nextShown({ sessions: list, chosen: 'i', now: 0 }).shown.sessionId, 'i')
  const gone = nextShown({ sessions: list, chosen: 'gone', now: 0 })
  assert.equal(gone.shown.sessionId, 'w')
  assert.equal(gone.chosen, 'w')
})

test('a session asked for (idea, orchestrator) is shown once the hub knows it, waited for 30 s at most', () => {
  const list = [s('w', 'waiting'), s('r', 'working')]
  const awaited = { sessionId: 'new', until: 30_000 }
  const waiting = nextShown({ sessions: list, chosen: 'r', awaited, now: 1_000 })
  assert.equal(waiting.shown.sessionId, 'r')
  assert.deepEqual(waiting.awaited, awaited)
  const known = nextShown({ sessions: [...list, s('new', 'idle')], chosen: 'r', awaited, now: 2_000 })
  assert.equal(known.shown.sessionId, 'new')
  assert.equal(known.chosen, 'new')
  assert.equal(known.awaited, undefined)
  const late = nextShown({ sessions: list, chosen: 'r', awaited, now: 31_000 })
  assert.equal(late.shown.sessionId, 'r')
  assert.equal(late.awaited, undefined)
  // Already known: shown at once.
  assert.equal(nextShown({ sessions: list, chosen: 'w', awaited: { sessionId: 'r', until: 30_000 }, now: 0 }).shown.sessionId, 'r')
})

test('while you write or dictate, the session shown changes by itself for nothing: an ask waits and a gone one leaves none', () => {
  const list = [s('w', 'waiting'), s('r', 'working')]
  const awaited = { sessionId: 'w', until: 30_000 }
  // An ask for a known session waits, even past its 30 s, and is shown once you stop.
  const held = nextShown({ sessions: list, chosen: 'r', awaited, now: 40_000, isHeld: true })
  assert.equal(held.shown.sessionId, 'r')
  assert.equal(held.chosen, 'r')
  assert.deepEqual(held.awaited, awaited)
  assert.equal(nextShown({ sessions: list, chosen: 'r', awaited: held.awaited, now: 1_000 }).shown.sessionId, 'w')
  // The session you were writing to is gone: none is shown, so the message goes nowhere else.
  const gone = nextShown({ sessions: list, chosen: 'gone', now: 0, isHeld: true })
  assert.equal(gone.shown, undefined)
  assert.equal(gone.chosen, 'gone')
  // None chosen yet: the first is shown as ever.
  assert.equal(nextShown({ sessions: list, now: 0, isHeld: true }).shown.sessionId, 'w')
})

test('you are writing or dictating while the box has text or a dictation opens, listens or finishes', () => {
  assert.equal(isComposing({ dictation: 'idle', draft: '' }), false)
  assert.equal(isComposing({ dictation: 'idle', draft: '  \n' }), false)
  assert.equal(isComposing({ dictation: 'idle', draft: 'hola' }), true)
  for (const dictation of ['connecting', 'listening', 'finishing']) assert.equal(isComposing({ dictation, draft: '' }), true, dictation)
  assert.equal(isComposing({}), false)
})

test('a session is named by its title, else its folder, with what it is doing', () => {
  const said = session => `${sessionName(session)} · ${sessionDoing(session)}`
  assert.equal(said(s('abc', 'waiting', { title: 'Paso 4', cwd: 'E:\\Proyectos\\x' })), 'Paso 4 · te espera')
  assert.equal(said(s('abc', 'working', { cwd: 'E:\\Proyectos\\narsil-mastermind\\' })), 'narsil-mastermind · trabajando')
  assert.equal(said(s('0123456789', 'idle')), '01234567 · en reposo')
  assert.equal(said(s('abc', 'error', { cwd: '/home/me/app' })), 'app · con error')
  assert.equal(said(s('abc', 'done', { cwd: '/home/me/app' })), 'app · terminó')
  assert.equal(said(s('abc', 'idle', { cwd: '/home/me/app', paused: true })), 'app · detenida')
})

test("the chat offers the session's suggested prompt, until a message goes to it with that suggestion still up", () => {
  const session = s('a', 'done', { suggestion: 'corre las pruebas' })
  assert.equal(suggestionFor(session, new Map()), 'corre las pruebas')
  assert.equal(suggestionFor(session, new Map([['a', 'corre las pruebas']])), undefined)
  assert.equal(suggestionFor({ ...session, suggestion: 'abre el PR' }, new Map([['a', 'corre las pruebas']])), 'abre el PR')
  assert.equal(suggestionFor(s('a', 'done'), new Map()), undefined)
  assert.equal(suggestionFor(undefined, new Map()), undefined)
})

test("the reply being written shows while the session's turn runs, and not once it ends or with nothing written", () => {
  const running = { sessionId: 'local_a1', status: 'working', running: true }
  assert.equal(liveText(running, { text: 'Hola' }), 'Hola')
  assert.equal(liveText(running, { text: '  ' }), undefined)
  assert.equal(liveText(running, null), undefined)
  assert.equal(liveText({ ...running, running: undefined, status: 'done' }, { text: 'Hola' }), undefined)
  assert.equal(liveText(undefined, { text: 'Hola' }), undefined)
})

test('a slash at the start of the box lists the commands that begin with what follows it, then those that hold it, up to eight', () => {
  const commands = ['compact', 'clear', 'config', 'review', 'security-review', 'cost'].map(name => ({ name, description: name }))
  assert.deepEqual(commandMatches(commands, '/c').map(c => c.name), ['compact', 'clear', 'config', 'cost', 'security-review'])
  assert.deepEqual(commandMatches(commands, '/REV').map(c => c.name), ['review', 'security-review'])
  assert.deepEqual(commandMatches(commands, '/').length, 6)
  assert.deepEqual(commandMatches(commands, '/compact now'), [])
  assert.deepEqual(commandMatches(commands, 'compact'), [])
  assert.deepEqual(commandMatches(commands, '/zzz'), [])
  const many = Array.from({ length: 12 }, (_, i) => ({ name: `c${i}`, description: '' }))
  assert.equal(commandMatches(many, '/c').length, 8)
})

test('Enter sends the message; Shift+Enter breaks the line, and a key mid-composition sends nothing', () => {
  assert.equal(sendsOnEnter({ key: 'Enter' }), true)
  assert.equal(sendsOnEnter({ key: 'Enter', shiftKey: true }), false)
  assert.equal(sendsOnEnter({ key: 'Enter', isComposing: true }), false)
  assert.equal(sendsOnEnter({ key: 'a' }), false)
})

test('the right arrow or Tab takes the suggestion into an empty box, and nothing else does', () => {
  const at = (key, value = '', extra = {}) => takesSuggestion({ key, value, suggestion: 'corre las pruebas', ...extra })
  assert.equal(at('ArrowRight'), true)
  assert.equal(at('Tab'), true)
  assert.equal(at('ArrowRight', 'hola'), false)
  assert.equal(at('Enter'), false)
  assert.equal(at('ArrowRight', '', { suggestion: undefined }), false)
  assert.equal(at('Tab', '', { shiftKey: true }), false)
  assert.equal(at('ArrowRight', '', { isComposing: true }), false)
})

test('a session at work can be stopped, one stopped can be resumed, and the rest offer neither', () => {
  assert.equal(pauseAction(s('a', 'working', { running: true })), 'stop')
  assert.equal(pauseAction(s('a', 'waiting', { running: true })), 'stop')
  assert.equal(pauseAction(s('a', 'working')), undefined)
  assert.equal(pauseAction(s('a', 'idle', { paused: true })), 'resume')
  for (const session of [s('a', 'idle'), s('a', 'done'), s('a', 'error'), undefined]) assert.equal(pauseAction(session), undefined)
  assert.equal(RESUME_TEXT, 'Continúa donde lo dejaste.')
})

test('a session in a worktree is named by its repository, not by the worktree folder', () => {
  const app = s('a', 'working', { cwd: 'E:\\Proyectos\\narsil-mastermind\\.claude\\worktrees\\mystifying-carson-ec6c9d', title: 'mystifying-carson-ec6c9d' })
  const sibling = s('b', 'idle', { cwd: 'E:/Proyectos/narsil-mastermind-worktrees/voice-attachments', title: 'voice-attachments' })
  assert.equal(sessionName(app), 'narsil-mastermind')
  assert.equal(sessionName(sibling), 'narsil-mastermind')
  assert.equal(sessionName(s('c', 'idle', { cwd: 'E:/Proyectos/anduril-bot', title: 'anduril-bot' })), 'anduril-bot')
  assert.equal(sessionName(s('d', 'idle', { cwd: 'E:/Proyectos/-worktrees', title: '-worktrees' })), '-worktrees')
})

test('sessions of one repository are told apart by their worktree; one alone keeps the bare name', () => {
  const main = s('m', 'idle', { cwd: 'E:\\Proyectos\\narsil-mastermind', title: 'narsil-mastermind' })
  const app = s('a', 'working', { cwd: 'E:\\Proyectos\\narsil-mastermind\\.claude\\worktrees\\mystifying-carson-ec6c9d', title: 'mystifying-carson-ec6c9d' })
  const sibling = s('b', 'idle', { cwd: 'E:/Proyectos/narsil-mastermind-worktrees/voice-attachments', title: 'voice-attachments' })
  const other = s('o', 'idle', { cwd: 'E:/Proyectos/anduril-bot', title: 'anduril-bot' })
  const all = [main, app, sibling, other]
  assert.equal(sessionName(main, all), 'narsil-mastermind')
  assert.equal(sessionName(app, all), 'narsil-mastermind · mystifying-carson-ec6c9d')
  assert.equal(sessionName(sibling, all), 'narsil-mastermind · voice-attachments')
  assert.equal(sessionName(other, all), 'anduril-bot')
  assert.equal(sessionName(app, [app, other]), 'narsil-mastermind')
})

test('the chat redraws only when its entries change', () => {
  const a = [{ from: 'you', text: 'hola', at: 1 }]
  assert.equal(chatChanged(a, [{ from: 'you', text: 'hola', at: 1 }]), false)
  assert.equal(chatChanged(a, [...a, { from: 'claude', text: 'hola', at: 2 }]), true)
  assert.equal(chatChanged([], []), false)
  assert.equal(chatChanged(a, [{ from: 'you', text: 'hola', at: 5 }]), true)
})

test('a chat goes to its end when another conversation is shown, wherever the last one was left', () => {
  assert.equal(scrollsToEnd({ drawn: 'a', shown: 'b', below: 900 }), true)
  assert.equal(scrollsToEnd({ drawn: undefined, shown: 'a', below: 900 }), true)
})

test('within one conversation the chat follows its end only when it was there already', () => {
  assert.equal(scrollsToEnd({ drawn: 'a', shown: 'a', below: 10 }), true)
  assert.equal(scrollsToEnd({ drawn: 'a', shown: 'a', below: 900 }), false)
})
