import { expect } from 'claude-code/testing'
import { test } from './test-kit'

import { chatFromMessages, fitting } from './chat'

const you = (text: string, extra: Record<string, unknown> = {}) => ({ role: 'user' as const, text, toolUses: [], ...extra })
const claude = (text: string) => ({ role: 'assistant' as const, text, toolUses: [] })

test("the chat is each of your messages and the turn's last answer, as the window shows it", () => {
  const messages = [
    you('Fix the login'),
    claude('Looking at the code.'),
    you('', { toolResults: [{ tool_use_id: 't', text: 'ok', isError: false }] }),
    claude(''),
    claude('Fixed: the token expired.'),
    you('Thanks\n<system-reminder>Background note.</system-reminder>'),
    claude('You are welcome.'),
  ]
  expect(chatFromMessages(messages)).toEqual([
    { from: 'you', text: 'Fix the login' },
    { from: 'claude', text: 'Fixed: the token expired.' },
    { from: 'you', text: 'Thanks' },
    { from: 'claude', text: 'You are welcome.' },
  ])
})

test('a task notification, a summary of an earlier conversation and a command line are no message of yours', () => {
  const messages = [
    you('<task-notification>done</task-notification>'),
    claude('The task finished.'),
    you('This session is being continued from a previous conversation that ran out of context. Summary...'),
    you('<command-name>/idea</command-name>'),
    you('<system-reminder>Only this.</system-reminder>'),
    you('Go on'),
    claude('On it.'),
  ]
  expect(chatFromMessages(messages)).toEqual([
    { from: 'claude', text: 'The task finished.' },
    { from: 'you', text: 'Go on' },
    { from: 'claude', text: 'On it.' },
  ])
})

test("an answer stays when a task's notification starts another turn, whose answer follows", () => {
  expect(chatFromMessages([you('Run it'), claude('Started.'), you('<task-notification>x</task-notification>'), claude('It passed.')])).toEqual([
    { from: 'you', text: 'Run it' },
    { from: 'claude', text: 'Started.' },
    { from: 'claude', text: 'It passed.' },
  ])
})

test('a turn still running has no answer yet, and the newest 200 are kept', () => {
  expect(chatFromMessages([you('Start'), claude('Reading.')], { isTurnRunning: true })).toEqual([{ from: 'you', text: 'Start' }])
  expect(chatFromMessages([you('Start'), claude('Done.')])).toEqual([
    { from: 'you', text: 'Start' },
    { from: 'claude', text: 'Done.' },
  ])
  const many = Array.from({ length: 105 }, (_, i) => [you(`q${i}`), claude(`a${i}`)]).flat()
  const chat = chatFromMessages(many)
  expect(chat.length).toBe(200)
  expect(chat[0]).toEqual({ from: 'you', text: 'q5' })
  expect(chat.at(-1)).toEqual({ from: 'claude', text: 'a104' })
})

test('a seed too large for the hub drops its oldest entries until it fits', () => {
  const entries = [
    { from: 'you' as const, text: 'a'.repeat(50) },
    { from: 'claude' as const, text: 'b'.repeat(50) },
    { from: 'you' as const, text: 'c' },
  ]
  expect(fitting(entries, 1000)).toEqual(entries)
  expect(fitting(entries, 110).map(entry => entry.text)).toEqual(['b'.repeat(50), 'c'])
  expect(fitting(entries, 10)).toEqual([])
})
