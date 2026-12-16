// The panels around the map: Ideas, the ideas the shown conversation proposed for you to approve or discard, the
// project's own ideas from its record (ported from narsil-idea's browser dashboard) and its tasks in Anduril; Brief,
// from the record; Plan, the shown conversation's task list as it keeps it, with who runs each
// step, or with no steps the repository's open pull requests, each opened in the browser by a click; and Warnings, what needs you across sessions, what Claude flagged in its task and the repository's known
// vulnerabilities. Every text goes in as text. A panel is redrawn only when what it shows changed, and then glows
// for a moment, so a change is easy to spot and a scroll is not lost.

export const PANELS = ['ideas', 'brief', 'plan', 'warnings']

const EMPTY = {
  brief: 'Sin brief todavía.',
  ideas: 'Sin ideas todavía.',
  plan: 'Sin tareas en esta conversación todavía.',
  warnings: 'Sin avisos.',
}
const NO_TASKS = 'Sin tareas de este proyecto en Anduril.'
const ANDURIL_DOWN = 'No pude leer Anduril: ¿está abierto?'
const NO_PRS = 'Sin PRs abiertos en este repositorio.'
const NO_PROJECT = 'Sin proyecto en esta carpeta: /idea <nombre> empieza uno.'
const ORDER = { chosen: 0, open: 1, discarded: 2 }
const MARK = { chosen: '✓', open: '○', discarded: '✗' }
const STEP_MARK = { completed: '✓', in_progress: '▸', pending: '○' }
const SEVERITY = { critical: 'crítica', high: 'alta', moderate: 'moderada', low: 'baja', unknown: 'sin severidad' }
const FRESH_MS = 4000

/** "2 elegidas · 1 abierta · 1 descartada", leaving out the statuses no idea has. */
export function ideaCounts(ideas) {
  const words = { chosen: ['elegida', 'elegidas'], open: ['abierta', 'abiertas'], discarded: ['descartada', 'descartadas'] }
  return Object.keys(ORDER)
    .map(status => [status, ideas.filter(idea => idea.status === status).length])
    .filter(([, count]) => count > 0)
    .map(([status, count]) => `${count} ${words[status][count === 1 ? 0 : 1]}`)
    .join(' · ')
}

/** Who runs a step, in the window's words: the main conversation, a session started from it, or a subagent. */
export function runnerName(step) {
  if (step.runner === 'session') return step.by ? `Sesión: ${step.by}` : 'Sesión aparte'
  if (step.runner === 'subagent') return step.by ? `Subagente: ${step.by}` : 'Subagente'
  return 'Principal'
}

/** "3 de 5 hechas", over a conversation's steps. */
export function stepCounts(steps) {
  return `${steps.filter(step => step.status === 'completed').length} de ${steps.length} hechas`
}

/** How many advisories the findings hold, each counted once. */
export const vulnCount = findings => findings.reduce((sum, finding) => sum + finding.vulns.length, 0)

/** One advisory of a package, as Warnings lists it. */
export function vulnLine(finding, vuln) {
  const where = `${finding.display ?? finding.name} ${finding.version}${finding.isDirect ? '' : ' (indirecta)'}`
  const fix = vuln.fixed ? `Se corrige en ${vuln.fixed}.` : 'Sin versión que la corrija.'
  const summary = vuln.summary ? `: ${vuln.summary}${/[.!?]$/.test(vuln.summary) ? '' : '.'}` : '.'
  return `${where} · ${vuln.id} · ${SEVERITY[vuln.severity] ?? SEVERITY.unknown}${summary} ${fix}`
}

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

const empty = text => el('p', 'empty', text)

function list(tag, className, items) {
  const node = el(tag, className)
  for (const item of items) node.append(el('li', '', item))
  return node
}

// The open pull requests, each a button whose title is its address: unknown draws nothing, none says so.
function pullRequests(prs, branchPr) {
  if (!Array.isArray(prs)) return []
  if (prs.length === 0) return [empty(NO_PRS)]
  const node = el('ul', 'prs')
  for (const pr of prs) {
    const button = el('button', 'pr')
    button.setAttribute('type', 'button')
    button.setAttribute('title', pr.url)
    button.append(el('span', 'number', `#${pr.number}`), el('span', 'text', pr.title))
    if (pr.number === branchPr) button.append(el('span', 'badge', 'esta rama'))
    if (pr.isDraft) button.append(el('span', 'badge draft', 'borrador'))
    const item = el('li')
    item.append(button)
    node.append(item)
  }
  return [el('h3', '', `PRs abiertos · ${prs.length}`), node]
}

// The ideas waiting for you, each with a button to approve it (it goes to Anduril) and one to discard it.
function proposed(proposals) {
  if (!Array.isArray(proposals) || proposals.length === 0) return []
  const node = el('ul', 'proposals')
  for (const idea of proposals) {
    const item = el('li', 'proposal')
    const words = el('div', 'words')
    words.append(el('span', 'name', idea.name))
    if (idea.project) words.append(el('span', 'project', `Para ${idea.project}`))
    if (idea.description) words.append(el('span', 'description', idea.description))
    if (idea.error) words.append(el('span', 'error', `No se guardó: ${idea.error}`))
    item.append(words, decision('approve', '✓', 'Aprobar: se guarda en Anduril', idea.id), decision('discard', '✗', 'Descartar', idea.id))
    node.append(item)
  }
  return [el('h3', '', `Por aprobar · ${proposals.length}`), node]
}

function decision(className, mark, title, id) {
  const button = el('button', className, mark)
  button.setAttribute('type', 'button')
  button.setAttribute('title', title)
  button.setAttribute('aria-label', title)
  button.setAttribute('data-id', id)
  return button
}

// The project's own ideas, from the record idea mode keeps.
function recorded(project) {
  if (!project?.ideas.length) return []
  const node = el('ul', 'ideas')
  for (const idea of [...project.ideas].sort((a, b) => ORDER[a.status] - ORDER[b.status])) {
    const item = el('li', `idea ${idea.status}`)
    item.append(el('span', 'mark', MARK[idea.status]), el('span', 'text', idea.text))
    if (idea.isSent) item.append(el('span', 'badge', 'Anduril'))
    node.append(item)
  }
  return [el('p', 'counts', ideaCounts(project.ideas)), node]
}

// The project's open tasks in Anduril: unknown draws nothing.
function inAnduril(anduril) {
  if (anduril?.isDown) return [el('h3', '', 'En Anduril'), empty(ANDURIL_DOWN)]
  if (!Array.isArray(anduril?.tasks)) return []
  if (anduril.tasks.length === 0) return [el('h3', '', 'En Anduril · 0'), empty(NO_TASKS)]
  const node = el('ul', 'tasks')
  for (const task of anduril.tasks) {
    const item = el('li', 'task')
    item.append(el('span', 'name', task.name))
    if (task.description) item.append(el('span', 'description', task.description))
    node.append(item)
  }
  return [el('h3', '', `En Anduril · ${anduril.tasks.length}`), node]
}

// One drawing per panel, from what show() was given.
const DRAW = {
  ideas({ project, proposals, anduril }) {
    const nodes = [...proposed(proposals), ...recorded(project), ...inAnduril(anduril)]
    return nodes.length > 0 ? nodes : [empty(EMPTY.ideas)]
  },
  brief({ project }) {
    if (!project) return [empty(NO_PROJECT)]
    const head = el('p', 'project-name', project.name)
    if (project.isClosed) head.append(el('span', 'badge', 'Cerrado'))
    const brief = project.brief
    if (!brief) return [head, empty(EMPTY.brief)]
    const terms = el('dl', 'brief')
    for (const [label, value] of [['Problema', brief.problem], ['Objetivo', brief.goal], ['Público', brief.audience]]) {
      if (value) terms.append(el('dt', '', label), el('dd', '', value))
    }
    if (brief.constraints.length > 0) {
      const dd = el('dd')
      dd.append(list('ul', '', brief.constraints))
      terms.append(el('dt', '', 'Restricciones'), dd)
    }
    return [head, terms]
  },
  plan({ steps, prs, branchPr }) {
    if (steps.length === 0) return [empty(EMPTY.plan), ...pullRequests(prs, branchPr)]
    const node = el('ol', 'steps')
    for (const step of steps) {
      const item = el('li', `step ${step.status}`)
      item.append(el('span', 'mark', STEP_MARK[step.status] ?? STEP_MARK.pending), el('span', 'text', step.text), el('span', `runner ${step.runner}`, runnerName(step)))
      node.append(item)
    }
    return [el('p', 'counts', stepCounts(steps)), node]
  },
  warnings({ alerts, notes, audit }) {
    const nodes = []
    if (alerts.length > 0) nodes.push(list('ul', 'warnings', alerts))
    if (notes.length > 0) nodes.push(el('h3', '', 'Para revisar'), list('ul', 'notes', notes))
    if (audit?.state === 'error') nodes.push(el('h3', '', 'Vulnerabilidades'), el('p', 'note', `No se pudieron revisar: ${audit.message}`))
    if (audit?.state === 'done' && audit.findings.length > 0) {
      const lines = audit.findings.flatMap(finding => finding.vulns.map(vuln => vulnLine(finding, vuln)))
      nodes.push(el('h3', '', `Vulnerabilidades · ${vulnCount(audit.findings)}`), list('ul', 'vulns', lines))
    }
    return nodes.length > 0 ? nodes : [empty(EMPTY.warnings)]
  },
}

// What each panel shows, as a key: the panel is redrawn only when it changed. The audit counts by its findings
// (a scan under way keeps the last one drawn).
const PART = {
  ideas: ({ project, proposals, anduril }) => [project?.ideas ?? null, proposals ?? null, anduril ?? null],
  brief: ({ project }) => project && [project.name, project.isClosed, project.brief],
  plan: ({ steps, prs, branchPr }) => (steps.length > 0 ? steps : [prs ?? null, branchPr ?? null]),
  warnings: ({ alerts, notes, audit }) => [alerts, notes, audit?.state === 'done' ? audit.findings : audit?.state === 'error' ? audit.message : null],
}

/**
 * The panels, each `slots[name] = { content, panel }`: the element whose children it replaces and the panel that
 * glows. `show(project, { isNewSession, alerts, steps, prs, branchPr, proposals, anduril, notes, audit })` draws a record (null: the folder
 * has none), the shown conversation's steps (or its repository's open pull requests, the branch's own marked) and Claude's warnings, the orchestration's warnings, and the repository's audit
 * (`{ state: 'done', findings }`, `{ state: 'error', message }`, or anything else to keep the last one drawn).
 * `reveal(name, content)` is called for each panel as it glows.
 */
export function createPanels(slots, { setTimer = setTimeout, reveal = () => {} } = {}) {
  const drawn = new Map()
  let audit

  function show(project, { isNewSession = false, alerts = [], steps = [], prs, branchPr, proposals, anduril, notes = [], audit: next } = {}) {
    if (isNewSession) audit = undefined
    if (next?.state === 'done' || next?.state === 'error') audit = next
    const view = { project, alerts, steps, prs, branchPr, proposals, anduril, notes, audit }
    for (const name of PANELS) {
      const slot = slots[name]
      if (!slot) continue
      const key = JSON.stringify(PART[name](view) ?? null)
      if (drawn.get(name) === key) continue
      const isFirst = !drawn.has(name)
      drawn.set(name, key)
      slot.content.replaceChildren(...DRAW[name](view))
      // Ideas, Plan and Warnings hold the conversation's own, so they glow even where the folder has no project.
      if (isFirst || isNewSession || (!project && name === 'brief')) continue
      slot.panel.classList.add('is-fresh')
      setTimer(() => slot.panel.classList.remove('is-fresh'), FRESH_MS)
      reveal(name, slot.content)
    }
  }

  return { show }
}
