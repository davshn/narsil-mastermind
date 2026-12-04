// The project panels in a minimal DOM: each shows its part of the record as text,
// is redrawn only when that part changed, and glows then.
import assert from 'node:assert/strict'
import { test } from 'node:test'

/** Just enough of an element for panels.js. */
class Node {
  constructor(tag) {
    this.tag = tag
    this.children = []
    this.className = ''
    this.textContent = ''
    this.attributes = {}
    this.draws = 0
    const classes = new Set()
    this.classes = classes
    this.classList = { add: c => classes.add(c), remove: c => classes.delete(c) }
  }
  append(...nodes) {
    this.children.push(...nodes)
  }
  replaceChildren(...nodes) {
    this.children = nodes
    this.draws++
  }
  setAttribute(name, value) {
    this.attributes[name] = value
  }
}

globalThis.document = { createElement: tag => new Node(tag) }
const { PANELS, createPanels, ideaCounts, missingToClose } = await import('../renderer/panels.js')

/** The text a node shows, its children's joined by '|'. */
const shown = node => [node.textContent, ...node.children.map(shown)].filter(Boolean).join('|')
const find = (node, tag) => (node.tag === tag ? node : node.children.map(child => find(child, tag)).find(Boolean))

function page() {
  const slots = Object.fromEntries(PANELS.map(name => [name, { content: new Node('div'), panel: new Node('article') }]))
  const timers = []
  const panels = createPanels(slots, { setTimer: (fn, ms) => timers.push([fn, ms]) })
  const text = name => slots[name].content.children.map(shown).join('|')
  return { slots, timers, panels, text }
}

const project = (overrides = {}) => ({
  name: 'Desk Shelf',
  updatedAt: '2026-12-03T10:00:00.000Z',
  brief: { problem: 'No room', goal: 'A shelf', audience: '', constraints: ['Cheap'] },
  plan: ['Measure', 'Draw'],
  ideas: [
    { text: 'Glass', status: 'discarded', isSent: false },
    { text: 'Magnets', status: 'open', isSent: false },
    { text: 'Towers', status: 'chosen', isSent: true },
  ],
  nextSteps: ['Buy plywood'],
  files: [{ path: 'sketch.jpg', note: 'First idea' }],
  concept: { prompt: 'A castle shelf', src: 'data:image/png;base64,AAAA' },
  ...overrides,
})

test('a record fills every panel, each text as text', async () => {
  const { panels, text, slots } = page()
  panels.show(project({ name: '<img src=x onerror=alert(1)>' }))
  assert.equal(text('brief'), '<img src=x onerror=alert(1)>|Problema|No room|Objetivo|A shelf|Restricciones|Cheap')
  assert.equal(text('files'), 'sketch.jpg|First idea')
  assert.equal(text('ideas'), '1 elegida · 1 abierta · 1 descartada|✓|Towers|Anduril|○|Magnets|✗|Glass')
  assert.equal(text('plan'), 'Measure|Draw')
  assert.equal(slots.plan.content.children[0].tag, 'ol')
  assert.equal(text('next'), 'Buy plywood')
  assert.equal(text('warnings'), 'Sin avisos.')
  const image = find(slots.concept.content.children[0], 'img')
  assert.deepEqual(image.attributes, { src: 'data:image/png;base64,AAAA', alt: 'Imagen conceptual: A castle shelf' })
  assert.equal(text('concept'), 'A castle shelf')
})

test('Warnings says what the project still needs before it can close', () => {
  const { panels, text } = page()
  panels.show(project({ plan: [], nextSteps: [] }))
  assert.equal(text('warnings'), 'Faltan el plan y los próximos pasos para cerrar el proyecto.')
  panels.show(project({ nextSteps: [] }))
  assert.equal(text('warnings'), 'Faltan los próximos pasos para cerrar el proyecto.')
  panels.show(project({ plan: [] }))
  assert.equal(text('warnings'), 'Falta el plan para cerrar el proyecto.')
  assert.deepEqual(missingToClose(project({ plan: [] })), ['el plan'])
})

test('a folder without a project shows how to start one and empty panels', () => {
  const { panels, text } = page()
  panels.show(null)
  assert.equal(text('brief'), 'Sin proyecto en esta carpeta: /idea <nombre> empieza uno.')
  assert.equal(text('ideas'), 'Sin ideas todavía.')
  assert.equal(text('concept'), 'Sin imagen conceptual ni diagrama todavía.')
  assert.equal(text('warnings'), 'Sin avisos.')
  assert.equal(text('next'), 'Sin próximos pasos todavía.')
})

test('only a panel whose part changed is redrawn, and it glows for a moment', () => {
  const { panels, slots, timers } = page()
  panels.show(project())
  panels.show(project())
  assert.deepEqual(PANELS.map(name => slots[name].content.draws), PANELS.map(() => 1))
  assert.equal(timers.length, 0)

  panels.show(project({ plan: ['Measure', 'Draw', 'Cut'] }))
  assert.equal(slots.plan.content.draws, 2)
  assert.equal(slots.brief.content.draws, 1)
  assert.equal(slots.plan.panel.classes.has('is-fresh'), true)
  assert.deepEqual(timers.map(([, ms]) => ms), [4000])
  timers[0][0]()
  assert.equal(slots.plan.panel.classes.has('is-fresh'), false)
})

test('another session redraws without the glow', () => {
  const { panels, slots, timers } = page()
  panels.show(project())
  panels.show(project({ name: 'Other', plan: ['One'] }), { isNewSession: true })
  assert.equal(slots.plan.content.draws, 2)
  assert.equal(slots.plan.panel.classes.has('is-fresh'), false)
  assert.equal(timers.length, 0)
})

test('a picture left out keeps the one drawn, and one that cannot be shown says so', () => {
  const { panels, slots, text } = page()
  panels.show(project())
  panels.show(project({ concept: { prompt: 'A castle shelf', src: undefined } }))
  assert.equal(slots.concept.content.draws, 1)
  panels.show(project({ concept: { prompt: 'A castle shelf', src: 'data:image/png;base64,BBBB' } }))
  assert.equal(find(slots.concept.content.children[0], 'img').attributes.src, 'data:image/png;base64,BBBB')
  panels.show(project({ concept: { prompt: 'A castle shelf', src: null } }))
  assert.equal(text('concept'), 'La imagen conceptual no se puede mostrar.|A castle shelf')
})

test('idea counts name only the statuses some idea has', () => {
  assert.equal(ideaCounts([{ status: 'open' }, { status: 'open' }]), '2 abiertas')
  assert.equal(ideaCounts([{ status: 'chosen' }, { status: 'discarded' }, { status: 'discarded' }]), '1 elegida · 2 descartadas')
})

test('Warnings shows the orchestration warnings beside what the project needs, with or without a project', () => {
  const { panels, text, slots } = page()
  const alerts = ['Freno de gasto: el límite de 5 horas va al 82 %.', 'pet espera una decisión.']

  panels.show(project({ plan: [] }), { alerts })
  assert.equal(text('warnings'), ['Falta el plan para cerrar el proyecto.', ...alerts].join('|'))

  panels.show(null, { alerts })
  assert.equal(text('warnings'), alerts.join('|'))
  panels.show(null, { alerts: [] })
  assert.equal(text('warnings'), 'Sin avisos.')

  // A new warning glows, with or without a project.
  panels.show(null, { alerts: ['pet está bloqueada.'] })
  assert.equal(slots.warnings.panel.classes.has('is-fresh'), true)
})

test('the same warnings are not drawn again', () => {
  const { panels, slots } = page()
  const alerts = ['pet espera una decisión.']
  panels.show(project(), { alerts })
  const draws = slots.warnings.content.draws
  panels.show(project(), { alerts: [...alerts] })
  assert.equal(slots.warnings.content.draws, draws)
})