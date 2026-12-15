// Archivos over the map: the files the shown session wrote or sent, each with its size and how long ago.
import assert from 'node:assert/strict'
import { test } from 'node:test'

/** Just enough of an element for files.js. */
class Node {
  constructor(tag) {
    this.tag = tag
    this.children = []
    this.dataset = {}
    this.attributes = {}
    this.listeners = {}
    this.textContent = ''
    this.title = ''
    this.hidden = true
    this.disabled = false
    const classes = new Set()
    this.classList = { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) }
  }
  append(...nodes) {
    this.children.push(...nodes)
  }
  replaceChildren(...nodes) {
    this.children = nodes
  }
  setAttribute(name, value) {
    this.attributes[name] = value
  }
  addEventListener(name, listener) {
    this.listeners[name] = listener
  }
  click() {
    this.listeners.click?.()
  }
}
globalThis.document = { createElement: tag => new Node(tag) }
globalThis.window = new EventTarget()
const { createPoller, fileRows, setupFiles, sizeText, whenText } = await import('../renderer/files.js')

const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve))
}

test('a size reads in bytes, KB or MB', () => {
  assert.equal(sizeText(0), '0 B')
  assert.equal(sizeText(900), '900 B')
  assert.equal(sizeText(1536), '1.5 KB')
  assert.equal(sizeText(5 * 1024 * 1024), '5.0 MB')
})

test('how long ago reads in seconds, minutes, hours or days', () => {
  const now = 10_000_000_000
  assert.equal(whenText(now - 5_000, now), 'ahora')
  assert.equal(whenText(now - 3 * 60_000, now), 'hace 3 min')
  assert.equal(whenText(now - 2 * 3_600_000, now), 'hace 2 h')
  assert.equal(whenText(now - 3 * 86_400_000, now), 'hace 3 d')
  assert.equal(whenText(now + 60_000, now), 'ahora')
})

test('each row says the name, the folder, how it came and what it can do', () => {
  const now = 10_000_000_000
  const rows = fileRows(
    [
      { path: 'E:\\x\\docs\\plan.md', name: 'plan.md', folder: 'E:\\x\\docs', at: now - 120_000, via: 'written', size: 2048, kind: 'markdown', canOpen: true },
      { path: 'E:\\x\\run.ps1', name: 'run.ps1', folder: 'E:\\x', at: now - 1000, via: 'sent', size: 10, kind: 'text', canOpen: false },
    ],
    now,
  )
  assert.deepEqual(rows, [
    { path: 'E:\\x\\docs\\plan.md', name: 'plan.md', folder: 'E:\\x\\docs', detail: 'escrito · hace 2 min · 2.0 KB', kind: 'markdown', canOpen: true },
    { path: 'E:\\x\\run.ps1', name: 'run.ps1', folder: 'E:\\x', detail: 'enviado · ahora · 10 B', kind: 'text', canOpen: false },
  ])
})

test('a list that is not one gives no rows', () => {
  assert.deepEqual(fileRows(null, 0), [])
  assert.deepEqual(fileRows([null, { name: 3 }], 0), [])
})

test('a poller reads again on its timer while open, and stops when closed', async () => {
  const timers = []
  let reads = 0
  let isOpen = true
  const poller = createPoller(async () => reads++, { isOpen: () => isOpen, setTimer: fn => (timers.push(fn), timers.length), clearTimer: () => {} })
  poller.start()
  await flush()
  assert.equal(reads, 1)
  assert.equal(timers.length, 1)
  timers.shift()()
  await flush()
  assert.equal(reads, 2)
  isOpen = false
  poller.stop()
  timers.shift()?.()
  await flush()
  assert.equal(timers.length, 0)
})

test('closing and opening again while a read waits leaves one loop, not two', async () => {
  const timers = []
  const waiting = []
  const poller = createPoller(() => new Promise(resolve => waiting.push(resolve)), { isOpen: () => true, setTimer: fn => (timers.push(fn), timers.length), clearTimer: () => {} })
  poller.start()
  await flush()
  poller.stop()
  poller.start()
  await flush()
  for (const resolve of waiting.splice(0)) resolve()
  await flush()
  assert.equal(timers.length, 1)
})

function panel(listsBy) {
  const nodes = {}
  const byId = id => (nodes[id] ??= new Node(id))
  const timers = []
  const api = {
    files: {
      list: async session => listsBy[session] ?? [],
      preview: async () => ({ kind: 'text', text: 'hola' }),
    },
  }
  let session = 'local_a'
  setupFiles(api, byId, () => session, { setTimer: fn => (timers.push(fn), timers.length), clearTimer: () => {} })
  const tick = async () => {
    timers.shift()?.()
    await flush()
  }
  const names = () => byId('files-list').children.map(li => li.children[0]?.textContent ?? li.textContent)
  return { byId, tick, names, setSession: id => (session = id) }
}

const file = (path, name) => ({ path, name, folder: 'E:\\x', at: 0, via: 'written', size: 1, kind: 'text', canOpen: true })

test('Archivos lists the shown session, shows a file picked, and forgets it once it is gone', async () => {
  const listsBy = { local_a: [file('E:\\x\\a.txt', 'a.txt'), file('E:\\x\\b.txt', 'b.txt')] }
  const { byId, tick, names } = panel(listsBy)
  byId('open-files').click()
  await flush()
  assert.deepEqual(names(), ['a.txt', 'b.txt'])

  byId('files-list').children[0].click()
  await flush()
  assert.equal(byId('files-title').textContent, 'a.txt')
  assert.equal(byId('files-reveal').disabled, false)
  assert.equal(byId('files-view').children[0].textContent, 'hola')

  listsBy.local_a = [file('E:\\x\\b.txt', 'b.txt')]
  await tick()
  assert.deepEqual(names(), ['b.txt'])
  assert.equal(byId('files-title').textContent, 'Elige un archivo')
  assert.equal(byId('files-reveal').disabled, true)
  assert.equal(byId('files-view').children[0].textContent, 'Ese archivo ya no está.')
})

test('choosing another conversation clears the file picked and lists its own', async () => {
  const listsBy = { local_a: [file('E:\\x\\a.txt', 'a.txt')], local_b: [file('E:\\y\\c.md', 'c.md')] }
  const { byId, tick, names, setSession } = panel(listsBy)
  byId('open-files').click()
  await flush()
  byId('files-list').children[0].click()
  await flush()
  assert.equal(byId('files-title').textContent, 'a.txt')

  setSession('local_b')
  await tick()
  assert.deepEqual(names(), ['c.md'])
  assert.equal(byId('files-title').textContent, 'Elige un archivo')
  assert.equal(byId('files-view').children[0].textContent, 'Elige un archivo de la lista para verlo.')
})

test('a read that fails does not end the loop', async () => {
  const timers = []
  let reads = 0
  const poller = createPoller(
    async () => {
      reads++
      throw new Error('gone')
    },
    { isOpen: () => true, setTimer: fn => (timers.push(fn), timers.length), clearTimer: () => {} },
  )
  poller.start()
  await flush()
  assert.equal(timers.length, 1)
  timers.shift()()
  await flush()
  assert.equal(reads, 2)
})

test('Archivos closed and opened again while its list is read keeps one loop', async () => {
  const nodes = {}
  const byId = id => (nodes[id] ??= new Node(id))
  const timers = []
  const waiting = []
  const api = { files: { list: () => new Promise(resolve => waiting.push(() => resolve([]))) } }
  setupFiles(api, byId, () => 'local_a', { setTimer: fn => (timers.push(fn), timers.length), clearTimer: () => {} })
  byId('open-files').click()
  byId('files-close').click()
  byId('open-files').click()
  await flush()
  for (const resolve of waiting.splice(0)) resolve()
  await flush()
  assert.equal(timers.length, 1)
})
