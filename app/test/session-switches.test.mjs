// Remote Control and Auto-fix as the Claude app's record of a conversation tells them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const { dataRoots, switchesOf, createSwitchReader } = createRequire(import.meta.url)('../session-switches.cjs')

const ID = 'local_170c3d0d-162f-4f1c-8b33-52115216d1ce'

function scratch(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'switches-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

function record(root, folder, sessionId, value) {
  const dir = path.join(root, ...folder)
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, `${sessionId}.json`), typeof value === 'string' ? value : JSON.stringify(value))
  return path.join(dir, `${sessionId}.json`)
}

test('Remote Control is on only when the app says you turned it on', () => {
  assert.equal(switchesOf({ remoteControlUserEnabled: true }).remote, true)
  assert.equal(switchesOf({ remoteControlUserEnabled: false }).remote, false)
  assert.equal(switchesOf({ remoteControlUserEnabled: 'yes' }).remote, false)
  assert.equal(switchesOf({}).remote, false)
})

test("Auto-fix is the newest open pull request's, and there is none to show without an open one", () => {
  const merged = { prNumber: 77, state: 'MERGED', autoFix: true }
  assert.deepEqual(switchesOf({ prs: [merged] }), { remote: false, autoFix: null })
  assert.deepEqual(switchesOf({ prs: [{ prNumber: 79, state: 'OPEN', autoFix: true }, { prNumber: 80, state: 'OPEN' }, merged] }), {
    remote: false,
    autoFix: false,
    pr: 80,
  })
  assert.deepEqual(switchesOf({ prs: [{ prNumber: 80, state: 'OPEN', autoFix: true }, null, 'x'] }), { remote: false, autoFix: true, pr: 80 })
  assert.deepEqual(switchesOf({ prs: 'none' }), { remote: false, autoFix: null })
})

test('a record of another shape tells nothing', () => {
  for (const value of [null, 'x', 3, [], undefined]) assert.equal(switchesOf(value), undefined)
})

test("the reader finds a conversation's record under a profile folder or the older place, and reads it again each time", async t => {
  const root = scratch(t)
  const file = record(root, ['Claude-Data', 'claude_abc', 'claude-code-sessions', 'acct', 'org'], ID, {
    remoteControlUserEnabled: true,
    prs: [{ prNumber: 78, state: 'OPEN', autoFix: true }],
  })
  record(root, ['Claude', 'claude-code-sessions', 'acct', 'org'], 'local_other', { remoteControlUserEnabled: true })
  const reader = createSwitchReader({ fs, roots: [path.join(root, 'Claude-Data'), path.join(root, 'Claude')] })

  assert.deepEqual(await reader.read(ID), { remote: true, autoFix: true, pr: 78 })
  assert.deepEqual(await reader.read('local_other'), { remote: true, autoFix: null })
  writeFileSync(file, JSON.stringify({ remoteControlUserEnabled: false, prs: [{ prNumber: 78, state: 'MERGED', autoFix: true }] }))
  assert.deepEqual(await reader.read(ID), { remote: false, autoFix: null })
})

test('a conversation with no record, an unreadable one, or a malformed id reads as unknown', async t => {
  const root = scratch(t)
  record(root, ['Claude-Data', 'p', 'claude-code-sessions', 'a', 'o'], 'local_broken', '{not json')
  record(root, ['Claude-Data', 'p', 'claude-code-sessions', 'a', 'o'], 'local_list', [1, 2])
  const reader = createSwitchReader({ fs, roots: [path.join(root, 'Claude-Data'), path.join(root, 'missing')] })
  assert.equal(await reader.read('local_absent'), null)
  assert.equal(await reader.read('local_broken'), null)
  assert.equal(await reader.read('local_list'), null)
  for (const id of ['../local_x', 'local_..\\x', 'session_1', 42, undefined]) assert.equal(await reader.read(id), null)
})

test('a record that moved is found again in its new place', async t => {
  const root = scratch(t)
  const first = record(root, ['Claude-Data', 'p', 'claude-code-sessions', 'a', 'o'], ID, { remoteControlUserEnabled: true })
  const reader = createSwitchReader({ fs, roots: [path.join(root, 'Claude-Data')] })
  assert.equal((await reader.read(ID)).remote, true)
  rmSync(first)
  record(root, ['Claude-Data', 'p', 'claude-code-sessions', 'a', 'o2'], ID, { remoteControlUserEnabled: false })
  assert.equal((await reader.read(ID)).remote, false)
})

test("the app's data folders come from LOCALAPPDATA and APPDATA when they are set", () => {
  assert.deepEqual(dataRoots({ LOCALAPPDATA: 'C:\\L', APPDATA: 'C:\\R' }), [path.join('C:\\L', 'Claude-Data'), path.join('C:\\R', 'Claude')])
  assert.deepEqual(dataRoots({}), [])
})
