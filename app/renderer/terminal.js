// The window's own terminal panel over the map: the top bar's button opens and closes it, and PowerShell keeps running
// while it is closed. It starts in the chosen conversation's folder; «Nueva aquí» starts another there. Ctrl+C copies
// a selection (with none it interrupts), and a key after the shell ended starts a new one. Permission cards and the
// briefing still show over it. Opening it closes the browser, and opening the browser closes it.
import { Terminal } from '../node_modules/@xterm/xterm/lib/xterm.mjs'
import { FitAddon } from '../node_modules/@xterm/addon-fit/lib/addon-fit.mjs'

const THEME = { background: '#0a0e12', foreground: '#d8e1e8', cursor: '#5fd3c6', selectionBackground: '#5fd3c655' }

export function setupTerminal(api, byId, folderOf) {
  const panel = byId('terminal')
  const screen = byId('terminal-screen')
  const folder = byId('terminal-folder')
  const toggle = byId('open-terminal')
  let term
  let fit
  let isRunning = false

  const start = async isRestart => {
    fit.fit()
    const opened = await api.terminal[isRestart ? 'restart' : 'open']({ cwd: folderOf(), cols: term.cols, rows: term.rows }).catch(() => null)
    if (!opened || opened.error) {
      term.write(`\r\n\x1b[31m[No se pudo abrir PowerShell${opened?.error ? `: ${opened.error}` : ''}. Pulsa una tecla para intentarlo de nuevo.]\x1b[0m\r\n`)
      return
    }
    isRunning = true
    folder.textContent = opened.cwd
    folder.title = opened.cwd
  }

  const make = () => {
    term = new Terminal({ fontFamily: 'Consolas, "Cascadia Mono", monospace', fontSize: 13, cursorBlink: true, scrollback: 5000, theme: THEME })
    fit = new FitAddon()
    term.loadAddon(fit)
    term.open(screen)
    term.attachCustomKeyEventHandler(event => {
      if (event.type !== 'keydown' || !event.ctrlKey || event.key.toLowerCase() !== 'c' || !term.hasSelection()) return true
      void api.copy(term.getSelection())
      term.clearSelection()
      return false
    })
    term.onData(data => {
      if (isRunning) void api.terminal.write(data)
      else void start(false)
    })
    term.onResize(({ cols, rows }) => void api.terminal.resize(cols, rows))
    new ResizeObserver(() => {
      if (!panel.hidden) fit.fit()
    }).observe(screen)
  }

  api.terminal.onData(data => term?.write(data))
  api.terminal.onExit(({ exitCode }) => {
    isRunning = false
    term?.write(`\r\n\x1b[2m[PowerShell terminó (${exitCode}). Pulsa una tecla para abrir otra.]\x1b[0m\r\n`)
  })

  const show = async isOpen => {
    panel.hidden = !isOpen
    toggle.classList.toggle('on', isOpen)
    toggle.setAttribute('aria-pressed', String(isOpen))
    if (!isOpen) return
    window.dispatchEvent(new CustomEvent('tool-panel', { detail: 'terminal' }))
    if (term === undefined) make()
    if (!isRunning) await start(false)
    fit.fit()
    term.focus()
  }
  toggle.addEventListener('click', () => void show(panel.hidden))
  byId('terminal-close').addEventListener('click', () => void show(false))
  byId('terminal-here').addEventListener('click', () => {
    term.reset()
    void start(true).then(() => term.focus())
  })
  window.addEventListener('tool-panel', event => {
    if (event.detail !== 'terminal' && !panel.hidden) void show(false)
  })
}
