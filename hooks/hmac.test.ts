import { expect } from 'claude-code/testing'
import { test } from './test-kit'
import { hmacSha256 } from './hmac'

test('hmacSha256 gives the HMAC-SHA256 every other program gives', async () => {
  expect(hmacSha256('key', 'The quick brown fox jumps over the lazy dog')).toBe('f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8')
  expect(hmacSha256('Jefe', 'what do ya want for nothing?')).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843')
  expect(hmacSha256('', '')).toBe('b613679a0814d9ec772f95d778c35fc5ff1697c493715653c6c712144292c5ad')
  expect(hmacSha256('k'.repeat(100), 'ñ'.repeat(200))).toBe('699ac31fae36109b3564a83ece596fc4c5307e9a228628096d67227d5b51ba58')
})
