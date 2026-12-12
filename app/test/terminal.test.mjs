// The window's own terminal: one PowerShell in the chosen conversation's folder, its output sent to the page.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import terminalModule from '../terminal.cjs'

const { SHELL, createTerminal } = terminalModule

function setup({ folders = ['E:\\Proyectos\\landing'] } = {}) {
  const spawned = []
  const sent = []
  const pending = []
  const terminal = createTerminal({
    spawn: (file, args, options) => {
      const pty = { file, args, options, written: [], resized: [], killed: 0, listeners: {} }
      pty.onData = listener => (pty.listeners.data = listener)
      pty.onExit = listener => (pty.listeners.exit = listener)
      pty.write = data => pty.written.push(data)
      pty.resize = (cols, rows) => pty.resized.push([cols, rows])
      pty.kill = () => (pty.killed += 1)
      spawned.push(pty)
      return pty
    },
    isFolder: folder => folders.includes(folder),
    home: 'C:\\Users\\me',
    env: { PATH: 'C:\\Windows', GEMINI_API_KEY: 'secret', FISH_API_KEY: 'secret', MASTERMIND_TOKEN: 'token', Mastermind_State_Dir: 'x' },
    send: (channel, payload) => sent.push([channel, payload]),
    later: run => pending.push(run),
  })
  const flush = () => pending.splice(0).forEach(run => run())
  return { terminal, spawned, sent, flush }
}

test('opening starts PowerShell in the folder, at the panel size, and opening again keeps it', () => {
  const { terminal, spawned } = setup()
  assert.deepEqual(terminal.open({ cwd: 'E:\\Proyectos\\landing', cols: 120, rows: 30 }), { cwd: 'E:\\Proyectos\\landing', isNew: true })
  assert.deepEqual(terminal.open({ cwd: 'E:\\Proyectos\\landing', cols: 120, rows: 30 }), { cwd: 'E:\\Proyectos\\landing', isNew: false })
  assert.equal(spawned.length, 1)
  assert.equal(spawned[0].file, SHELL)
  assert.deepEqual(spawned[0].args, ['-NoLogo'])
  assert.equal(spawned[0].options.cwd, 'E:\\Proyectos\\landing')
  assert.equal(spawned[0].options.cols, 120)
  assert.equal(spawned[0].options.rows, 30)
  assert.equal(spawned[0].options.name, 'xterm-256color')
  assert.deepEqual(spawned[0].options.env, { PATH: 'C:\\Windows' })
})

test('opening with no options, or null, starts in your home folder at the usual size', () => {
  const { terminal, spawned } = setup()
  terminal.open(null)
  terminal.restart(null)
  terminal.close()
  terminal.open()
  assert.deepEqual(spawned.map(p => [p.options.cwd, p.options.cols, p.options.rows]), [['C:\\Users\\me', 80, 24], ['C:\\Users\\me', 80, 24], ['C:\\Users\\me', 80, 24]])
})

test('a folder that is not one on disk, or none, opens in your home folder', () => {
  const { terminal, spawned } = setup()
  assert.equal(terminal.open({ cwd: 'E:\\nope', cols: 80, rows: 24 }).cwd, 'C:\\Users\\me')
  terminal.close()
  assert.equal(terminal.open({ cols: 80, rows: 24 }).cwd, 'C:\\Users\\me')
  assert.deepEqual(spawned.map(p => p.options.cwd), ['C:\\Users\\me', 'C:\\Users\\me'])
})

test('restarting in another folder ends the running one first', () => {
  const { terminal, spawned } = setup({ folders: ['E:\\a', 'E:\\b'] })
  terminal.open({ cwd: 'E:\\a', cols: 80, rows: 24 })
  assert.deepEqual(terminal.restart({ cwd: 'E:\\b', cols: 80, rows: 24 }), { cwd: 'E:\\b', isNew: true })
  assert.equal(spawned[0].killed, 1)
  assert.equal(spawned[1].options.cwd, 'E:\\b')
})

test('keys go to the shell; a resize is kept to sane whole sizes', () => {
  const { terminal, spawned } = setup()
  terminal.write('dir\r')
  terminal.open({ cwd: 'E:\\Proyectos\\landing', cols: 80, rows: 24 })
  terminal.write('dir\r')
  terminal.write(42)
  terminal.resize(100.7, 40.2)
  terminal.resize(0, 10)
  terminal.resize('x', 10)
  terminal.resize(5000, 10)
  assert.deepEqual(spawned[0].written, ['dir\r'])
  assert.deepEqual(spawned[0].resized, [[101, 40]])
})

test('the output reaches the page in batches, and the end of the shell is said once', () => {
  const { terminal, spawned, sent, flush } = setup()
  terminal.open({ cwd: 'E:\\Proyectos\\landing', cols: 80, rows: 24 })
  spawned[0].listeners.data('PS E:\\')
  spawned[0].listeners.data('> ')
  assert.deepEqual(sent, [])
  flush()
  assert.deepEqual(sent, [['terminal:data', 'PS E:\\> ']])
  spawned[0].listeners.exit({ exitCode: 0 })
  assert.deepEqual(sent.at(-1), ['terminal:exit', { exitCode: 0 }])
  assert.equal(terminal.open({ cwd: 'E:\\Proyectos\\landing', cols: 80, rows: 24 }).isNew, true)
  assert.equal(spawned.length, 2)
})

test('the last output before the shell ends reaches the page before its end', () => {
  const { terminal, spawned, sent, flush } = setup()
  terminal.open({ cwd: 'E:\\Proyectos\\landing', cols: 80, rows: 24 })
  spawned[0].listeners.data('bye')
  spawned[0].listeners.exit({ exitCode: 0 })
  flush()
  assert.deepEqual(sent, [['terminal:data', 'bye'], ['terminal:exit', { exitCode: 0 }]])
})

test('a shell that cannot start says why, and the next open tries again', () => {
  let isBroken = true
  const terminal = terminalModule.createTerminal({
    spawn: () => {
      if (isBroken) throw new Error('powershell.exe not found')
      return { onData: () => {}, onExit: () => {}, kill: () => {} }
    },
    isFolder: () => true,
    home: 'C:\\Users\\me',
    send: () => {},
    env: {},
  })
  assert.deepEqual(terminal.open({ cwd: 'E:\\a', cols: 80, rows: 24 }), { cwd: 'E:\\a', error: 'powershell.exe not found' })
  isBroken = false
  assert.deepEqual(terminal.open({ cwd: 'E:\\a', cols: 80, rows: 24 }), { cwd: 'E:\\a', isNew: true })
})

test('a shell ended on purpose says nothing more, and closing ends it', () => {
  const { terminal, spawned, sent, flush } = setup()
  terminal.open({ cwd: 'E:\\Proyectos\\landing', cols: 80, rows: 24 })
  spawned[0].listeners.data('late')
  terminal.close()
  terminal.close()
  spawned[0].listeners.exit({ exitCode: 1 })
  flush()
  assert.equal(spawned[0].killed, 1)
  assert.deepEqual(sent, [])
})
