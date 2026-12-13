import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import windowKey from '../window-key.cjs'

const { loadWindowKey } = windowKey

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mastermind-key-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

// Electron's safeStorage, standing in: "encrypts" by reversing the bytes, so the file never holds the key as written.
const storage = (isAvailable = true) => ({
  isEncryptionAvailable: () => isAvailable,
  encryptString: text => Buffer.from(text).reverse(),
  decryptString: bytes => Buffer.from(bytes).reverse().toString(),
})

test('the window makes its key once and finds the same one the next time it opens', t => {
  const dir = join(folder(t), 'not-yet-there')
  const key = loadWindowKey({ dir, safeStorage: storage() })

  assert.match(key, /^[0-9a-f]{64}$/)
  assert.equal(loadWindowKey({ dir, safeStorage: storage() }), key)
})

test('the key is on disk only as the system encrypted it', t => {
  const dir = folder(t)
  const key = loadWindowKey({ dir, safeStorage: storage() })

  assert.equal(readFileSync(join(dir, 'window-key')).includes(key), false)
})

test('without encryption the key lives only in memory: nothing is written, and each call makes a new one', t => {
  const dir = folder(t)
  const first = loadWindowKey({ dir, safeStorage: storage(false) })
  const second = loadWindowKey({ dir, safeStorage: storage(false) })

  assert.match(first, /^[0-9a-f]{64}$/)
  assert.notEqual(first, second)
  assert.throws(() => readFileSync(join(dir, 'window-key')))
})

test('a key file that does not decrypt, or holds something else, is replaced by a new key', t => {
  const dir = folder(t)
  writeFileSync(join(dir, 'window-key'), Buffer.from('not a key').reverse())
  const key = loadWindowKey({ dir, safeStorage: storage() })
  assert.match(key, /^[0-9a-f]{64}$/)
  assert.equal(loadWindowKey({ dir, safeStorage: storage() }), key)

  const failing = { ...storage(), decryptString: () => { throw new Error('other user') } }
  const fresh = loadWindowKey({ dir, safeStorage: failing })
  assert.match(fresh, /^[0-9a-f]{64}$/)
  assert.notEqual(fresh, key)
})
