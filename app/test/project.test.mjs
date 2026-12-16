// The project record as the window's main process reads it from a session's folder:
// only the record's own fields, and the concept image only from docs/project/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import projectModule from '../project.cjs'

const { createProjectReader, IMAGE_MAX, RECORD_MAX } = projectModule

const PNG = Buffer.from('89504e470d0a1a0a', 'hex')

async function folder(t) {
  const root = await mkdtemp(join(tmpdir(), 'mastermind-project-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'docs', 'project'), { recursive: true })
  return root
}

const record = (overrides = {}) => ({
  version: 1,
  name: 'Desk Shelf',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-03T10:00:00.000Z',
  brief: { problem: 'No room', goal: 'A shelf', audience: 'Me', constraints: ['Cheap', 'Light'] },
  plan: ['Measure', 'Draw'],
  ideas: [
    { id: 'a1', text: 'Towers', status: 'chosen' },
    { id: 'b2', text: 'Glass', status: 'discarded' },
    { id: 'c3', text: 'Magnets', status: 'open' },
  ],
  nextSteps: ['Buy plywood'],
  files: [{ path: 'sketch.jpg', note: 'First idea' }],
  concept: null,
  sentToAnduril: ['a1', 'next:Buy plywood'],
  ...overrides,
})

const save = (root, value) => writeFile(join(root, 'docs', 'project', 'project.json'), typeof value === 'string' ? value : JSON.stringify(value))

test('a record reads as its own fields, with what closing sent to Anduril marked', async t => {
  const root = await folder(t)
  await save(root, { ...record(), secret: 'not for the page', brief: { ...record().brief, extra: 1 } })
  const { project } = await createProjectReader().read(root)
  assert.deepEqual(project, {
    name: 'Desk Shelf',
    updatedAt: '2026-12-03T10:00:00.000Z',
    isClosed: false,
    brief: { problem: 'No room', goal: 'A shelf', audience: 'Me', constraints: ['Cheap', 'Light'] },
    plan: ['Measure', 'Draw'],
    ideas: [
      { text: 'Towers', status: 'chosen', isSent: true },
      { text: 'Glass', status: 'discarded', isSent: false },
      { text: 'Magnets', status: 'open', isSent: false },
    ],
    nextSteps: ['Buy plywood'],
    files: [{ path: 'sketch.jpg', note: 'First idea' }],
    concept: null,
  })
})

test('a folder with no record, or a record of another version, has no project', async t => {
  const root = await folder(t)
  const reader = createProjectReader()
  assert.deepEqual(await reader.read(root), { project: null })
  await save(root, record({ version: 2 }))
  assert.deepEqual(await reader.read(root), { project: null })
})

test('a closed project stays to show, marked closed', async t => {
  const root = await folder(t)
  await save(root, record())
  const reader = createProjectReader()
  assert.equal((await reader.read(root)).project.isClosed, false)
  await save(root, record({ closedAt: '2026-12-10T08:00:00.000Z' }))
  const { project } = await reader.read(root)
  assert.equal(project.isClosed, true)
  assert.equal(project.name, 'Desk Shelf')
  assert.deepEqual(project.brief, { problem: 'No room', goal: 'A shelf', audience: 'Me', constraints: ['Cheap', 'Light'] })
  assert.deepEqual(project.plan, ['Measure', 'Draw'])
})

test('a record being written, or too large, is no news: the page keeps what it showed', async t => {
  const root = await folder(t)
  const reader = createProjectReader()
  await save(root, '{"version":1,"name":"Desk')
  assert.equal(await reader.read(root), null)
  await save(root, JSON.stringify(record()) + ' '.repeat(RECORD_MAX))
  assert.equal(await reader.read(root), null)
})

test('fields of the wrong shape are dropped, and long texts and lists are cut', async t => {
  const root = await folder(t)
  await save(
    root,
    record({
      name: 'x'.repeat(500),
      brief: { problem: 5, goal: 'A shelf', constraints: 'not a list' },
      plan: ['Measure', 7, null, 'y'.repeat(5000)],
      ideas: [{ id: 'a1', text: 'Towers', status: 'toString' }, { text: 3 }, 'idea', { id: 'z', text: 'Ok', status: 'open' }],
      nextSteps: Array.from({ length: 500 }, (_, i) => `Step ${i}`),
      files: [{ path: 'a.txt' }, { note: 'no path' }],
      sentToAnduril: 'all',
    }),
  )
  const { project } = await createProjectReader().read(root)
  assert.equal(project.name.length, 200)
  assert.deepEqual(project.brief, { problem: '', goal: 'A shelf', audience: '', constraints: [] })
  assert.deepEqual(project.plan.map(step => step.length), [7, 2000])
  assert.deepEqual(project.ideas, [{ text: 'Ok', status: 'open', isSent: false }])
  assert.equal(project.nextSteps.length, 200)
  assert.deepEqual(project.files, [{ path: 'a.txt', note: '' }])
})

const NONE = { prompt: 'p', picture: null, src: null }

test('the concept image comes as a data URL, from the record folder only', async t => {
  const root = await folder(t)
  const image = join(root, 'docs', 'project', 'concept.png')
  await writeFile(image, PNG)
  const info = await stat(image)
  await save(root, record({ concept: { file: 'docs/project/concept.png', prompt: 'A castle shelf' } }))
  const reader = createProjectReader()
  const { project } = await reader.read(root)
  const picture = `png:${info.mtimeMs}:${info.size}`
  assert.deepEqual(project.concept, { prompt: 'A castle shelf', picture, src: `data:image/png;base64,${PNG.toString('base64')}` })
  // The same path written another way inside the folder reads the same picture.
  await save(root, record({ concept: { file: 'docs/project/../project/concept.png', prompt: 'A castle shelf' } }))
  assert.equal((await reader.read(root)).project.concept.picture, picture)
})

test('a picture the page already holds is not sent again, a changed one is', async t => {
  const root = await folder(t)
  const image = join(root, 'docs', 'project', 'concept.png')
  await writeFile(image, PNG)
  await save(root, record({ concept: { file: 'docs/project/concept.png', prompt: 'p' } }))
  const reader = createProjectReader()
  const first = (await reader.read(root)).project.concept
  const again = (await reader.read(root, first.picture)).project.concept
  assert.deepEqual(again, { prompt: 'p', picture: first.picture, src: undefined })
  await writeFile(image, Buffer.concat([PNG, PNG]))
  const changed = (await reader.read(root, first.picture)).project.concept
  assert.notEqual(changed.picture, first.picture)
  assert.equal(changed.src, `data:image/png;base64,${Buffer.concat([PNG, PNG]).toString('base64')}`)
  // A known name that is not text, or too long to be one, counts as none.
  for (const known of [5, { picture: first.picture }, 'x'.repeat(101)]) {
    assert.equal(typeof (await reader.read(root, known)).project.concept.src, 'string')
  }
})

test('a concept outside docs/project/, of another kind, missing or too large shows no picture', async t => {
  const root = await folder(t)
  const reader = createProjectReader()
  await writeFile(join(root, 'secret.png'), PNG)
  await writeFile(join(root, 'docs', 'project', 'ok.png'), PNG)
  await writeFile(join(root, 'docs', 'project', 'notes.txt'), 'text')
  await writeFile(join(root, 'docs', 'project', 'big.png'), Buffer.alloc(IMAGE_MAX + 1))
  await mkdir(join(root, 'docs', 'project-evil'))
  await writeFile(join(root, 'docs', 'project-evil', 'x.png'), PNG)
  const outside = join(root, 'secret.png')
  const files = [
    'secret.png',
    '../../secret.png',
    'docs/project/../../secret.png',
    'docs/project-evil/x.png',
    'docs/projectx/../project-evil/x.png',
    outside,
    outside.replace(/\\/g, '/'),
    `\\\\?\\${outside}`,
    '\\\\localhost\\C$\\secret.png',
    'C:secret.png',
    'docs/project/ok.png:secret',
    'docs/project/ok.png.',
    'docs/project/ok.png ',
    'docs/project/ok.png\0',
    'docs/project',
    'docs/project/',
    'docs/project/notes.txt',
    'docs/project/gone.png',
    'docs/project/big.png',
    5,
    {},
    ['x'],
  ]
  for (const file of files) {
    await save(root, record({ concept: { file, prompt: 'p' } }))
    const { project } = await reader.read(root)
    assert.deepEqual(project.concept, NONE, JSON.stringify(file))
  }
})

test('a picture or record whose real place is outside the folder is not read', async t => {
  const root = await folder(t)
  await writeFile(join(root, 'docs', 'project', 'concept.png'), PNG)
  await save(root, record({ concept: { file: 'docs/project/concept.png', prompt: 'p' } }))
  const elsewhere = join(tmpdir(), 'elsewhere')
  // As a file link would: realpath leads out of docs/project/ (file links need rights on Windows).
  const leading = target => ({ stat, readFile, realpath: async p => (p.endsWith(target) ? join(elsewhere, target) : realpath(p)) })
  assert.deepEqual((await createProjectReader({ fs: leading('concept.png') }).read(root)).project.concept, NONE)
  assert.deepEqual(await createProjectReader({ fs: leading('project.json') }).read(root), { project: null })
})

test('a docs/project/ that is a link to another folder holds no project of this one', async t => {
  const root = await folder(t)
  const other = await mkdtemp(join(tmpdir(), 'mastermind-other-'))
  t.after(() => rm(other, { recursive: true, force: true }))
  await rm(join(root, 'docs', 'project'), { recursive: true })
  await mkdir(join(other, 'docs', 'project'), { recursive: true })
  await writeFile(join(other, 'docs', 'project', 'project.json'), JSON.stringify(record({ name: 'Elsewhere' })))
  await symlink(join(other, 'docs', 'project'), join(root, 'docs', 'project'), 'junction')
  assert.deepEqual(await createProjectReader().read(root), { project: null })
})

test('only the panels fields reach the page, and the record cannot touch shared prototypes', async t => {
  const root = await folder(t)
  await save(root, `{"version":1,"name":"N","__proto__":{"polluted":true},"extra":"LEAK","token":"secret","ideas":[{"id":"a","text":"T","status":"open","__proto__":{"x":1}}]}`)
  const { project } = await createProjectReader().read(root)
  assert.deepEqual(Object.keys(project), ['name', 'updatedAt', 'isClosed', 'brief', 'plan', 'ideas', 'nextSteps', 'files', 'concept'])
  assert.deepEqual(Object.keys(project.ideas[0]), ['text', 'status', 'isSent'])
  assert.equal(JSON.stringify(project).includes('LEAK') || JSON.stringify(project).includes('secret'), false)
  assert.equal({}.polluted, undefined)
})

test('a link in docs/project/ that leads out of it shows no picture', async t => {
  const root = await folder(t)
  await mkdir(join(root, 'outside'))
  await writeFile(join(root, 'outside', 'secret.png'), PNG)
  // A junction needs no rights on Windows, where a file link does; elsewhere it is a plain directory link.
  await symlink(join(root, 'outside'), join(root, 'docs', 'project', 'out'), 'junction')
  await save(root, record({ concept: { file: 'docs/project/out/secret.png', prompt: 'p' } }))
  const { project } = await createProjectReader().read(root)
  assert.deepEqual(project.concept, NONE)
})

test('an unchanged picture is read once, a changed one again', async t => {
  const root = await folder(t)
  const image = join(root, 'docs', 'project', 'concept.png')
  await writeFile(image, PNG)
  await save(root, record({ concept: { file: 'docs/project/concept.png', prompt: 'p' } }))
  const reads = []
  const fs = {
    stat,
    realpath,
    readFile: async (path, ...rest) => {
      reads.push(path)
      return readFile(path, ...rest)
    },
  }
  const reader = createProjectReader({ fs })
  await reader.read(root)
  await reader.read(root)
  const real = await realpath(image)
  assert.equal(reads.filter(path => path === real).length, 1)
  await writeFile(image, Buffer.concat([PNG, PNG]))
  const { project } = await reader.read(root)
  assert.equal(reads.filter(path => path === real).length, 2)
  assert.equal(project.concept.src, `data:image/png;base64,${Buffer.concat([PNG, PNG]).toString('base64')}`)
})

test('a folder that is not a local absolute path is refused, a network share included', async t => {
  const root = await folder(t)
  const reader = createProjectReader()
  const refused = ['', 'relative/folder', '..\\a', 'C:foo', `${root}\0`, '\\\\127.0.0.1\\share\\repo', `\\\\?\\${root}`, 5, null, undefined, {}, [root]]
  for (const cwd of refused) assert.equal(await reader.read(cwd), null, JSON.stringify(cwd))
  // On Windows a path rooted without its drive is refused too.
  const windows = createProjectReader({ platform: 'win32' })
  for (const cwd of ['\\repo', '/repo', '//host/share/repo']) assert.equal(await windows.read(cwd), null, cwd)
})
