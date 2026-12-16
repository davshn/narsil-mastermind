// The magnifier's keys: one PowerShell kept open presses Win + plus, Win + minus or Win + Esc and answers each once the
// Magnifier took it; a step goes only once the key before was answered, and one asked meanwhile is dropped.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import magnifierModule from '../magnifier.cjs'

const { createMagnifier, toAnswer } = magnifierModule

function setup({ platform = 'win32' } = {}) {
  const spawned = []
  const timers = []
  const spawn = (command, args, options) => {
    const child = new EventEmitter()
    child.written = []
    child.killed = false
    child.stdin = { write: line => child.written.push(line.trim()), on: () => {} }
    child.stdout = new EventEmitter()
    child.stderr = { resume: () => {} }
    child.kill = () => (child.killed = true)
    spawned.push({ command, args, options, child })
    return child
  }
  const setTimer = (run, ms) => {
    const timer = { run, ms }
    timers.push(timer)
    return timer
  }
  const clearTimer = timer => {
    const at = timers.indexOf(timer)
    if (at >= 0) timers.splice(at, 1)
  }
  const magnifier = createMagnifier({ spawn, platform, setTimer, clearTimer, keyMs: 5000, resetMs: 60000, maxSteps: 20 })
  const child = () => spawned.at(-1).child
  const pressed = () => spawned.flatMap(s => s.child.written)
  const answer = value => child().stdout.emit('data', `${JSON.stringify(value)}\n`)
  // The Magnifier, open, takes each key: the zoom moves by 10.
  const zoom = { at: 100 }
  const takeAll = () => {
    if (spawned.length === 0) return
    for (let guard = 0; guard < 100; guard++) {
      const answered = child().answered ?? 0
      if (child().written.length === answered) return
      const last = child().written.at(-1)
      child().answered = answered + 1
      if (last === 'reset') {
        zoom.at = 100
        answer({ key: 'reset', after: 100 })
      } else {
        const before = zoom.at
        zoom.at += last === 'in' ? 10 : -10
        answer({ key: last, before, after: zoom.at, wasOpen: true })
      }
    }
  }
  return { magnifier, spawned, timers, child, pressed, answer, takeAll }
}

// Steps the zoom up to `steps` above none, each step asked once the one before was taken.
const stepTo = ({ magnifier, takeAll }, steps) => {
  for (let i = 0; i < 100 && magnifier.level() < steps; i++) {
    magnifier.step('in')
    takeAll()
  }
}

test('a step presses one key, and the next step goes only once that key was answered', () => {
  const { magnifier, spawned, pressed, answer } = setup()
  magnifier.step('in')
  assert.equal(spawned.length, 1)
  assert.equal(spawned[0].command, 'powershell.exe')
  assert.ok(spawned[0].args.includes('-File'))
  assert.equal(spawned[0].options.windowsHide, true)
  assert.deepEqual(pressed(), ['in'])
  answer({ key: 'in', before: 100, after: 110, wasOpen: true })
  assert.equal(magnifier.level(), 1)
  magnifier.step('in')
  assert.deepEqual(pressed(), ['in', 'in'])
})

test('a step asked while a key waits is dropped, never queued', () => {
  const { magnifier, pressed, takeAll } = setup()
  magnifier.step('in')
  magnifier.step('in')
  magnifier.step('out')
  takeAll()
  assert.deepEqual(pressed(), ['in'])
  assert.equal(magnifier.level(), 1)
  magnifier.step('out')
  takeAll()
  assert.deepEqual(pressed(), ['in', 'out'])
  assert.equal(magnifier.level(), 0)
})

test('a closed Magnifier only opens with the first key: it is pressed again', () => {
  const { magnifier, pressed, answer } = setup()
  magnifier.step('in')
  answer({ key: 'in', before: 100, after: 100, wasOpen: false })
  assert.deepEqual(pressed(), ['in', 'in'])
  answer({ key: 'in', before: 100, after: 110, wasOpen: true })
  assert.equal(magnifier.level(), 1)
})

test('an open Magnifier that does not move is at its edge: the step ends there', () => {
  const { magnifier, pressed, answer, takeAll } = setup()
  magnifier.step('in')
  answer({ key: 'in', before: 1600, after: 1600, wasOpen: true })
  assert.deepEqual(pressed(), ['in'])
  assert.equal(magnifier.level(), 0)
  magnifier.step('in')
  takeAll()
  assert.deepEqual(pressed(), ['in', 'in'])
})

test('the zoom stays between none and its most, and a direction that is neither in nor out is refused', () => {
  const context = setup()
  const { magnifier, pressed, takeAll } = context
  magnifier.step('out')
  takeAll()
  assert.deepEqual(pressed(), [])
  stepTo(context, 25)
  assert.equal(magnifier.level(), 20)
  magnifier.step('in')
  takeAll()
  assert.equal(pressed().length, 20)
  for (const wrong of ['up', '', 1, undefined]) magnifier.step(wrong)
  takeAll()
  assert.equal(pressed().length, 20)
})

test('setting it back asks the script to zoom out to 100 % and close, after the key that waits', () => {
  const context = setup()
  const { magnifier, pressed, answer, takeAll } = context
  magnifier.step('in')
  magnifier.reset()
  assert.deepEqual(pressed(), ['in'])
  answer({ key: 'in', before: 100, after: 110, wasOpen: true })
  assert.deepEqual(pressed(), ['in', 'reset'])
  magnifier.step('in')
  takeAll()
  assert.equal(magnifier.level(), 0)
  magnifier.step('in')
  takeAll()
  assert.deepEqual(pressed(), ['in', 'reset', 'in'])
})

test('an answer for another key, or a line that is no answer, moves nothing', () => {
  const { magnifier, child, pressed, answer } = setup()
  magnifier.step('in')
  answer({ key: 'out', before: 110, after: 100, wasOpen: true })
  child().stdout.emit('data', 'noise\n{"key":"in","before":"100","after":110,"wasOpen":true}\n')
  assert.deepEqual(pressed(), ['in'])
  assert.equal(magnifier.level(), 0)
})

test("the script's answers are checked", () => {
  assert.deepEqual(toAnswer('{"key":"in","before":100,"after":110,"wasOpen":true}'), { key: 'in', before: 100, after: 110, wasOpen: true })
  assert.deepEqual(toAnswer('{"key":"reset","after":100}'), { key: 'reset', after: 100 })
  for (const wrong of ['', 'null', '[]', '{"key":"close","after":100}', '{"key":"out","before":100,"after":90}', '{"key":"reset"}']) {
    assert.equal(toAnswer(wrong), undefined, wrong)
  }
})

test('a key never answered ends the script, and the next zoom starts another', () => {
  const { magnifier, spawned, timers, takeAll } = setup()
  magnifier.step('in')
  assert.equal(timers[0].ms, 5000)
  timers.shift().run()
  assert.equal(spawned[0].child.killed, true)
  assert.equal(magnifier.level(), 0)
  magnifier.step('in')
  assert.equal(spawned.length, 2)
  takeAll()
  assert.equal(magnifier.level(), 1)
})

test('a script that ended while a key waited drops it; the next zoom starts another', () => {
  const { magnifier, spawned, timers } = setup()
  magnifier.step('in')
  spawned[0].child.emit('exit', 1)
  assert.equal(timers.length, 0)
  magnifier.step('in')
  assert.equal(spawned.length, 2)
  assert.deepEqual(spawned[1].child.written, ['in'])
})

test('stopping ends the script and drops the steps left', () => {
  const { magnifier, spawned, timers } = setup()
  magnifier.step('in')
  magnifier.stop()
  assert.equal(spawned[0].child.killed, true)
  assert.equal(timers.length, 0)
})

test('off Windows there is no Magnifier: nothing is started', () => {
  const { magnifier, spawned } = setup({ platform: 'linux' })
  magnifier.step('in')
  magnifier.reset()
  assert.equal(spawned.length, 0)
  assert.equal(magnifier.level(), 0)
})

test('the script is ASCII and presses only the Windows key with numpad plus, numpad minus or Esc', async () => {
  const { readFileSync } = await import('node:fs')
  const script = readFileSync(new URL('../magnifier-keys.ps1', import.meta.url), 'utf8')
  assert.match(script, /^[\x00-\x7f]*$/)
  const keys = [...script.matchAll(/^\$(\w+) = (0x[0-9A-F]+)$/gm)].map(([, name, code]) => `${name}=${code}`)
  assert.deepEqual(keys, ['WIN=0x5B', 'PLUS=0x6B', 'MINUS=0x6D', 'ESC=0x1B'])
  // Esc is pressed as it is; plus and minus through Step, which presses the key it is given.
  const pressed = [...script.matchAll(/Send-WinKey \$(\w+)/g)].map(([, name]) => name)
  assert.deepEqual([...new Set(pressed)].sort(), ['ESC', 'key'])
  const stepped = [...script.matchAll(/\bStep \$(\w+)/g)].map(([, name]) => name)
  assert.deepEqual([...new Set(stepped)].sort(), ['MINUS', 'PLUS'])
})
