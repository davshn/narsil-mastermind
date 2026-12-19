// How loud the Claude app sounds during a call, for the window's voice band: a helper writes Windows' peak meter of
// its audio, a line at a time, while the window asks for it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import level from '../claude-level.cjs'

const { createLevelReader, parseLevels } = level

test('each whole line is a level from 0 to 1; anything else is dropped', () => {
  assert.deepEqual(parseLevels(['0.12', '1.00', '0', ' 0.5 ', 'x', '', '-1', '7', 'NaN']), [0.12, 1, 0, 0.5])
})

const fakeSpawn = () => {
  const children = []
  const spawn = (file, args, options) => {
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    child.killed = false
    child.kill = () => {
      child.killed = true
      child.emit('exit', null)
    }
    children.push({ file, args, options, child })
    return child
  }
  return { children, spawn }
}

test('the reader starts its helper hidden once, hands on each level, lines split across chunks included', () => {
  const { children, spawn } = fakeSpawn()
  const levels = []
  const reader = createLevelReader({ spawn, onLevel: value => levels.push(value), parent: 4242 })
  reader.start()
  reader.start()
  assert.equal(children.length, 1)
  const [{ file, args, options, child }] = children
  assert.equal(file, 'powershell.exe')
  assert.match(args[args.indexOf('-File') + 1], /claude-level.ps1$/)
  assert.equal(args[args.indexOf('-Parent') + 1], '4242')
  assert.equal(options.windowsHide, true)
  child.stdout.emit('data', Buffer.from('0.10\r\n0.2'))
  child.stdout.emit('data', Buffer.from('5\r\n'))
  assert.deepEqual(levels, [0.1, 0.25])
})

test('stopping ends the helper; starting again, or after it ended on its own, runs a new one', () => {
  const { children, spawn } = fakeSpawn()
  const reader = createLevelReader({ spawn, onLevel: () => {}, parent: 1 })
  reader.start()
  reader.stop()
  assert.equal(children[0].child.killed, true)
  reader.stop()
  reader.start()
  assert.equal(children.length, 2)
  children[1].child.emit('exit', 1)
  reader.start()
  assert.equal(children.length, 3)
})
