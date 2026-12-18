import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import listener from '../voice/listener.cjs'

const { createListener } = listener

// A child process that speaks listen.ps1's lines and records what it is told.
function fakeChild() {
  const child = new EventEmitter()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.stdin = new PassThrough()
  child.written = ''
  child.stdin.on('data', chunk => (child.written += chunk))
  child.killed = false
  child.kill = () => {
    child.killed = true
    setImmediate(() => child.emit('exit', null, 'SIGTERM'))
  }
  child.say = value => child.stdout.write(`${typeof value === 'string' ? value : JSON.stringify(value)}\n`)
  return child
}

function setup(options = {}) {
  const children = []
  const calls = []
  const events = []
  const ear = createListener({
    platform: 'win32',
    restartMs: 5,
    spawn: (command, args, spawnOptions) => {
      calls.push({ command, args, spawnOptions })
      const child = fakeChild()
      children.push(child)
      return child
    },
    onEvent: event => events.push(event),
    ...options,
  })
  return { ear, children, calls, events }
}

const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms))

test('starts the script with PowerShell, hidden, and passes its lines on as events', async () => {
  const { ear, children, calls, events } = setup({ script: 'C:\\app\\voice\\listen.ps1' })
  ear.start()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].command, 'powershell.exe')
  assert.deepEqual(calls[0].args, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', 'C:\\app\\voice\\listen.ps1'])
  assert.equal(calls[0].spawnOptions.windowsHide, true)

  children[0].say({ type: 'ready', language: 'es-MX' })
  children[0].say({ type: 'heard', word: 'wake', text: 'Narsil', confidence: 'High', raw: 0.81 })
  children[0].say({ type: 'heard', word: 'confirm', text: 'Confirmo', confidence: 'Medium', raw: 0.6 })
  children[0].say({ type: 'voice', talking: true })
  children[0].say({ type: 'audio', data: 'AAAA' })
  await tick()
  assert.deepEqual(events, [
    { type: 'ready', language: 'es-MX' },
    { type: 'heard', word: 'wake', confidence: 'High' },
    { type: 'heard', word: 'confirm', confidence: 'Medium' },
    { type: 'voice', talking: true },
    { type: 'audio', data: 'AAAA' },
  ])
  ear.stop()
})

test('a line split across chunks arrives whole, and malformed lines are dropped', async () => {
  const { ear, children, events } = setup()
  ear.start()
  children[0].stdout.write('{"type":"heard","wo')
  children[0].stdout.write('rd":"wake"}\r\nnot json\n')
  children[0].say({ type: 'heard', word: 'something' })
  children[0].say({ type: 'heard', word: 'confirm', confidence: 'Sure' })
  children[0].say({ type: 'audio', data: 'not base64!' })
  children[0].say({ type: 'voice', talking: 'yes' })
  children[0].say({ type: 'nonsense' })
  children[0].say([1, 2])
  await tick()
  assert.deepEqual(events, [{ type: 'heard', word: 'wake' }, { type: 'heard', word: 'confirm' }])
  ear.stop()
})

test('streaming and stopping are commands on its input', async () => {
  const { ear, children } = setup()
  ear.start()
  ear.stream(true)
  ear.stream(false)
  ear.stop()
  await tick()
  assert.equal(children[0].written, 'stream on\nstream off\nquit\n')
})

test('stop ends it even when it does not quit, and it is not started again', async () => {
  const { ear, children, calls, events } = setup({ quitMs: 5 })
  ear.start()
  children[0].kill = () => (children[0].killed = true)
  ear.stop()
  await tick(20)
  assert.equal(children[0].killed, true)
  children[0].emit('exit', 0, null)
  await tick(20)
  assert.equal(calls.length, 1)
  assert.deepEqual(events, [])
})

test('an ear that dies is started again, and a window that stopped it wins', async () => {
  const { ear, children, calls, events } = setup()
  ear.start()
  children[0].say({ type: 'ready', language: 'es-MX' })
  await tick()
  children[0].emit('exit', 4, null)
  await tick(20)
  assert.equal(calls.length, 2)
  assert.deepEqual(events.slice(1), [{ type: 'down' }])
  ear.stop()
  children[1].emit('exit', 0, null)
  await tick(20)
  assert.equal(calls.length, 2)
})

test('stopped and started again before it is gone: a new ear starts once it exits, with no failure', async () => {
  const { ear, children, calls, events } = setup()
  ear.start()
  ear.stop()
  ear.start()
  assert.equal(calls.length, 1)
  children[0].emit('exit', 0, null)
  await tick()
  assert.equal(calls.length, 2)
  assert.deepEqual(events, [])
  ear.stop()
})

test('no speech language installed: says so once and does not try again', async () => {
  const { ear, children, calls, events } = setup()
  ear.start()
  children[0].emit('exit', 3, null)
  await tick(20)
  assert.equal(calls.length, 1)
  assert.deepEqual(events, [{ type: 'unavailable', reason: 'no-language' }])
})

test('an ear that keeps failing before it is ready gives up', async () => {
  const { ear, children, calls, events } = setup({ maxFailures: 3 })
  ear.start()
  for (let i = 0; i < 3; i++) {
    children[i].emit('exit', 4, null)
    await tick(20)
  }
  assert.equal(calls.length, 3)
  assert.deepEqual(events.at(-1), { type: 'unavailable', reason: 'recognizer' })
})

test('a spawn that fails is a failure, not a crash', async () => {
  const { ear, events } = setup({
    maxFailures: 1,
    spawn: () => {
      const child = fakeChild()
      setImmediate(() => child.emit('error', new Error('ENOENT')))
      return child
    },
  })
  ear.start()
  await tick(20)
  assert.deepEqual(events.at(-1), { type: 'unavailable', reason: 'recognizer' })
})

test('outside Windows there is no ear', () => {
  const { ear, calls, events } = setup({ platform: 'linux' })
  ear.start()
  assert.equal(calls.length, 0)
  assert.deepEqual(events, [{ type: 'unavailable', reason: 'platform' }])
  ear.stream(true)
  ear.stop()
})

test('a MASTERMIND_VOICE_LANG that is not installed: says so once and does not fall back to another', async () => {
  const { ear, children, calls, events } = setup()
  ear.start()
  children[0].emit('exit', 5, null)
  await tick(20)
  assert.equal(calls.length, 1)
  assert.deepEqual(events, [{ type: 'unavailable', reason: 'language' }])
})

// The words of one of listen.ps1's lists, `$Name = @( ... )`.
const wordsOf = (script, name) =>
  [...script.match(new RegExp(`\\$${name} = @\\(([^)]*)\\)`))[1].matchAll(/'([^']*)'/g)].map(([, word]) => word.toLowerCase())

test('the ear gives talk that sounds like Narsil somewhere else to land, and its script stays ASCII', async () => {
  const { readFile } = await import('node:fs/promises')
  const script = await readFile(new URL('../voice/listen.ps1', import.meta.url), 'utf8')
  assert.match(script, /^[\x09\x0a\x0d\x20-\x7e]*$/, 'the script is ASCII')
  const decoys = wordsOf(script, 'DecoyWords')
  for (const near of ['brasil', 'facil', 'dificil', 'civil', 'abril', 'nasal', 'marcial', 'daniel']) assert.ok(decoys.includes(near), near)
  for (const word of [...wordsOf(script, 'WakeWords'), ...wordsOf(script, 'ConfirmWords')]) assert.ok(!decoys.includes(word), word)
  assert.equal(new Set(decoys).size, decoys.length, 'no decoy is listed twice')
})
