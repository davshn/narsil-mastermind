// The window's view of a folder's audit: the last result at once, a new audit when there is none or it is old, one
// at a time per folder, so the page can ask every second without OSV being asked every second.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import watchModule from '../vulns/watch.cjs'

const { createAuditWatch } = watchModule

function fakeAudit() {
  const runs = []
  const audit = cwd =>
    new Promise(resolve => {
      runs.push({ cwd, resolve })
    })
  return { audit, runs }
}

const settle = () => new Promise(resolve => setImmediate(resolve))

test('a folder asked for the first time starts its audit and shows it under way', async () => {
  const fake = fakeAudit()
  const watch = createAuditWatch({ audit: fake.audit, now: () => 0 })
  assert.deepEqual(watch.read('E:/a'), { state: 'scanning' })
  assert.deepEqual(watch.read('E:/a'), { state: 'scanning' })
  // One audit at a time per folder.
  assert.equal(fake.runs.length, 1)

  fake.runs[0].resolve({ state: 'done', findings: [], checked: 3, at: 0 })
  await settle()
  assert.deepEqual(watch.read('E:/a'), { state: 'done', findings: [], checked: 3, at: 0 })
  assert.equal(fake.runs.length, 1)
})

test('a result older than the interval is shown while a new audit runs, and replaced when it ends', async () => {
  const fake = fakeAudit()
  let time = 0
  const watch = createAuditWatch({ audit: fake.audit, now: () => time, everyMs: 1000 })
  watch.read('E:/a')
  fake.runs[0].resolve({ state: 'done', findings: [], checked: 1, at: 0 })
  await settle()

  time = 999
  watch.read('E:/a')
  assert.equal(fake.runs.length, 1)
  time = 1000
  assert.deepEqual(watch.read('E:/a'), { state: 'done', findings: [], checked: 1, at: 0 })
  assert.equal(fake.runs.length, 2)
  fake.runs[1].resolve({ state: 'error', message: 'OSV responded 503' })
  await settle()
  assert.deepEqual(watch.read('E:/a'), { state: 'error', message: 'OSV responded 503' })
})

test('each folder has its own audit, and one that throws reads as an error', async () => {
  const watch = createAuditWatch({
    audit: async cwd => {
      if (cwd === 'E:/bad') throw new Error('boom')
      return { state: 'done', findings: [], checked: 0, at: 0 }
    },
    now: () => 0,
  })
  watch.read('E:/a')
  watch.read('E:/bad')
  await settle()
  assert.equal(watch.read('E:/a').state, 'done')
  assert.deepEqual(watch.read('E:/bad'), { state: 'error', message: 'boom' })
})
