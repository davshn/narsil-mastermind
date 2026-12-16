// The magnifier's keys: one PowerShell kept open presses Win + plus, Win + minus or Win + Esc and answers each once the
// Magnifier took it; the next key goes only after that answer, so the zoom grows one step at a time.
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

test('a key goes only once the one before was answered, until the zoom reaches the steps asked', () => {
  const { magnifier, spawned, pressed, answer, takeAll } = setup()
  magnifier.zoomTo(3)
  assert.equal(spawned.length, 1)
  assert.equal(spawned[0].command, 'powershell.exe')
  assert.ok(spawned[0].args.includes('-File'))
  assert.equal(spawned[0].options.windowsHide, true)
  assert.deepEqual(pressed(), ['in'])
  magnifier.zoomTo(3)
  assert.deepEqual(pressed(), ['in'])
  answer({ key: 'in', before: 100, after: 110, wasOpen: true })
  assert.deepEqual(pressed(), ['in', 'in'])
  takeAll()
  assert.deepEqual(pressed(), ['in', 'in', 'in'])
  assert.equal(magnifier.level(), 3)
})

test('a new target while a key waits turns the zoom around after its answer', () => {
  const { magnifier, pressed, takeAll } = setup()
  magnifier.zoomTo(4)
  magnifier.zoomTo(1)
  takeAll()
  assert.deepEqual(pressed(), ['in'])
  assert.equal(magnifier.level(), 1)
  magnifier.zoomTo(0)
  takeAll()
  assert.deepEqual(pressed(), ['in', 'out'])
  assert.equal(magnifier.level(), 0)
})

test('a closed Magnifier only opens with the first key: it is pressed again', () => {
  const { magnifier, pressed, answer } = setup()
  magnifier.zoomTo(1)
  answer({ key: 'in', before: 100, after: 100, wasOpen: false })
  assert.deepEqual(pressed(), ['in', 'in'])
  answer({ key: 'in', before: 100, after: 110, wasOpen: true })
  assert.equal(magnifier.level(), 1)
})

test('an open Magnifier that does not move is at its edge: the zoom stops there', () => {
  const { magnifier, pressed, answer } = setup()
  magnifier.zoomTo(3)
  answer({ key: 'in', before: 1600, after: 1600, wasOpen: true })
  assert.deepEqual(pressed(), ['in'])
  assert.equal(magnifier.level(), 0)
})

test('the zoom stays between none and its most, and a step asked that is no whole number is refused', () => {
  const { magnifier, pressed, takeAll } = setup()
  magnifier.zoomTo(50)
  takeAll()
  assert.equal(magnifier.level(), 20)
  assert.equal(pressed().length, 20)
  for (const wrong of [-1, 2.5, Number.NaN, '3', undefined]) magnifier.zoomTo(wrong)
  takeAll()
  assert.equal(magnifier.level(), 20)
})

test('setting it back asks the script to zoom out to 100 % and close, after the key that waits', () => {
  const { magnifier, pressed, answer, takeAll } = setup()
  magnifier.zoomTo(2)
  magnifier.reset()
  assert.deepEqual(pressed(), ['in'])
  answer({ key: 'in', before: 100, after: 110, wasOpen: true })
  assert.deepEqual(pressed(), ['in', 'reset'])
  takeAll()
  assert.equal(magnifier.level(), 0)
  magnifier.zoomTo(1)
  takeAll()
  assert.deepEqual(pressed(), ['in', 'reset', 'in'])
})

test('an answer for another key, or a line that is no answer, moves nothing', () => {
  const { magnifier, child, pressed, answer } = setup()
  magnifier.zoomTo(2)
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
  magnifier.zoomTo(2)
  assert.equal(timers[0].ms, 5000)
  timers.shift().run()
  assert.equal(spawned[0].child.killed, true)
  assert.equal(magnifier.level(), 0)
  magnifier.zoomTo(1)
  assert.equal(spawned.length, 2)
  takeAll()
  assert.equal(magnifier.level(), 1)
})

test('a script that ended while a key waited drops it; the next zoom starts another', () => {
  const { magnifier, spawned, timers } = setup()
  magnifier.zoomTo(3)
  spawned[0].child.emit('exit', 1)
  assert.equal(timers.length, 0)
  magnifier.zoomTo(1)
  assert.equal(spawned.length, 2)
  assert.deepEqual(spawned[1].child.written, ['in'])
})

test('stopping ends the script and drops the steps left', () => {
  const { magnifier, spawned, timers } = setup()
  magnifier.zoomTo(5)
  magnifier.stop()
  assert.equal(spawned[0].child.killed, true)
  assert.equal(timers.length, 0)
})

test('off Windows there is no Magnifier: nothing is started', () => {
  const { magnifier, spawned } = setup({ platform: 'linux' })
  magnifier.zoomTo(3)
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
