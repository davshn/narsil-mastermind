// Archivos over the map, as the Claude app's file pane: the files the shown session wrote or sent you, the newest
// first, read again every few seconds while it is open. A click shows a file beside the list (Markdown drawn, text
// as it is, a picture); its buttons show it in its folder, save a copy where you choose, or open it in its own app
// when it is a document or a picture. The main process takes each path again from the session's own list.
// Opening it closes the browser and the terminal, and opening either closes it.
import { MARKDOWN_MAX, markdownElements } from './markdown.js'

const REFRESH_MS = 3000

/** A size in bytes, KB or MB. */
export function sizeText(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** How long ago, in the window's words. */
export function whenText(at, now) {
  const seconds = Math.max(0, Math.round((now - at) / 1000))
  if (seconds < 60) return 'ahora'
  if (seconds < 3600) return `hace ${Math.floor(seconds / 60)} min`
  if (seconds < 86_400) return `hace ${Math.floor(seconds / 3600)} h`
  return `hace ${Math.floor(seconds / 86_400)} d`
}

/** The rows the list draws: name, folder, a detail line, and what a file can do. */
export function fileRows(files, now) {
  if (!Array.isArray(files)) return []
  return files
    .filter(file => file && typeof file.path === 'string' && typeof file.name === 'string')
    .map(file => ({
      path: file.path,
      name: file.name,
      folder: file.folder,
      detail: `${file.via === 'sent' ? 'enviado' : 'escrito'} · ${whenText(file.at, now)} · ${sizeText(file.size)}`,
      kind: file.kind,
      canOpen: file.canOpen === true,
    }))
}

/**
 * Runs `step`, then again every `every` ms while `isOpen()`. Each start is a new round: a step still waiting from an
 * earlier round schedules nothing once it ends, so closing and opening again leaves one loop.
 */
export function createPoller(step, { isOpen, every = REFRESH_MS, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let round = 0
  let timer
  const run = async mine => {
    try {
      await step()
    } catch {
      // A failed read is tried again on the next round.
    }
    if (mine === round && isOpen()) timer = setTimer(() => void run(mine), every)
  }
  return {
    start: () => {
      clearTimer(timer)
      void run(++round)
    },
    stop: () => {
      clearTimer(timer)
      round++
    },
  }
}

/** `timers` ({ setTimer, clearTimer }) stand in for the page's own in a check. */
export function setupFiles(api, byId, sessionOf, timers = {}) {
  const panel = byId('files')
  const toggle = byId('open-files')
  const list = byId('files-list')
  const view = byId('files-view')
  const title = byId('files-title')
  const actions = { reveal: byId('files-reveal'), save: byId('files-save'), open: byId('files-open') }
  const status = byId('files-status')
  let picked
  let drawn = ''
  let session

  const say = text => {
    status.textContent = text
  }

  const empty = text => {
    const p = document.createElement('p')
    p.className = 'empty'
    p.textContent = text
    return p
  }

  const showActions = row => {
    title.textContent = row ? row.name : 'Elige un archivo'
    title.title = row ? row.path : ''
    actions.reveal.disabled = !row
    actions.save.disabled = !row
    actions.open.disabled = !row?.canOpen
    actions.open.title = row && !row.canOpen ? 'Este tipo no se abre fuera de la ventana: puede ser un programa o un script' : 'Abrir con su aplicación'
  }

  const preview = async row => {
    picked = row
    showActions(row)
    say('')
    for (const item of list.children) item.setAttribute('aria-selected', String(item.dataset.path === row.path))
    view.replaceChildren(empty('Cargando…'))
    const shown = await api.files.preview(session, row.path).catch(() => null)
    if (picked !== row) return
    if (!shown) return view.replaceChildren(empty('Este archivo ya no está o no se puede leer.'))
    if (shown.kind === 'image') {
      const img = document.createElement('img')
      img.src = shown.src
      img.alt = row.name
      return view.replaceChildren(img)
    }
    if (shown.kind === 'markdown' && shown.text.length <= MARKDOWN_MAX) {
      const doc = document.createElement('div')
      doc.className = 'files-doc'
      doc.append(...markdownElements(document, shown.text))
      return view.replaceChildren(doc)
    }
    if (shown.kind === 'markdown' || shown.kind === 'text') {
      const pre = document.createElement('pre')
      pre.textContent = shown.text
      return view.replaceChildren(...(shown.isCut ? [empty('Solo se muestra el primer megabyte.')] : []), pre)
    }
    view.replaceChildren(empty(shown.tooBig ? 'La imagen es demasiado grande para verla aquí.' : 'Sin vista previa para este tipo: guárdalo o muéstralo en su carpeta.'))
  }

  const draw = rows => {
    const key = JSON.stringify(rows)
    if (key === drawn) return
    drawn = key
    if (rows.length === 0) {
      list.replaceChildren(empty('Esta conversación no ha escrito ni enviado archivos todavía.'))
      return
    }
    list.replaceChildren(
      ...rows.map(row => {
        const li = document.createElement('li')
        li.dataset.path = row.path
        li.setAttribute('role', 'option')
        li.setAttribute('aria-selected', String(picked?.path === row.path))
        li.title = row.path
        const name = document.createElement('span')
        name.className = 'files-name'
        name.textContent = row.name
        const detail = document.createElement('span')
        detail.className = 'files-detail'
        detail.textContent = `${row.detail} · ${row.folder}`
        li.append(name, detail)
        li.addEventListener('click', () => void preview(row))
        return li
      }),
    )
  }

  const refresh = async () => {
    const now = sessionOf()
    if (now !== session) {
      session = now
      picked = undefined
      drawn = ''
      showActions(undefined)
      view.replaceChildren(empty('Elige un archivo de la lista para verlo.'))
    }
    const rows = session ? fileRows(await api.files.list(session).catch(() => []), Date.now()) : []
    if (!session) {
      drawn = ''
      list.replaceChildren(empty('Elige una conversación.'))
      return
    }
    draw(rows)
    if (picked && !rows.some(row => row.path === picked.path)) {
      picked = undefined
      showActions(undefined)
      view.replaceChildren(empty('Ese archivo ya no está.'))
    }
  }

  const poller = createPoller(refresh, { isOpen: () => !panel.hidden, ...timers })

  const show = isOpen => {
    panel.hidden = !isOpen
    toggle.classList.toggle('on', isOpen)
    toggle.setAttribute('aria-pressed', String(isOpen))
    if (!isOpen) return poller.stop()
    window.dispatchEvent(new CustomEvent('tool-panel', { detail: 'files' }))
    poller.start()
  }

  const act = async (name, done, failed) => {
    if (!picked) return
    const ok = await api.files[name](session, picked.path).catch(() => false)
    say(ok ? done : failed)
  }

  toggle.addEventListener('click', () => show(panel.hidden))
  byId('files-close').addEventListener('click', () => show(false))
  actions.reveal.addEventListener('click', () => void act('reveal', '', 'No se pudo mostrar en su carpeta.'))
  actions.save.addEventListener('click', () => void act('save', 'Copia guardada.', ''))
  actions.open.addEventListener('click', () => void act('open', '', 'No se pudo abrir.'))
  window.addEventListener('tool-panel', event => {
    if (event.detail !== 'files' && !panel.hidden) show(false)
  })
  showActions(undefined)
}
