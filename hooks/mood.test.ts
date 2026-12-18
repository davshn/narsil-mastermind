import { expect } from 'claude-code/testing'
import { test } from './test-kit'

import { endMood, isQuietTool, toolMood } from './mood'

// Narsil's moods, ported from narsil-pet: what Claude does sets what she acts out.

test('each tool has its mood; one with none of its own is running, and a question or a plan is asking', () => {
  const tools = ['Read', 'NotebookRead', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'ToolSearch', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'Bash', 'PowerShell', 'Agent', 'Task', 'mcp__anduril__get_inbox', 'AskUserQuestion', 'ExitPlanMode']
  expect(tools.map(toolMood)).toEqual([
    'reading', 'reading', 'searching', 'searching', 'searching', 'searching', 'searching',
    'writing', 'writing', 'writing', 'writing', 'running', 'running', 'thinking', 'thinking', 'running', 'asking', 'asking',
  ])
})

test("the main conversation's task list tools leave her mood as it is", () => {
  for (const tool of ['TodoWrite', 'TaskCreate', 'TaskUpdate', 'mcp__ccd_turn__update_plan', 'mcp__ccd_turn__wrap_up']) expect(isQuietTool(tool)).toBe(true)
  expect(isQuietTool('Read')).toBe(false)
})

test("a turn's end: an answer celebrates, asks when it leaves a question, runs on with background work; stopped is idle, else failed", () => {
  expect(endMood('answer', { isAsked: false, background: 0 })).toBe('celebrating')
  expect(endMood('answer', { isAsked: true, background: 2 })).toBe('asking')
  expect(endMood('answer', { isAsked: false, background: 2 })).toBe('running')
  expect(endMood('aborted', { isAsked: true, background: 0 })).toBe('idle')
  expect(endMood('refusal', { isAsked: false, background: 0 })).toBe('failed')
  expect(endMood('error', { isAsked: false, background: 0 })).toBe('failed')
})
