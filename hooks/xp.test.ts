import { expect } from 'claude-code/testing'
import { test } from './test-kit'

import { isTestCommand, levelOf, progressOf, stageOf, xpOf } from './xp'

// Narsil's levels, ported from narsil-pet: level N needs N x 100 XP, and five stages of her growth.

test('levelOf counts the levels: 100 XP to level 2, 200 more to level 3', () => {
  expect(levelOf(0)).toEqual({ level: 1, into: 0, needed: 100 })
  expect(levelOf(99)).toEqual({ level: 1, into: 99, needed: 100 })
  expect(levelOf(100)).toEqual({ level: 2, into: 0, needed: 200 })
  expect(levelOf(150.7)).toEqual({ level: 2, into: 50, needed: 200 })
  expect(levelOf(300)).toEqual({ level: 3, into: 0, needed: 300 })
  expect(levelOf(-5)).toEqual({ level: 1, into: 0, needed: 100 })
})

test('stageOf starts each stage at levels 1, 5, 10, 20 and 35', () => {
  expect([1, 4, 5, 9, 10, 19, 20, 34, 35, 99].map(stageOf)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5])
})

test('xpOf takes a stored whole number of XP and nothing else', () => {
  expect(xpOf(42)).toBe(42)
  expect(xpOf(3.9)).toBe(3)
  expect(xpOf('42')).toBe(0)
  expect(xpOf(-1)).toBe(0)
  expect(xpOf(Number.NaN)).toBe(0)
  expect(xpOf(undefined)).toBe(0)
})

test('progressOf is what the window shows: the total, the level, how far into it and the stage', () => {
  expect(progressOf(1100)).toEqual({ total: 1100, level: 5, into: 100, needed: 500, stage: 2 })
})

test('isTestCommand knows the commands that run a project tests', () => {
  for (const command of ['npm test', 'pnpm run test', 'node --test --test-timeout=8000 hub/server.test.mjs', 'claude plugin test .', 'go test ./...', 'python -m pytest', 'npx vitest run']) {
    expect(isTestCommand(command)).toBe(true)
  }
  for (const command of ['git status', 'npm install', 'cat test.txt', 'node app.js']) {
    expect(isTestCommand(command)).toBe(false)
  }
})
