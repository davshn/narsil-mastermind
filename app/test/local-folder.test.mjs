import { test } from 'node:test'
import assert from 'node:assert/strict'

import localFolder from '../local-folder.cjs'

const { isLocalFolder, isLocalDirectory } = localFolder

const NETWORK = ['\\\\server\\share\\repo', '//server/share/repo', '\\\\127.0.0.1\\c$\\repo', '\\\\?\\UNC\\server\\share', '\\\\?\\C:\\repo', '\\\\.\\C:\\repo']

test('on Windows a local folder is a path with its drive: never a share, a device path or one without a drive', () => {
  for (const folder of ['C:\\repo', 'E:/Proyectos/anduril', 'z:\\mapped\\drive']) assert.equal(isLocalFolder(folder, 'win32'), true, folder)
  for (const folder of [...NETWORK, '', 'repo', '..\\repo', '\\repo', '/repo', 'C:repo', 'C:\\repo\0', 5, null, undefined, {}, ['C:\\repo']]) {
    assert.equal(isLocalFolder(folder, 'win32'), false, String(folder))
  }
})

test('elsewhere a local folder is an absolute path', () => {
  assert.equal(isLocalFolder('/home/me/repo', 'linux'), true)
  for (const folder of ['repo', '../repo', '/repo\0', '', null]) assert.equal(isLocalFolder(folder, 'linux'), false, String(folder))
})

test('a folder that is not local is never looked for on the disk', () => {
  const asked = []
  const statSync = folder => (asked.push(folder), { isDirectory: () => true })
  for (const folder of NETWORK) assert.equal(isLocalDirectory(folder, { platform: 'win32', statSync }), false, folder)
  assert.deepEqual(asked, [])

  assert.equal(isLocalDirectory('C:\\repo', { platform: 'win32', statSync }), true)
  assert.deepEqual(asked, ['C:\\repo'])
})

test('a local path that is a file, or is not there, is not a folder', () => {
  const file = () => ({ isDirectory: () => false })
  const missing = () => {
    throw new Error('ENOENT')
  }
  assert.equal(isLocalDirectory('C:\\repo\\notes.txt', { platform: 'win32', statSync: file }), false)
  assert.equal(isLocalDirectory('C:\\gone', { platform: 'win32', statSync: missing }), false)
})
