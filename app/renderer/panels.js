// The project panels around the map: Brief, Files, Ideas, Concepto, Plan,
// Warnings and Next steps, drawn from the record of the shown session's folder
// (ported from narsil-idea's browser dashboard). Every text goes in as text.
// A panel is redrawn only when its part of the record changed, and then glows
// for a moment, so a saved change is easy to spot and a scroll is not lost.

export const PANELS = ['brief', 'files', 'ideas', 'concept', 'plan', 'warnings', 'next']

const EMPTY = {
  brief: 'Sin brief todavía.',
  files: 'Sin archivos todavía.',
  ideas: 'Sin ideas todavía.',
  concept: 'Sin imagen conceptual ni diagrama todavía.',
  plan: 'Sin plan todavía.',
  warnings: 'Sin avisos.',
  next: 'Sin próximos pasos todavía.',
}
const NO_PROJECT = 'Sin proyecto en esta carpeta: /idea <nombre> empieza uno.'
const ORDER = { chosen: 0, open: 1, discarded: 2 }
const MARK = { chosen: '✓', open: '○', discarded: '✗' }
const FRESH_MS = 4000

/** What the project still needs before /idea cerrar closes it, in the window's words. */
export function missingToClose(project) {
  return [...(project.plan.length === 0 ? ['el plan'] : []), ...(project.nextSteps.length === 0 ? ['los próximos pasos'] : [])]
}

/** "2 elegidas · 1 abierta · 1 descartada", leaving out the statuses no idea has. */
export function ideaCounts(ideas) {
  const words = { chosen: ['elegida', 'elegidas'], open: ['abierta', 'abiertas'], discarded: ['descartada', 'descartadas'] }
  return Object.keys(ORDER)
    .map(status => [status, ideas.filter(idea => idea.status === status).length])
    .filter(([, count]) => count > 0)
    .map(([status, count]) => `${count} ${words[status][count === 1 ? 0 : 1]}`)
    .join(' · ')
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

// One drawing per panel: the part of the record it shows (compared to know whether to redraw) and its nodes.
const DRAW = {
  brief(project) {
    if (!project) return [empty(NO_PROJECT)]
    const head = el('p', 'project-name', project.name)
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
  files(project) {
    if (!project?.files.length) return [empty(EMPTY.files)]
    const node = el('ul', 'files')
    for (const file of project.files) {
      const item = el('li')
      item.append(el('code', '', file.path))
      if (file.note) item.append(el('span', 'note', file.note))
      node.append(item)
    }
    return [node]
  },
  ideas(project) {
    if (!project?.ideas.length) return [empty(EMPTY.ideas)]
    const node = el('ul', 'ideas')
    for (const idea of [...project.ideas].sort((a, b) => ORDER[a.status] - ORDER[b.status])) {
      const item = el('li', `idea ${idea.status}`)
      item.append(el('span', 'mark', MARK[idea.status]), el('span', 'text', idea.text))
      if (idea.isSent) item.append(el('span', 'badge', 'Anduril'))
      node.append(item)
    }
    return [el('p', 'counts', ideaCounts(project.ideas)), node]
  },
  concept(project, src) {
    const concept = project?.concept
    if (!concept) return [empty(EMPTY.concept)]
    const figure = el('figure', 'concept')
    if (src) {
      const image = el('img')
      image.setAttribute('src', src)
      image.setAttribute('alt', `Imagen conceptual: ${concept.prompt}`)
      figure.append(image)
    } else {
      figure.append(empty('La imagen conceptual no se puede mostrar.'))
    }
    if (concept.prompt) {
      // Cut to three lines on the panel; the whole prompt shows on hover.
      const caption = el('figcaption', '', concept.prompt)
      caption.setAttribute('title', concept.prompt)
      figure.append(caption)
    }
    return [figure]
  },
  plan(project) {
    return project?.plan.length ? [list('ol', 'plan', project.plan)] : [empty(EMPTY.plan)]
  },
  warnings(project, _, alerts) {
    const missing = project ? missingToClose(project) : []
    const verb = missing.length === 1 && missing[0] === 'el plan' ? 'Falta' : 'Faltan'
    const lines = [...(missing.length > 0 ? [`${verb} ${missing.join(' y ')} para cerrar el proyecto.`] : []), ...alerts]
    return lines.length > 0 ? [list('ul', 'warnings', lines)] : [empty(EMPTY.warnings)]
  },
  next(project) {
    return project?.nextSteps.length ? [list('ul', 'next', project.nextSteps)] : [empty(EMPTY.next)]
  },
}

// The part of the record each panel shows, as a key; the picture counts by its prompt and which picture it is
// (a number that grows when the data changes: the data itself can be megabytes).
const PART = {
  brief: p => p && [p.name, p.brief],
  files: p => p?.files,
  ideas: p => p?.ideas,
  concept: (p, _, picture) => p?.concept && [p.concept.prompt, picture],
  plan: p => p?.plan,
  warnings: (p, _, __, alerts) => [p && missingToClose(p), alerts],
  next: p => p?.nextSteps,
}

/**
 * The panels, each `slots[name] = { content, panel }`: the element whose children it replaces and the panel
 * that glows. `show(project, { isNewSession, alerts })` draws a record (null: the folder has none) and the
 * orchestration's warnings, shown in Warnings after what the project needs; a picture whose `src` is
 * undefined keeps the one drawn.
 */
export function createPanels(slots, { setTimer = setTimeout } = {}) {
  const drawn = new Map()
  let src = null
  let picture = 0

  function setSrc(next) {
    if (next === src) return
    src = next
    picture++
  }

  function show(project, { isNewSession = false, alerts = [] } = {}) {
    if (isNewSession) setSrc(null)
    const concept = project?.concept
    if (!concept) setSrc(null)
    else if (concept.src !== undefined) setSrc(concept.src)
    for (const name of PANELS) {
      const slot = slots[name]
      if (!slot) continue
      const key = JSON.stringify(PART[name](project, src, picture, alerts) ?? null)
      if (drawn.get(name) === key) continue
      const isFirst = !drawn.has(name)
      drawn.set(name, key)
      slot.content.replaceChildren(...DRAW[name](project, src, alerts))
      // Warnings is about every session, so it glows even where the folder has no project.
      if (isFirst || isNewSession || (!project && name !== 'warnings')) continue
      slot.panel.classList.add('is-fresh')
      setTimer(() => slot.panel.classList.remove('is-fresh'), FRESH_MS)
    }
  }

  return { show }
}
