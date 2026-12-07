// Files attached to a message from the window: copied into Mastermind's own folder, which Claude may read.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import attachments from '../attachments.cjs'

const { ATTACHMENT_MAX, attachmentsDir, createAttachments, safeName } = attachments

const NOW = Date.UTC(2026, 11, 7, 16, 33, 5)

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'mastermind-attach-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return { root, dir: attachmentsDir(join(root, 'state')) }
}

test('the folder is the attachments folder inside the state folder', () => {
  assert.equal(attachmentsDir(join('C:', 'state')), join('C:', 'state', 'attachments'))
})

test('a name keeps only letters, digits, dots, dashes and underscores, and its extension when cut', () => {
  assert.equal(safeName('Informe final (v2).pdf'), 'Informe-final-v2-.pdf')
  assert.equal(safeName('..\\..\\secreto.txt'), 'secreto.txt')
  assert.equal(safeName('...'), 'archivo')
  assert.equal(safeName('señal ñandú.png'), 'se-al-and-.png')
  assert.equal(safeName('é.png'), 'archivo.png')
  assert.equal(safeName('写真.jpg'), 'archivo.jpg')
  assert.equal(safeName('.hidden'), 'hidden')
  const long = safeName(`${'a'.repeat(200)}.jpeg`)
  assert.equal(long.length, 80)
  assert.ok(long.endsWith('.jpeg'))
})

test('a file is copied into the folder under a new name, and the original is left as it was', async t => {
  const { root, dir } = scratch(t)
  const source = join(root, 'Captura de pantalla.png')
  writeFileSync(source, 'png bytes')
  const store = createAttachments({ dir, now: () => NOW, random: () => 'a1b2c3' })

  const added = await store.addFile(source)

  assert.deepEqual(added, { path: join(dir, '20261207-163305-a1b2c3-Captura-de-pantalla.png'), name: 'Captura de pantalla.png', size: 9 })
  assert.equal(readFileSync(added.path, 'utf8'), 'png bytes')
  assert.equal(readFileSync(source, 'utf8'), 'png bytes')
})

test('a folder, a missing file, a relative path or a file over 30 MB is not attached', async t => {
  const { root, dir } = scratch(t)
  const store = createAttachments({ dir, now: () => NOW, random: () => 'a1b2c3' })
  mkdirSync(join(root, 'carpeta'))
  const big = join(root, 'big.bin')
  writeFileSync(big, Buffer.alloc(8))

  assert.deepEqual(await store.addFile(join(root, 'carpeta')), { error: 'not-a-file' })
  assert.deepEqual(await store.addFile(join(root, 'nada.txt')), { error: 'unreadable' })
  assert.deepEqual(await store.addFile('relativo.txt'), { error: 'not-a-file' })
  assert.deepEqual(await store.addFile(42), { error: 'not-a-file' })
  const small = createAttachments({ dir, now: () => NOW, random: () => 'a1b2c3', max: 4 })
  assert.deepEqual(await small.addFile(big), { error: 'too-big' })
  assert.equal(ATTACHMENT_MAX, 30 * 1024 * 1024)
  assert.equal(existsSync(dir), false)
})

test('a pasted image is saved by its type; anything that is not a known image is refused', async t => {
  const { dir } = scratch(t)
  const store = createAttachments({ dir, now: () => NOW, random: () => 'ffffff' })

  const added = await store.addImage(new Uint8Array([137, 80, 78, 71]), 'image/png')

  assert.deepEqual(added, { path: join(dir, '20261207-163305-ffffff-imagen-pegada.png'), name: 'imagen pegada.png', size: 4 })
  assert.deepEqual([...readFileSync(added.path)], [137, 80, 78, 71])
  const shot = await store.addImage(new Uint8Array([1]), 'image/png', 'pantallazo Google Chrome')
  assert.equal(shot.name, 'pantallazo Google Chrome.png')
  assert.equal(shot.path, join(dir, '20261207-163305-ffffff-pantallazo-Google-Chrome.png'))
  assert.deepEqual(await store.addImage(new Uint8Array([1]), 'image/svg+xml'), { error: 'not-an-image' })
  assert.deepEqual(await store.addImage('not bytes', 'image/png'), { error: 'not-an-image' })
  const small = createAttachments({ dir, now: () => NOW, random: () => 'eeeeee', max: 2 })
  assert.deepEqual(await small.addImage(new Uint8Array([1, 2, 3]), 'image/jpeg'), { error: 'too-big' })
})

test('a pasted image that cannot be written says so instead of failing', async t => {
  const { root } = scratch(t)
  const blocked = join(root, 'not-a-folder')
  writeFileSync(blocked, 'x')
  const store = createAttachments({ dir: join(blocked, 'attachments'), now: () => NOW })

  assert.deepEqual(await store.addImage(new Uint8Array([1]), 'image/png'), { error: 'unreadable' })
})

test('pruning removes the files older than 7 days and keeps the rest', async t => {
  const { dir } = scratch(t)
  mkdirSync(dir, { recursive: true })
  const old = join(dir, 'old.png')
  const fresh = join(dir, 'fresh.png')
  writeFileSync(old, 'x')
  writeFileSync(fresh, 'x')
  const eightDays = (NOW - 8 * 24 * 60 * 60 * 1000) / 1000
  utimesSync(old, eightDays, eightDays)
  utimesSync(fresh, NOW / 1000, NOW / 1000)
  const store = createAttachments({ dir, now: () => NOW })

  assert.equal(await store.prune(), 1)
  assert.deepEqual(readdirSync(dir), ['fresh.png'])
  assert.ok(statSync(fresh).isFile())
})

test('a copy of an old file is dated when it was attached, so pruning keeps it', async t => {
  const { root, dir } = scratch(t)
  const source = join(root, 'viejo.pdf')
  writeFileSync(source, 'pdf')
  const monthAgo = (NOW - 30 * 24 * 60 * 60 * 1000) / 1000
  utimesSync(source, monthAgo, monthAgo)
  const store = createAttachments({ dir, now: () => NOW, random: () => 'a1b2c3' })

  const added = await store.addFile(source)

  assert.equal(await store.prune(), 0)
  assert.equal(readFileSync(added.path, 'utf8'), 'pdf')
})

test('attaching prunes the folder first', async t => {
  const { root, dir } = scratch(t)
  mkdirSync(dir, { recursive: true })
  const old = join(dir, 'old.png')
  writeFileSync(old, 'x')
  const eightDays = (NOW - 8 * 24 * 60 * 60 * 1000) / 1000
  utimesSync(old, eightDays, eightDays)
  const source = join(root, 'nuevo.txt')
  writeFileSync(source, 'x')

  await createAttachments({ dir, now: () => NOW, random: () => 'a1b2c3' }).addFile(source)

  assert.deepEqual(readdirSync(dir), ['20261207-163305-a1b2c3-nuevo.txt'])
})

test('pruning a folder that does not exist yet removes nothing', async t => {
  const { dir } = scratch(t)
  assert.equal(await createAttachments({ dir, now: () => NOW }).prune(), 0)
})
