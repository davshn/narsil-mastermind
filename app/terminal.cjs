// The window's own terminal: one PowerShell (node-pty) in the chosen conversation's folder, or your home folder when
// that is not a folder on disk. Keys go to it as typed; its output reaches the page in batches, and its end is said
// once. Opening again keeps the running shell; restarting ends it and starts one in the folder given.
'use strict'

const SHELL = 'powershell.exe'
const SIZE_MAX = 1000

// The window's own secrets and settings stay out of the shell.
const shellEnv = env => Object.fromEntries(Object.entries(env).filter(([key]) => !/^(GEMINI_API_KEY|FISH_API_KEY|MASTERMIND_)/i.test(key)))

const size = n => (Number.isFinite(n) && n >= 1 && n <= SIZE_MAX ? Math.round(n) : undefined)

function createTerminal({ spawn, isFolder, home, send, env = process.env, later = run => setImmediate(run) }) {
  let pty
  let folder
  let pending = ''

  function start({ cwd, cols, rows } = {}) {
    folder = typeof cwd === 'string' && isFolder(cwd) ? cwd : home
    let running
    try {
      running = spawn(SHELL, ['-NoLogo'], { name: 'xterm-256color', cwd: folder, cols: size(cols) ?? 80, rows: size(rows) ?? 24, env: shellEnv(env) })
    } catch (error) {
      return { cwd: folder, error: String(error?.message ?? error) }
    }
    pty = running
    running.onData(data => {
      if (pty !== running) return
      if (pending === '') later(() => {
        if (pty === running && pending !== '') send('terminal:data', pending)
        pending = ''
      })
      pending += data
    })
    running.onExit(({ exitCode }) => {
      if (pty !== running) return
      pty = undefined
      if (pending !== '') send('terminal:data', pending)
      pending = ''
      send('terminal:exit', { exitCode })
    })
    return { cwd: folder, isNew: true }
  }

  function close() {
    const running = pty
    pty = undefined
    pending = ''
    if (running !== undefined) running.kill()
  }

  return {
    open(options) {
      return pty === undefined ? start(options ?? undefined) : { cwd: folder, isNew: false }
    },
    restart(options) {
      close()
      return start(options ?? undefined)
    },
    write(data) {
      if (pty !== undefined && typeof data === 'string') pty.write(data)
    },
    resize(cols, rows) {
      const width = size(cols)
      const height = size(rows)
      if (pty !== undefined && width !== undefined && height !== undefined) pty.resize(width, height)
    },
    close,
  }
}

module.exports = { SHELL, createTerminal }
