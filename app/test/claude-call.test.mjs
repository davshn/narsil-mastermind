// Starting the Claude app's voice call by voice: the call button marked once under the mouse, then pressed only
// where it was marked, in a window of the same size, and only when what is there still looks like it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import call from '../claude-call.cjs'

const { PATCH_BYTES, TOLERANCE, callClaude, markCallButton, parseMark, readMark, saveMark, startCall } = call

const patch = (fill = 7) => Buffer.alloc(PATCH_BYTES, fill).toString('base64')
const MARK = { x: 900, y: 1300, width: 1920, height: 1400, patch: patch() }

const exec = (code, stdout = '') => {
  const runs = []
  const execFile = (file, args, options, done) => {
    runs.push({ file, args, hidden: options.windowsHide })
    done(code === 0 ? null : Object.assign(new Error('exit'), { code }), stdout)
  }
  return { runs, execFile }
}

const scratch = () => mkdtempSync(path.join(tmpdir(), 'mastermind-call-'))

test('a mark is a point inside the window, the window\'s size and the patch of screen under the point', () => {
  assert.deepEqual(parseMark(JSON.stringify(MARK)), MARK)
  for (const bad of [
    'not json',
    JSON.stringify({ ...MARK, x: 1920 }),
    JSON.stringify({ ...MARK, y: -1 }),
    JSON.stringify({ ...MARK, x: 1.5 }),
    JSON.stringify({ ...MARK, width: 0 }),
    JSON.stringify({ ...MARK, patch: Buffer.alloc(PATCH_BYTES - 3).toString('base64') }),
    JSON.stringify({ ...MARK, patch: 42 }),
  ]) {
    assert.equal(parseMark(bad), undefined, bad)
  }
})

test('the mark is kept in the app\'s folder across restarts; a missing or broken one is no mark', t => {
  const dir = scratch()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  assert.equal(readMark(dir), undefined)
  assert.equal(saveMark(dir, MARK), true)
  assert.deepEqual(readMark(dir), MARK)
  writeFileSync(path.join(dir, 'call-button.json'), '{"x":')
  assert.equal(readMark(dir), undefined)
})

test('marking runs its script hidden and keeps what it read; off Claude\'s window, or unreadable, keeps nothing', async t => {
  const dir = scratch()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const off = exec(5)
  assert.equal(await markCallButton({ dir, execFile: off.execFile }), 'not-on-claude')
  assert.equal(readMark(dir), undefined)
  assert.equal(await markCallButton({ dir, execFile: exec(8).execFile }), 'too-plain')
  assert.equal(readMark(dir), undefined)
  assert.equal(await markCallButton({ dir, execFile: exec(0, 'garbage').execFile }), false)
  assert.equal(readMark(dir), undefined)
  assert.equal(await markCallButton({ dir, execFile: exec(1).execFile }), false)
  const marked = exec(0, `${JSON.stringify(MARK)}\r\n`)
  assert.equal(await markCallButton({ dir, execFile: marked.execFile }), 'marked')
  assert.deepEqual(readMark(dir), MARK)
  assert.equal(marked.runs[0].file, 'powershell.exe')
  assert.match(marked.runs[0].args.at(-1), /claude-call-mark.ps1$/)
  assert.equal(marked.runs[0].hidden, true)
})

test('pressing hands the script the mark and the tolerance, and says why it pressed nothing', async () => {
  const pressed = exec(0, '3.2\r\n')
  assert.deepEqual(await startCall(MARK, { execFile: pressed.execFile }), { outcome: 'started' })
  const { args } = pressed.runs[0]
  const after = flag => args[args.indexOf(flag) + 1]
  assert.match(args[args.indexOf('-File') + 1], /claude-call.ps1$/)
  assert.deepEqual([after('-X'), after('-Y'), after('-Width'), after('-Height'), after('-Patch'), after('-Tolerance')], ['900', '1300', '1920', '1400', MARK.patch, String(TOLERANCE)])
  assert.equal(pressed.runs[0].hidden, true)
  assert.deepEqual(await startCall(MARK, { execFile: exec(6, '41.7\r\n').execFile }), { outcome: 'changed', difference: 41.7 })
  assert.deepEqual(await startCall(MARK, { execFile: exec(7).execFile }), { outcome: 'resized' })
  assert.deepEqual(await startCall(MARK, { execFile: exec(2).execFile }), { outcome: 'not-front' })
  assert.deepEqual(await startCall(MARK, { execFile: exec(9, '3.0\r\n').execFile }), { outcome: 'moved' })
  assert.deepEqual(await startCall(MARK, { execFile: exec(1).execFile }), { outcome: 'failed' })
})

test('a call needs a mark and a session the link opens; then it opens it, waits for the app, and presses', async () => {
  const steps = []
  const deps = mark => ({
    mark,
    openSession: async id => (steps.push(['open', id]), id.startsWith('local_')),
    wait: async ms => steps.push(['wait', ms]),
    start: async given => (steps.push(['start', given]), { outcome: 'started' }),
  })
  assert.deepEqual(await callClaude('local_abc', deps(undefined)), { outcome: 'no-mark' })
  assert.deepEqual(steps, [])
  assert.deepEqual(await callClaude('nope', deps(MARK)), { outcome: 'no-session' })
  assert.deepEqual(steps, [['open', 'nope']])
  steps.length = 0
  assert.deepEqual(await callClaude('local_abc', deps(MARK)), { outcome: 'started' })
  assert.deepEqual(steps, [['open', 'local_abc'], ['wait', 1500], ['start', MARK]])
})

test('once the call opens, the window comes back to the front; a call held back leaves Claude in front', async () => {
  for (const [outcome, raised] of [['started', 1], ['changed', 0], ['not-front', 0], ['failed', 0]]) {
    let raises = 0
    const result = await callClaude('local_abc', {
      mark: MARK,
      openSession: async () => true,
      wait: async () => {},
      start: async () => ({ outcome }),
      onStarted: () => raises++,
    })
    assert.equal(result.outcome, outcome)
    assert.equal(raises, raised, outcome)
  }
})
