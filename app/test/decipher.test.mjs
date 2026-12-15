// Text that deciphers: signs at random turn into the real letters from left to right, and the text always ends as it was.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { scrambled, createDecipher, DECIPHER_MS, MAX_LENGTH } from '../renderer/decipher.js'

const sign = () => '#'

test('a scrambled frame keeps the length, the spaces and the punctuation', () => {
  assert.equal(scrambled('Hub conectado · 2', 0, sign), '### ######### · #')
})

test('a scrambled frame reveals the letters from left to right as it progresses', () => {
  assert.equal(scrambled('Plan', 0.5, sign), 'Pl##')
  assert.equal(scrambled('Plan', 1, sign), 'Plan')
  assert.equal(scrambled('Plan', 2, sign), 'Plan')
})

test('a scrambled frame counts letters with accents as one', () => {
  assert.equal(scrambled('sesión', 0, sign), '######')
})

/** An element that records its attributes, with text nodes, and a clock whose frames run by hand. */
function setup({ isReduced = false } = {}) {
  let time = 0
  const frames = new Map()
  let next = 0
  const clock = {
    frame: callback => (frames.set(++next, callback), next),
    cancel: id => frames.delete(id),
    now: () => time,
    tick(ms) {
      time += ms
      const due = [...frames.values()]
      frames.clear()
      for (const callback of due) callback()
    },
    get pending() {
      return frames.size
    },
  }
  const element = {
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = value
    },
    removeAttribute(name) {
      delete this.attributes[name]
    },
  }
  const decipher = createDecipher({ ...clock, random: () => 0, isReduced: () => isReduced })
  return { clock, element, decipher }
}

test('deciphering scrambles the text, marks it busy, and ends on the exact text', () => {
  const { clock, element, decipher } = setup()
  const nodes = [{ data: 'Warnings' }, { data: ' 2 avisos' }]
  decipher(element, nodes)
  assert.equal(element.attributes['aria-busy'], 'true')
  assert.notEqual(nodes[0].data, 'Warnings')
  assert.equal(nodes[0].data.length, 'Warnings'.length)
  clock.tick(DECIPHER_MS / 2)
  assert.match(nodes[0].data, /^Warn/)
  clock.tick(DECIPHER_MS)
  assert.deepEqual(nodes.map(node => node.data), ['Warnings', ' 2 avisos'])
  assert.equal(element.attributes['aria-busy'], undefined)
  assert.equal(clock.pending, 0)
})

test('deciphering again stops the earlier run and leaves its text as it was', () => {
  const { clock, element, decipher } = setup()
  const first = [{ data: 'El hub no responde' }]
  decipher(element, first)
  const second = [{ data: 'Hub conectado' }]
  decipher(element, second)
  assert.equal(first[0].data, 'El hub no responde')
  clock.tick(DECIPHER_MS)
  assert.equal(first[0].data, 'El hub no responde')
  assert.equal(second[0].data, 'Hub conectado')
  assert.equal(clock.pending, 0)
})

test('with less motion asked, or a text too long, nothing changes', () => {
  const reduced = setup({ isReduced: true })
  const short = [{ data: 'Brief' }]
  reduced.decipher(reduced.element, short)
  assert.equal(short[0].data, 'Brief')
  assert.equal(reduced.clock.pending, 0)
  const plain = setup()
  const long = [{ data: 'x'.repeat(MAX_LENGTH + 1) }]
  plain.decipher(plain.element, long)
  assert.equal(long[0].data, 'x'.repeat(MAX_LENGTH + 1))
  assert.equal(plain.clock.pending, 0)
  assert.equal(plain.element.attributes['aria-busy'], undefined)
})
