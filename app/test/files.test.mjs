// Archivos over the map: the files the shown session wrote or sent, each with its size and how long ago.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fileRows, sizeText, whenText } from '../renderer/files.js'

test('a size reads in bytes, KB or MB', () => {
  assert.equal(sizeText(0), '0 B')
  assert.equal(sizeText(900), '900 B')
  assert.equal(sizeText(1536), '1.5 KB')
  assert.equal(sizeText(5 * 1024 * 1024), '5.0 MB')
})

test('how long ago reads in seconds, minutes, hours or days', () => {
  const now = 10_000_000_000
  assert.equal(whenText(now - 5_000, now), 'ahora')
  assert.equal(whenText(now - 3 * 60_000, now), 'hace 3 min')
  assert.equal(whenText(now - 2 * 3_600_000, now), 'hace 2 h')
  assert.equal(whenText(now - 3 * 86_400_000, now), 'hace 3 d')
  assert.equal(whenText(now + 60_000, now), 'ahora')
})

test('each row says the name, the folder, how it came and what it can do', () => {
  const now = 10_000_000_000
  const rows = fileRows(
    [
      { path: 'E:\\x\\docs\\plan.md', name: 'plan.md', folder: 'E:\\x\\docs', at: now - 120_000, via: 'written', size: 2048, kind: 'markdown', canOpen: true },
      { path: 'E:\\x\\run.ps1', name: 'run.ps1', folder: 'E:\\x', at: now - 1000, via: 'sent', size: 10, kind: 'text', canOpen: false },
    ],
    now,
  )
  assert.deepEqual(rows, [
    { path: 'E:\\x\\docs\\plan.md', name: 'plan.md', folder: 'E:\\x\\docs', detail: 'escrito · hace 2 min · 2.0 KB', kind: 'markdown', canOpen: true },
    { path: 'E:\\x\\run.ps1', name: 'run.ps1', folder: 'E:\\x', detail: 'enviado · ahora · 10 B', kind: 'text', canOpen: false },
  ])
})

test('a list that is not one gives no rows', () => {
  assert.deepEqual(fileRows(null, 0), [])
  assert.deepEqual(fileRows([null, { name: 3 }], 0), [])
})
