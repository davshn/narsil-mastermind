// The microphone's mute, kept across restarts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import muted from '../voice/muted.cjs'

const { readMuted, saveMuted } = muted

function folder(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'mastermind-muted-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('the mute is kept and read back; none kept reads as not muted', t => {
  const dir = path.join(folder(t), 'new')
  assert.equal(readMuted(dir), false)
  assert.equal(saveMuted(dir, true), true)
  assert.equal(readMuted(dir), true)
  saveMuted(dir, false)
  assert.equal(readMuted(dir), false)
})

test('a file that is not the mute reads as not muted', t => {
  const dir = folder(t)
  for (const content of ['not json', '{"muted":"yes"}', 'null']) {
    writeFileSync(path.join(dir, 'microphone.json'), content)
    assert.equal(readMuted(dir), false, content)
  }
})
