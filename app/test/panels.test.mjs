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
const { PANELS, createPanels, ideaCounts, runnerName, vulnLine } = await import('../renderer/panels.js')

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

test('the window shows Ideas and Brief on the left, Plan and Warnings on the right, and nothing else', () => {
  assert.deepEqual(PANELS, ['ideas', 'brief', 'plan', 'warnings'])
})

test('a record fills Ideas and Brief, each text as text', () => {
  const { panels, text } = page()
  panels.show(project({ name: '<img src=x onerror=alert(1)>' }))
  assert.equal(text('brief'), '<img src=x onerror=alert(1)>|Problema|No room|Objetivo|A shelf|Restricciones|Cheap')
  assert.equal(text('ideas'), '1 elegida · 1 abierta · 1 descartada|✓|Towers|Anduril|○|Magnets|✗|Glass')
  // The record's plan, next steps, files and concept are no panel's any more; a missing plan warns of nothing.
  assert.equal(text('plan'), 'Sin tareas en esta conversación todavía.')
  assert.equal(text('warnings'), 'Sin avisos.')
  panels.show(project({ plan: [], nextSteps: [] }))
  assert.equal(text('warnings'), 'Sin avisos.')
})

test('a closed project keeps its brief and ideas, marked closed', () => {
  const { panels, text } = page()
  panels.show(project({ isClosed: false }))
  assert.equal(text('brief'), 'Desk Shelf|Problema|No room|Objetivo|A shelf|Restricciones|Cheap')
  panels.show(project({ isClosed: true }))
  assert.equal(text('brief'), 'Desk Shelf|Cerrado|Problema|No room|Objetivo|A shelf|Restricciones|Cheap')
  assert.equal(text('ideas'), '1 elegida · 1 abierta · 1 descartada|✓|Towers|Anduril|○|Magnets|✗|Glass')
})

test('a folder without a project shows how to start one and empty panels', () => {
  const { panels, text } = page()
  panels.show(null)
  assert.equal(text('brief'), 'Sin proyecto en esta carpeta: /idea <nombre> empieza uno.')
  assert.equal(text('ideas'), 'Sin ideas todavía.')
  assert.equal(text('plan'), 'Sin tareas en esta conversación todavía.')
  assert.equal(text('warnings'), 'Sin avisos.')
})

const PROPOSALS = [
  { id: 'i1-1', name: 'Cache the audit', description: 'npm audit runs on every switch.' },
  { id: 'i1-2', name: 'Retry the upload', description: '', project: 'anduril-bot', error: 'Anduril is closed' },
]

test('Ideas lists the proposed ideas with a button to approve and one to discard each, then the tasks in Anduril', () => {
  const { panels, text, slots } = page()
  panels.show(null, { proposals: PROPOSALS, anduril: { tasks: [{ name: 'Fix the header', description: 'On mobile.', status: 'todo' }] } })
  assert.equal(
    text('ideas'),
    'Por aprobar · 2|Cache the audit|npm audit runs on every switch.|✓|✗|Retry the upload|Para anduril-bot|No se guardó: Anduril is closed|✓|✗|En Anduril · 1|Fix the header|On mobile.',
  )
  const approve = find(slots.ideas.content, 'button')
  assert.equal(approve.className, 'approve')
  assert.equal(approve.attributes['data-id'], 'i1-1')
  assert.equal(approve.attributes.title, 'Aprobar: se guarda en Anduril')
})

test("Ideas keeps the project's own ideas, and says when Anduril has no tasks or cannot be read", () => {
  const { panels, text } = page()
  panels.show(project(), { anduril: { tasks: [] } })
  assert.equal(text('ideas'), '1 elegida · 1 abierta · 1 descartada|✓|Towers|Anduril|○|Magnets|✗|Glass|En Anduril · 0|Sin tareas de este proyecto en Anduril.')
  panels.show(null, { anduril: { isDown: true } })
  assert.equal(text('ideas'), 'En Anduril|No pude leer Anduril: ¿está abierto?')
})

test('a new proposal makes Ideas glow, even in a folder without a project', () => {
  const { panels, timers } = page()
  panels.show(null, {})
  panels.show(null, { proposals: PROPOSALS })
  assert.equal(timers.length, 1)
})

const STEPS = [
  { text: 'Actualizar main', status: 'completed', runner: 'main' },
  { text: 'Portar el escáner', status: 'in_progress', runner: 'subagent', by: 'Port narsil-check audit' },
  { text: 'Revisar el PR', status: 'pending', runner: 'session', by: 'review-pr' },
]

test("Plan shows the conversation's steps, their status and who runs each, with or without a project", () => {
  const { panels, text, slots } = page()
  panels.show(null, { steps: STEPS })
  assert.equal(
    text('plan'),
    '1 de 3 hechas|✓|Actualizar main|Principal|▸|Portar el escáner|Subagente: Port narsil-check audit|○|Revisar el PR|Sesión: review-pr',
  )
  assert.equal(slots.plan.content.children[1].tag, 'ol')
  const running = slots.plan.content.children[1].children[1]
  assert.equal(running.className, 'step in_progress')
})

const PRS = [
  { number: 59, title: 'feat: orchestrator', url: 'https://github.com/o/r/pull/59', isDraft: false },
  { number: 60, title: 'wip: map', url: 'https://github.com/o/r/pull/60', isDraft: true },
]

test("Plan with no steps lists the repository's open pull requests, each to open by its address", () => {
  const { panels, text, slots, timers } = page()
  panels.show(null, { prs: PRS, branchPr: 59 })
  assert.equal(
    text('plan'),
    'Sin tareas en esta conversación todavía.|PRs abiertos · 2|#59|feat: orchestrator|esta rama|#60|wip: map|borrador',
  )
  const first = find(slots.plan.content, 'button')
  assert.equal(first.className, 'pr')
  assert.equal(first.attributes.title, 'https://github.com/o/r/pull/59')

  // A new pull request redraws the panel and makes it glow; the same list again does not.
  panels.show(null, { prs: [...PRS, { number: 61, title: 'fix', url: 'https://github.com/o/r/pull/61', isDraft: false }] })
  assert.equal(timers.length, 1)
  const draws = slots.plan.content.draws
  panels.show(null, { prs: [...PRS, { number: 61, title: 'fix', url: 'https://github.com/o/r/pull/61', isDraft: false }] })
  assert.equal(slots.plan.content.draws, draws)
})

test('Plan says when no pull request is open, and steps win over pull requests', () => {
  const { panels, text } = page()
  panels.show(null, { prs: [] })
  assert.equal(text('plan'), 'Sin tareas en esta conversación todavía.|Sin PRs abiertos en este repositorio.')
  panels.show(null, { steps: STEPS, prs: PRS })
  assert.equal(text('plan').startsWith('1 de 3 hechas|'), true)
  assert.equal(text('plan').includes('#59'), false)
  // Unknown (no repository, gh missing): only the empty line, as before.
  panels.show(null, {})
  assert.equal(text('plan'), 'Sin tareas en esta conversación todavía.')
})

test('who runs a step reads as the window says it', () => {
  assert.equal(runnerName({ runner: 'main' }), 'Principal')
  assert.equal(runnerName({ runner: 'session' }), 'Sesión aparte')
  assert.equal(runnerName({ runner: 'subagent' }), 'Subagente')
})

test('only a panel whose part changed is redrawn, and it glows for a moment', () => {
  const { panels, slots, timers } = page()
  panels.show(project(), { steps: STEPS })
  panels.show(project(), { steps: [...STEPS] })
  assert.deepEqual(PANELS.map(name => slots[name].content.draws), PANELS.map(() => 1))
  assert.equal(timers.length, 0)

  panels.show(project(), { steps: [...STEPS.slice(0, 2), { ...STEPS[2], status: 'in_progress' }] })
  assert.equal(slots.plan.content.draws, 2)
  assert.equal(slots.brief.content.draws, 1)
  assert.equal(slots.plan.panel.classes.has('is-fresh'), true)
  assert.deepEqual(timers.map(([, ms]) => ms), [4000])
  timers[0][0]()
  assert.equal(slots.plan.panel.classes.has('is-fresh'), false)
})

test('another session redraws without the glow', () => {
  const { panels, slots, timers } = page()
  panels.show(project(), { steps: STEPS })
  panels.show(project({ name: 'Other' }), { isNewSession: true, steps: STEPS.slice(0, 1) })
  assert.equal(slots.plan.content.draws, 2)
  assert.equal(slots.plan.panel.classes.has('is-fresh'), false)
  assert.equal(timers.length, 0)
})

test('idea counts name only the statuses some idea has', () => {
  assert.equal(ideaCounts([{ status: 'open' }, { status: 'open' }]), '2 abiertas')
  assert.equal(ideaCounts([{ status: 'chosen' }, { status: 'discarded' }, { status: 'discarded' }]), '1 elegida · 2 descartadas')
})

const AUDIT = {
  state: 'done',
  checked: 120,
  findings: [
    {
      name: 'electron',
      ecosystem: 'npm',
      version: '45.6.1',
      isDirect: true,
      vulns: [{ id: 'GHSA-aaaa', aliases: [], summary: 'Heap overflow', severity: 'high', fixed: '45.6.2' }],
    },
    {
      name: 'minimist',
      ecosystem: 'npm',
      version: '1.2.0',
      isDirect: false,
      vulns: [
        { id: 'GHSA-bbbb', aliases: [], summary: 'Prototype pollution', severity: 'critical' },
        { id: 'GHSA-cccc', aliases: [], summary: '', severity: 'unknown', fixed: '1.2.6' },
      ],
    },
  ],
}

test("Warnings shows what needs you, then Claude's warnings, then the repository's vulnerabilities", () => {
  const { panels, text } = page()
  const alerts = ['Freno de gasto: el límite de 5 horas va al 82 %.']
  const notes = ['Falta probar en vivo']
  panels.show(null, { alerts, notes, audit: AUDIT })
  assert.equal(
    text('warnings'),
    [
      ...alerts,
      'Para revisar',
      ...notes,
      'Vulnerabilidades · 3',
      'electron 45.6.1 · GHSA-aaaa · alta: Heap overflow. Se corrige en 45.6.2.',
      'minimist 1.2.0 (indirecta) · GHSA-bbbb · crítica: Prototype pollution. Sin versión que la corrija.',
      'minimist 1.2.0 (indirecta) · GHSA-cccc · sin severidad. Se corrige en 1.2.6.',
    ].join('|'),
  )
})

test('an audit with nothing found adds nothing; one that failed says so; one under way keeps the last drawn', () => {
  const { panels, text, slots } = page()
  panels.show(null, { audit: { state: 'done', findings: [], checked: 40 } })
  assert.equal(text('warnings'), 'Sin avisos.')
  panels.show(null, { audit: { state: 'error', message: 'OSV.dev no respondió' } })
  assert.equal(text('warnings'), 'Vulnerabilidades|No se pudieron revisar: OSV.dev no respondió')
  panels.show(null, { audit: AUDIT })
  const draws = slots.warnings.content.draws
  panels.show(null, { audit: { state: 'scanning' } })
  panels.show(null)
  assert.equal(slots.warnings.content.draws, draws)
  assert.equal(text('warnings').startsWith('Vulnerabilidades · 3'), true)
  // Another session starts without the last one's audit.
  panels.show(null, { isNewSession: true })
  assert.equal(text('warnings'), 'Sin avisos.')
})

test('a vulnerability names its package by its display name when it has one', () => {
  const finding = { name: 'io.ktor:ktor-client', display: 'ktor', version: '2.0.0', isDirect: true, vulns: [] }
  assert.equal(vulnLine(finding, { id: 'X-1', summary: 'Bad', severity: 'low' }), 'ktor 2.0.0 · X-1 · baja: Bad. Sin versión que la corrija.')
})

test('Warnings shows the orchestration warnings with or without a project, and a new one glows', () => {
  const { panels, text, slots } = page()
  const alerts = ['Freno de gasto: el límite de 5 horas va al 82 %.', 'pet espera una decisión.']
  panels.show(project(), { alerts })
  assert.equal(text('warnings'), alerts.join('|'))
  panels.show(null, { alerts })
  assert.equal(text('warnings'), alerts.join('|'))
  panels.show(null, { alerts: [] })
  assert.equal(text('warnings'), 'Sin avisos.')
  panels.show(null, { alerts: ['pet está bloqueada.'] })
  assert.equal(slots.warnings.panel.classes.has('is-fresh'), true)
})

test('a panel that glows is handed to reveal with its content, and not on its first drawing', () => {
  const slots = Object.fromEntries(PANELS.map(name => [name, { content: new Node('div'), panel: new Node('article') }]))
  const revealed = []
  const panels = createPanels(slots, { setTimer: () => {}, reveal: (name, content) => revealed.push([name, content]) })
  panels.show(null, { alerts: ['pet espera una decisión.'] })
  assert.deepEqual(revealed, [])
  panels.show(null, { alerts: ['pet está bloqueada.'] })
  assert.deepEqual(revealed, [['warnings', slots.warnings.content]])
})

test('the same warnings are not drawn again', () => {
  const { panels, slots } = page()
  const alerts = ['pet espera una decisión.']
  panels.show(project(), { alerts, notes: ['x'] })
  const draws = slots.warnings.content.draws
  panels.show(project(), { alerts: [...alerts], notes: ['x'] })
  assert.equal(slots.warnings.content.draws, draws)
})
