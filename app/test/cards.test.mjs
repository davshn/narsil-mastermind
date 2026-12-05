// The cards in a minimal DOM: a card is placed once, so the field or button a person is using keeps its focus
// and its click while the page reads the hub every second.
import assert from 'node:assert/strict'
import { test } from 'node:test'

/** Just enough of an element for cards.js; `moves` counts how often it was (re)attached to a parent. */
class Node {
  constructor(tag) {
    this.tag = tag
    this.children = []
    this.parent = null
    this.moves = 0
    this.className = ''
    this.textContent = ''
    this.disabled = false
    this.checked = false
    this.attributes = {}
    this.classList = { add: c => (this.className += ` ${c}`), toggle: () => {} }
  }
  append(...nodes) {
    for (const n of nodes) {
      if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1)
      n.parent = this
      n.moves++
      this.children.push(n)
    }
  }
  remove() {
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1)
    this.parent = null
  }
  setAttribute(name, value) {
    this.attributes[name] = value
  }
  addEventListener(type, listener) {
    ;(this.listeners ??= {})[type] = listener
  }
  click() {
    if (!this.disabled) this.listeners?.click?.()
  }
  querySelectorAll() {
    return []
  }
}

globalThis.document = { createElement: tag => new Node(tag) }
const { createCards } = await import('../renderer/cards.js')

const permission = { id: 'p1', sessionId: 'local_a', kind: 'permission', tool: 'Bash', summary: 'npm test', openedAt: 1000 }
const question = {
  id: 'q1',
  sessionId: 'local_a',
  kind: 'question',
  openedAt: 2000,
  questions: [{ question: 'Uno', header: '', multiSelect: false, options: [{ label: 'Sí', description: '' }] }],
}

test('a card is placed once and stays where it is while the page keeps reading', () => {
  const container = new Node('div')
  const cards = createCards(container, { reply: async () => true, nameOf: () => 'demo' })
  cards.show([permission], 1500)
  cards.show([permission, question], 2500)
  cards.show([permission, question], 3500)
  cards.show([question, permission], 4500)
  assert.deepEqual(container.children.map(c => c.attributes['aria-label'] ?? 'question'), ['Permiso para Bash', 'question'])
  assert.deepEqual(container.children.map(c => c.moves), [1, 1])
})

test('a card whose ask is gone leaves', () => {
  const container = new Node('div')
  const cards = createCards(container, { reply: async () => true, nameOf: () => 'demo' })
  cards.show([permission, question], 2500)
  cards.show([question], 3500)
  assert.equal(container.children.length, 1)
  assert.equal(container.children[0].moves, 1)
})

const buttonsOf = node => node.children.filter(c => c.tag === 'div').flatMap(d => d.children.filter(c => c.tag === 'button'))

const texts = node => [node.textContent, ...node.children.flatMap(texts)]

test('an open-ended question has no countdown and stays answerable', () => {
  const container = new Node('div')
  const cards = createCards(container, { reply: async () => true, nameOf: () => 'demo' })
  cards.show([{ ...question, openEnded: true }], 2000 + 600_000)
  assert.ok(texts(container).includes('sin límite'))
  assert.ok(!texts(container).includes('Respóndelo en Claude'))
  // A question the session waits 30 s for has run out by then.
  const timed = new Node('div')
  createCards(timed, { reply: async () => true, nameOf: () => 'demo' }).show([question], 2000 + 600_000)
  assert.ok(texts(timed).includes('Respóndelo en Claude'))
})

test('a card that ran out of time stays off even when a reply sent just before fails', async () => {
  const container = new Node('div')
  let fail
  const cards = createCards(container, { reply: () => new Promise(resolve => (fail = () => resolve(null))), nameOf: () => 'demo' })
  cards.show([permission], 1500)
  const [allow, deny] = buttonsOf(container.children[0])
  allow.click()
  cards.show([permission], 1000 + 31_000)
  fail()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(allow.disabled, true)
  assert.equal(deny.disabled, true)
})

test('the voice writes on the card it is on, and nowhere else', () => {
  const container = new Node('div')
  const cards = createCards(container, { reply: async () => true, nameOf: () => 'demo' })
  cards.show([permission, question], 3000)
  const voiceOf = card => card.children.find(child => child.className === 'card-voice')
  const [first, second] = container.children
  assert.equal(voiceOf(first).textContent, '')
  cards.note('p1', 'Di «Confirmo» para aprobarlo.')
  assert.equal(voiceOf(first).textContent, 'Di «Confirmo» para aprobarlo.')
  assert.equal(voiceOf(second).textContent, '')
  cards.note('p1', undefined)
  assert.equal(voiceOf(first).textContent, '')
  cards.note('gone', 'Nada.')
  assert.deepEqual(container.children.map(card => voiceOf(card).textContent), ['', ''])
})
