// A file asked by voice: found by its name in the folder said, or in the usual ones and the session's repository.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import finder from '../find-file.cjs'

const { createFinder, nameFits } = finder

function folders(t, { entries } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'mastermind-find-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const places = Object.fromEntries(['descargas', 'escritorio', 'documentos', 'imagenes'].map(place => [place, join(root, place)]))
  for (const dir of Object.values(places)) mkdirSync(dir)
  const repo = join(root, 'repo')
  mkdirSync(repo)
  const put = (file, ageDays = 0) => {
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, 'x')
    const at = Date.now() / 1000 - ageDays * 86_400
    utimesSync(file, at, at)
    return file
  }
  const copied = []
  const attachments = { addFile: async file => (copied.push(file), { path: `C:\\attachments\\${file.split(/[\\/]/).pop()}`, name: file.split(/[\\/]/).pop(), size: 1 }) }
  return { root, places, repo, put, copied, finder: createFinder({ places, attachments, repos: async () => [repo.toUpperCase()], ...(entries ? { entries } : {}) }) }
}

test('a name fits when every word said starts a word of the file, accents and case aside, or is a letter off', () => {
  assert.equal(nameFits('informe', 'Informe final 2026.pdf'), true)
  assert.equal(nameFits('el informe final', 'informe-final.pdf'), true)
  assert.equal(nameFits('informefinal', 'informe_final.pdf'), true)
  assert.equal(nameFits('presupuesto', 'Presupuesto Año.xlsx'), true)
  assert.equal(nameFits('presupesto', 'presupuesto.xlsx'), true)
  assert.equal(nameFits('factura luz', 'factura-agua.pdf'), false)
  assert.equal(nameFits('el', 'el.txt'), false)
})

test('one file found in the folder said is attached', async t => {
  const { places, put, copied, finder: files } = folders(t)
  const file = put(join(places.descargas, 'Informe final.pdf'))
  put(join(places.documentos, 'informe viejo.pdf'))

  const result = await files.find({ name: 'informe', place: 'descargas' })

  assert.deepEqual(result, { file: { path: 'C:\\attachments\\Informe final.pdf', name: 'Informe final.pdf', size: 1 } })
  assert.deepEqual(copied, [file])
})

test('with no folder said, it looks in all of them and in the repository, newest first, and the pick is attached', async t => {
  const { places, repo, put, copied, finder: files } = folders(t)
  const old = put(join(places.escritorio, 'login.png'), 3)
  put(join(repo, 'src', 'auth', 'login.ts'), 0)
  put(join(repo, 'node_modules', 'pkg', 'login.js'))
  put(join(repo, '.git', 'login'))

  const result = await files.find({ name: 'login', repo })

  assert.deepEqual(result, {
    choices: [
      { id: 'f1', name: 'login.ts', where: join('src', 'auth') },
      { id: 'f2', name: 'login.png', where: 'escritorio' },
    ],
  })
  assert.equal((await files.found('f2')).file.name, 'login.png')
  assert.deepEqual(copied, [old])
  assert.deepEqual(await files.found('f9'), { error: 'gone' })
})

test('the repository is looked into only when said or with no folder said, and deeper folders of yours are not', async t => {
  const { places, repo, put, finder: files } = folders(t)
  put(join(repo, 'notas.md'))
  put(join(places.documentos, 'a', 'b', 'c', 'notas.md'))

  assert.deepEqual(await files.find({ name: 'notas', place: 'documentos', repo }), { none: true })
  assert.equal((await files.find({ name: 'notas', place: 'repositorio', repo })).file.name, 'notas.md')
  assert.deepEqual(await files.find({ name: 'notas', place: 'repositorio' }), { none: true })
})

test('hidden files and keys are never found, whatever is said', async t => {
  const { repo, places, put, finder: files } = folders(t)
  put(join(repo, '.env'))
  put(join(repo, '.env.local'))
  put(join(places.descargas, 'id_rsa'))
  put(join(places.descargas, 'server.pem'))
  put(join(places.documentos, 'aws credentials.txt'))
  put(join(places.documentos, 'secrets.json'))
  put(join(repo, 'gemini-key.txt'))
  put(join(repo, 'fish_key.txt'))
  put(join(repo, 'production.env'))
  put(join(repo, 'hub.json'))
  put(join(places.descargas, 'api token.txt'))
  put(join(places.descargas, 'db-password.txt'))
  put(join(places.descargas, 'deploy.tfvars'))
  put(join(places.descargas, 'release.keystore'))

  for (const name of ['env', 'env local', 'id rsa', 'server', 'credentials', 'aws', 'secrets', 'gemini', 'fish', 'production', 'hub', 'api token', 'db password', 'deploy', 'release']) {
    assert.deepEqual(await files.find({ name, repo }), { none: true }, name)
  }
})

test('more than six files with that name ask for more of it; no name finds nothing', async t => {
  const { places, put, finder: files } = folders(t)
  for (let i = 0; i < 7; i++) put(join(places.imagenes, `foto ${i}.jpg`))

  assert.deepEqual(await files.find({ name: 'foto', place: 'imagenes' }), { tooMany: 7 })
  assert.deepEqual(await files.find({ name: '  ', place: 'imagenes' }), { none: true })
  assert.deepEqual(await files.find({ name: 'foto', place: 'otra' }), { none: true })
})

test('only an open session\'s folder is searched as the repository', async t => {
  const { root, put, finder: files } = folders(t)
  const other = join(root, 'other')
  put(join(other, 'notas.md'))

  assert.deepEqual(await files.find({ name: 'notas', place: 'repositorio', repo: other }), { none: true })
  assert.deepEqual(await files.find({ name: 'notas', repo: other }), { none: true })
})

test('a folder full of files does not use up the search of the others', async t => {
  const { places, repo, put, finder: files } = folders(t, { entries: 3 })
  for (let i = 0; i < 5; i++) put(join(places.descargas, `otro ${i}.txt`))
  put(join(repo, 'notas.md'))

  assert.equal((await files.find({ name: 'notas', repo })).file.name, 'notas.md')
})
