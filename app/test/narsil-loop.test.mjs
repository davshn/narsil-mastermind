// Narsil's sharp loops: the frame every pose shares, the prompts Flow gets, and the loops' sizes the port reads.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { ROOM, frameFor, promptFor, webpSize } from '../../tools/narsil-loop.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

test('every pose gets the same frame around her picture, room above and a little below, even-sized', () => {
  const first = { x0: 116, x1: 603, y0: 244, y1: 1037 }
  const frame = frameFor(first, 720, 1280)
  const tall = first.y1 - first.y0
  assert.equal(frame.y, Math.round(first.y0 - tall * ROOM.top))
  assert.ok(Math.abs(frame.y + frame.h - (first.y1 + tall * ROOM.bottom)) <= 2)
  assert.ok(Math.abs(frame.x + frame.w / 2 - (first.x0 + first.x1) / 2) <= 2)
  assert.equal(frame.w % 2, 0)
  assert.equal(frame.h % 2, 0)
  assert.deepEqual(frameFor({ ...first, x0: 90, x1: 629 }, 720, 1280).y, frame.y)
})

test('the frame stays inside the video', () => {
  const frame = frameFor({ x0: 0, x1: 700, y0: 20, y1: 1270 }, 720, 1280)
  assert.ok(frame.x >= 0 && frame.y >= 0)
  assert.ok(frame.x + frame.w <= 720 && frame.y + frame.h <= 1280)
})

test("each pose's prompt asks for its own motion, silent, closed as a loop, and never under the water", () => {
  for (const pose of ['hola', 'trabajando', 'necesita', 'parada', 'terminado', 'error']) {
    const prompt = promptFor(pose)
    assert.match(prompt, /SILENT 8 second video/)
    assert.match(prompt, /last frame must match the first frame/)
    assert.match(prompt, /never dives/)
    assert.match(prompt, /#00FF00/)
  }
  assert.match(promptFor('parada'), /eyes stay CLOSED/)
  assert.notEqual(promptFor('hola'), promptFor('error'))
})

test("a loop's size comes from its WebP header, and anything else is refused", () => {
  const loop = fs.readFileSync(path.join(here, '..', 'renderer', 'narsil', 'etapa1', 'hola-oscuro.webp'))
  const { width, height } = webpSize(loop)
  assert.ok(width > 0 && height > 0)
  const header = Buffer.alloc(30)
  header.write('RIFF', 0, 'ascii')
  header.write('WEBPVP8X', 8, 'ascii')
  header.writeUIntLE(199, 24, 3)
  header.writeUIntLE(279, 27, 3)
  assert.deepEqual(webpSize(header), { width: 200, height: 280 })
  assert.throws(() => webpSize(Buffer.from('not a webp at all, no header')), /not an extended WebP/)
})
