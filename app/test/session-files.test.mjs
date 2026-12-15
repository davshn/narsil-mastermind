import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import sessionFiles from '../session-files.cjs'

const { createSessionFiles, kindOf, canOpen } = sessionFiles

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')

async function setUp(t, { extra = [] } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'mastermind-files-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(join(dir, 'docs'))
  await writeFile(join(dir, 'docs', 'plan.md'), '# Plan\n\nHecho.')
  await writeFile(join(dir, 'chart.png'), PNG)
  await writeFile(join(dir, 'run.ps1'), 'Remove-Item -Recurse C:\\')
  await writeFile(join(dir, 'api-token.txt'), 'secret')
  await writeFile(join(dir, 'big.log'), 'x'.repeat(2 * 1024 * 1024))
  const files = [
    { path: join(dir, 'docs', 'plan.md'), at: 3000, via: 'written' },
    { path: join(dir, 'chart.png'), at: 2000, via: 'sent' },
    { path: join(dir, 'run.ps1'), at: 1500, via: 'written' },
    { path: join(dir, 'api-token.txt'), at: 1400, via: 'written' },
    { path: join(dir, 'gone.md'), at: 1300, via: 'written' },
    { path: join(dir, 'docs'), at: 1200, via: 'written' },
    { path: '\\\\server\\share\\x.md', at: 1100, via: 'written' },
    { path: join(dir, 'big.log'), at: 1000, via: 'written' },
    ...extra,
  ]
  const sessions = [
    { sessionId: 'local_a1', cwd: dir, files },
    { sessionId: 'local_b2', cwd: dir, files: [{ path: join(dir, 'chart.png'), at: 1, via: 'sent' }] },
  ]
  const shown = []
  const opened = []
  let saveTo
  const store = createSessionFiles({
    sessions: async () => sessions,
    shell: { showItemInFolder: path => shown.push(path), openPath: async path => (opened.push(path), '') },
    saveDialog: async name => (saveTo === undefined ? undefined : join(dir, saveTo(name))),
  })
  return { dir, store, shown, opened, setSaveTo: f => (saveTo = f) }
}

test('the list holds only the files on this computer that are there, never a secret, a folder or a share', async t => {
  const { dir, store } = await setUp(t)
  const listed = await store.list('local_a1')
  assert.deepEqual(
    listed.map(f => f.path),
    [join(dir, 'docs', 'plan.md'), join(dir, 'chart.png'), join(dir, 'run.ps1'), join(dir, 'big.log')],
  )
  const [plan, chart, script] = listed
  assert.deepEqual(plan, { path: join(dir, 'docs', 'plan.md'), name: 'plan.md', folder: join(dir, 'docs'), at: 3000, via: 'written', size: 14, kind: 'markdown', canOpen: true })
  assert.equal(chart.kind, 'image')
  assert.equal(script.kind, 'text')
  assert.equal(script.canOpen, false)
})

test('an unknown session, a malformed id or a hub that is down lists nothing', async t => {
  const { store } = await setUp(t)
  assert.deepEqual(await store.list('local_zz'), [])
  assert.deepEqual(await store.list('../etc'), [])
  const down = createSessionFiles({ sessions: async () => null, shell: {}, saveDialog: async () => undefined })
  assert.deepEqual(await down.list('local_a1'), [])
})

test('a preview gives a text file as text and an image as a data address', async t => {
  const { dir, store } = await setUp(t)
  assert.deepEqual(await store.preview('local_a1', join(dir, 'docs', 'plan.md')), { kind: 'markdown', text: '# Plan\n\nHecho.' })
  const image = await store.preview('local_a1', join(dir, 'chart.png'))
  assert.equal(image.kind, 'image')
  assert.equal(image.src, `data:image/png;base64,${PNG.toString('base64')}`)
})

test('a text over 1 MB previews only its first megabyte, and says so', async t => {
  const { dir, store } = await setUp(t)
  const big = await store.preview('local_a1', join(dir, 'big.log'))
  assert.equal(big.kind, 'text')
  assert.equal(big.text.length, 1024 * 1024)
  assert.equal(big.isCut, true)
})

test('every action refuses a path the session did not list, a secret, or another session\'s file', async t => {
  const { dir, store, shown, opened, setSaveTo } = await setUp(t)
  setSaveTo(name => `copy-${name}`)
  for (const path of [join(dir, 'api-token.txt'), join(dir, 'other.md'), 'C:\\Windows\\win.ini', `${dir}\\docs\\..\\chart.png`]) {
    assert.equal(await store.preview('local_a1', path), null, path)
    assert.equal(await store.reveal('local_a1', path), false, path)
    assert.equal(await store.open('local_a1', path), false, path)
    assert.equal(await store.save('local_a1', path), false, path)
  }
  assert.equal(await store.preview('local_b2', join(dir, 'docs', 'plan.md')), null)
  assert.deepEqual(shown, [])
  assert.deepEqual(opened, [])
})

test('reveal shows a listed file in its folder', async t => {
  const { dir, store, shown } = await setUp(t)
  assert.equal(await store.reveal('local_a1', join(dir, 'chart.png')), true)
  assert.deepEqual(shown, [join(dir, 'chart.png')])
})

test('open hands only a safe kind to its app: a script never runs', async t => {
  const { dir, store, opened } = await setUp(t)
  assert.equal(await store.open('local_a1', join(dir, 'docs', 'plan.md')), true)
  assert.equal(await store.open('local_a1', join(dir, 'run.ps1')), false)
  assert.deepEqual(opened, [join(dir, 'docs', 'plan.md')])
})

test('save copies a listed file where the dialog says; a cancelled dialog copies nothing', async t => {
  const { dir, store, setSaveTo } = await setUp(t)
  assert.equal(await store.save('local_a1', join(dir, 'chart.png')), false)
  setSaveTo(name => `copy-${name}`)
  assert.equal(await store.save('local_a1', join(dir, 'chart.png')), true)
  assert.deepEqual(await readFile(join(dir, 'copy-chart.png')), PNG)
})

test('the kind follows the extension, and only documents and pictures that run nothing open in their app', () => {
  assert.equal(kindOf('a.md'), 'markdown')
  assert.equal(kindOf('a.TS'), 'text')
  assert.equal(kindOf('a.svg'), 'image')
  assert.equal(kindOf('a.pdf'), 'other')
  for (const name of ['a.md', 'b.PDF', 'c.png', 'd.docx', 'e.csv']) assert.equal(canOpen(name), true, name)
  const runs = ['a.exe', 'b.ps1', 'c.bat', 'd.cmd', 'e.js', 'f.vbs', 'g.lnk', 'h.msi', 'i.docm', 'j', 'k.hta', 'l.url', 'm.scf', 'n.library-ms', 'o.settingcontent-ms', 'p.appref-ms']
  // A page or an SVG opened in the browser can run its script: they are seen in the window only.
  for (const name of [...runs, 'q.html', 'r.htm', 's.svg', 'a.exe.', 'a.exe ']) assert.equal(canOpen(name), false, name)
})

test('a path is never used through a stream, a share, a device or a folder of keys', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mastermind-files-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(join(dir, 'dir.txt'))
  await mkdir(join(dir, '.ssh'))
  await mkdir(join(dir, 'secrets'))
  await mkdir(join(dir, '.claude'))
  for (const file of ['a.txt', 'a.exe', join('.ssh', 'config'), join('secrets', 'notes.md'), join('.claude', 'plan.md')]) await writeFile(join(dir, file), 'x')
  const paths = [
    join(dir, 'a.txt'),
    join(dir, 'a.exe'),
    join(dir, 'dir.txt'),
    `${join(dir, 'a.txt')}:s`,
    '\\\\srv\\s\\a.txt',
    'C:a.txt',
    join(dir, 'NUL.txt'),
    join(dir, 'CONOUT$'),
    join(dir, 'COM¹'),
    `${join(dir, 'a.exe')}.`,
    `${join(dir, 'a.exe')} `,
    join(dir, '.ssh', 'config'),
    join(dir, 'secrets', 'notes.md'),
    join(dir, '.claude', 'plan.md'),
  ]
  const opened = []
  const shown = []
  const store = createSessionFiles({
    sessions: async () => [{ sessionId: 'local_a', files: paths.map((path, at) => ({ path, at, via: 'written' })) }],
    shell: { showItemInFolder: path => shown.push(path), openPath: async path => (opened.push(path), '') },
    saveDialog: async () => join(dir, 'copy'),
  })
  assert.deepEqual(
    (await store.list('local_a')).map(f => f.path),
    [join(dir, 'a.txt'), join(dir, 'a.exe'), join(dir, '.claude', 'plan.md')],
  )
  for (const path of paths.filter(p => ![join(dir, 'a.txt'), join(dir, 'a.exe'), join(dir, '.claude', 'plan.md')].includes(p))) {
    assert.equal(await store.preview('local_a', path), null, path)
    assert.equal(await store.reveal('local_a', path), false, path)
    assert.equal(await store.open('local_a', path), false, path)
    assert.equal(await store.save('local_a', path), false, path)
  }
  assert.equal(await store.open('local_a', join(dir, 'a.exe')), false)
  assert.equal(await store.preview('local_a', join(dir, 'A.TXT')), null)
  assert.equal(await store.preview('local_b', join(dir, 'a.txt')), null)
  assert.equal(await store.open('local_a', join(dir, 'a.txt')), true)
  assert.deepEqual(opened, [join(dir, 'a.txt')])
  assert.deepEqual(shown, [])
})
