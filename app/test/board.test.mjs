// The window's board: the mod's map operations applied as narsil-check's board applies them.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BACKGROUND_MAX_MS, apply, createBoards, emptyBoard } from '../renderer/map/board.js'
import { SVG_LIMIT, drawMap } from '../renderer/map/draw.js'

const run = (ops, board = emptyBoard()) => ops.reduce((b, op, i) => apply(b, { at: op.at ?? 1000 + i, ...op }), board)
const entry = (board, id) => board.entries.find(e => e.id === id)

test('a tool begins, counts on its station and finishes', () => {
  const b = run([
    { kind: 'begin', id: 'a', station: 'files', label: 'lee app.js', from: 'core', at: 10 },
    { kind: 'finish', id: 'a', status: 'ok', context: 42, at: 20 },
  ])
  assert.deepEqual(entry(b, 'a'), { id: 'a', station: 'files', label: 'lee app.js', from: 'core', startedAt: 10, status: 'ok', endedAt: 20 })
  assert.deepEqual(b.counts, { files: 1 })
  assert.equal(b.context, 42)
})

test('a finished moment, a model switch and the main loop step', () => {
  const b = run([
    { kind: 'begin', id: 's', station: 'model', label: 'opus 5 → opus 5.5', status: 'ok', mark: 'switch', uncounted: true, at: 5 },
    { kind: 'begin', id: 'm', station: 'model', label: 'opus 5.5 · paso 3', from: 'core', model: 'claude-opus-5-5', step: 3, at: 6 },
  ])
  assert.equal(entry(b, 's').endedAt, 5)
  assert.equal(entry(b, 's').mark, 'switch')
  assert.equal(b.switchedAt, 5)
  assert.equal(b.model, 'claude-opus-5-5')
  assert.equal(b.step, 3)
  assert.deepEqual(b.counts, { model: 1 })
})

test('faults count errors and refusals, not an interrupted turn, until cleared', () => {
  let b = run([
    { kind: 'begin', id: 'a', station: 'shell', label: 'npm test' },
    { kind: 'finish', id: 'a', status: 'err' },
    { kind: 'begin', id: 'b', station: 'files', label: 'edita x', status: 'block' },
    { kind: 'begin', id: 'c', station: 'you', label: 'turno interrumpido', status: 'err' },
  ])
  assert.deepEqual(b.faults, { shell: 1, files: 1 })
  b = run([{ kind: 'clear-faults' }], b)
  assert.deepEqual(b.faults, {})
})

test('memory a hook brought unasked counts as pushed', () => {
  const b = run([
    { kind: 'begin', id: 'a', station: 'memory', label: 'contexto', from: 'inbound', status: 'ok' },
    { kind: 'begin', id: 'b', station: 'memory', label: 'nota', from: 'inbound', status: 'ok', uncounted: true },
  ])
  assert.equal(b.pushed, 1)
  assert.deepEqual(b.counts, { memory: 1 })
})

test('a subagent joins the crew and leaves it, closing its open entries and its task', () => {
  let b = run([
    { kind: 'begin', id: 'launch', station: 'agents', label: 'explora' },
    { kind: 'background', id: 'launch', task: 'ag1' },
    { kind: 'begin', id: 'a', station: 'files', label: 'lee', from: 'agents', agentId: 'ag1' },
  ])
  assert.deepEqual(b.agents, ['ag1'])
  b = run([{ kind: 'agent-done', agentId: 'ag1', at: 99 }], b)
  assert.deepEqual(b.agents, [])
  assert.equal(entry(b, 'a').status, 'ok')
  assert.equal(entry(b, 'launch').status, 'ok')
  assert.equal(entry(b, 'launch').endedAt, 99)
})

test('a background task stays open past its call and settles, a failure as a fault', () => {
  let b = run([
    { kind: 'begin', id: 'a', station: 'shell', label: 'npm run dev' },
    { kind: 'background', id: 'a', task: 'b1' },
    { kind: 'turn-end' },
  ])
  assert.equal(entry(b, 'a').status, 'run')
  assert.equal(entry(b, 'a').task, 'b1')
  b = run([{ kind: 'settle', task: 'b1', status: 'err' }], b)
  assert.equal(entry(b, 'a').status, 'err')
  assert.deepEqual(b.faults, { shell: 1 })
})

test('a turn end closes the core entries left open and background tasks an hour old', () => {
  const b = run([
    { kind: 'begin', id: 'core', station: 'files', label: 'lee', at: 0 },
    { kind: 'begin', id: 'sub', station: 'files', label: 'lee', from: 'agents', agentId: 'x', at: 0 },
    { kind: 'begin', id: 'old', station: 'shell', label: 'watch', at: 0 },
    { kind: 'background', id: 'old', task: 't1', at: 0 },
    { kind: 'begin', id: 'new', station: 'shell', label: 'watch', at: BACKGROUND_MAX_MS - 10 },
    { kind: 'background', id: 'new', task: 't2', at: BACKGROUND_MAX_MS - 10 },
    { kind: 'turn-end', at: BACKGROUND_MAX_MS },
  ])
  assert.equal(entry(b, 'core').status, 'ok')
  assert.equal(entry(b, 'sub').status, 'run')
  assert.equal(entry(b, 'old').status, 'ok')
  assert.equal(entry(b, 'new').status, 'run')
})

test('a typed skill counts once while the same skill runs', () => {
  const b = run([
    { kind: 'skill', label: 'review' },
    { kind: 'begin', id: 'r', station: 'skills', label: 'deploy' },
    { kind: 'skill', label: 'deploy' },
  ])
  assert.deepEqual(b.counts, { skills: 2 })
  assert.equal(b.entries.length, 2)
  assert.equal(b.entries[0].status, 'ok')
})

test('the board keeps the newest 80 entries and the background tasks still going', () => {
  const ops = [{ kind: 'begin', id: 'bg', station: 'shell', label: 'dev' }, { kind: 'background', id: 'bg', task: 't' }]
  for (let i = 0; i < 100; i++) ops.push({ kind: 'begin', id: `e${i}`, station: 'files', label: 'lee', status: 'ok' })
  const b = run(ops)
  assert.equal(b.entries.length, 81)
  assert.equal(b.entries[0].id, 'bg')
  assert.equal(b.entries[1].id, 'e20')
})

test('a reset starts over, and what does not make sense changes nothing', () => {
  const before = run([{ kind: 'begin', id: 'a', station: 'files', label: 'lee' }])
  assert.deepEqual(run([{ kind: 'reset' }], before), emptyBoard())
  for (const op of [{ kind: 'nope' }, { kind: 'begin', id: 'z', station: 'nowhere', label: 'x' }, { kind: 'begin', station: 'files', label: 'x' }, { kind: 'begin', id: 'a', station: 'files', label: 'again' }, { kind: 'finish', id: 'missing', status: 'ok' }, { kind: 'finish', id: 'a', status: 'maybe' }]) {
    assert.deepEqual(run([op], before), before, JSON.stringify(op))
  }
})

test('the boards follow each session from the hub events, once each', () => {
  const boards = createBoards()
  boards.take([
    { seq: 1, sessionId: 's1', kind: 'begin', id: 'a', station: 'files', label: 'lee', at: 1 },
    { seq: 2, sessionId: 's2', kind: 'begin', id: 'b', station: 'shell', label: 'npm test', at: 2 },
  ])
  boards.take([{ seq: 2, sessionId: 's2', kind: 'begin', id: 'c', station: 'shell', label: 'again', at: 3 }])
  assert.equal(boards.since, 2)
  assert.deepEqual(boards.of('s1').counts, { files: 1 })
  assert.deepEqual(boards.of('s2').counts, { shell: 1 })
  assert.deepEqual(boards.of('s3'), emptyBoard())
  boards.restart()
  assert.equal(boards.since, 0)
  assert.deepEqual(boards.of('s1'), emptyBoard())
})

test('with Narsil drawn over it, the core is left empty: no picture and no name', () => {
  const busy = run([{ kind: 'begin', id: 'a', station: 'shell', label: 'npm test' }])
  const svg = drawMap(busy, 2000, null)
  assert.ok(svg.startsWith('<svg'))
  assert.ok(svg.length <= SVG_LIMIT)
  assert.ok(!svg.includes('<image'))
  assert.ok(!svg.includes('NARSIL'))
})

test('the core breathes, and keeps a pulse that grows with the voice while the window speaks', () => {
  const svg = drawMap(run([]), 2000, null)
  assert.match(svg, /<circle class="core-breath" [^>]*>/)
  assert.equal(svg.match(/<circle class="voice-pulse[ "]/g)?.length, 2)
  assert.ok(svg.includes('.voicing .core-breath{display:none}'))
  assert.ok(svg.includes('var(--voice,0)'))
  assert.ok(svg.includes('@media (prefers-reduced-motion: reduce){.voicing .voice-pulse{transform:none}.voicing .eq{display:none}}'))
})

test('while the window speaks, 48 bars around the core follow the 24 bands of the voice, mirrored left and right', () => {
  const svg = drawMap(run([]), 2000, null)
  const bars = [...svg.matchAll(/<rect class="eq" [^>]*style="transform:scale\(1,calc\(\.06 \+ var\(--b(\d+),0\) \* \.94\)\)"/g)].map(m => Number(m[1]))
  assert.equal(bars.length, 48)
  assert.deepEqual(bars.slice(0, 24), Array.from({ length: 24 }, (_, k) => k))
  assert.deepEqual(bars.slice(24), Array.from({ length: 24 }, (_, k) => 23 - k))
  assert.ok(svg.includes('.eq{display:none}.voicing .eq{display:inline}'))
  assert.ok(svg.includes('.voicing .hud-spin{display:none}'))
})

test('nothing a session sends becomes markup in the drawing', () => {
  const b = run([{ kind: 'begin', id: 'a', station: 'model', label: '<img src=x onerror=alert(1)>', model: '<script>x</script>', step: 1 }])
  const svg = drawMap(b, 2000, null)
  assert.ok(!svg.includes('<img'))
  assert.ok(!svg.includes('<script'))
})
