// Opening a conversation in the Claude app from the window.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import link from '../claude-link.cjs'

const { claudeLinkFor, openInClaude } = link

test('a local session id makes the app link to continue it; anything else makes none', () => {
  assert.equal(claudeLinkFor('local_9788f755-94d8-469c-9a2f-519767c8decb'), 'claude://code/continue?session=local_9788f755-94d8-469c-9a2f-519767c8decb&source=desktop_action')
  for (const bad of ['9788f755', 'local_', 'local_a&b=c', 'local_a b', 'https://x.dev', undefined, 42, `local_${'a'.repeat(65)}`]) {
    assert.equal(claudeLinkFor(bad), undefined, String(bad))
  }
})

test('opening hands only a session link to Windows, and says whether it did', async () => {
  const opened = []
  const openExternal = async url => void opened.push(url)
  assert.equal(await openInClaude('local_abc-123', { openExternal }), true)
  assert.equal(await openInClaude('javascript:alert(1)', { openExternal }), false)
  assert.deepEqual(opened, ['claude://code/continue?session=local_abc-123&source=desktop_action'])
  assert.equal(await openInClaude('local_abc-123', { openExternal: async () => { throw new Error('no handler') } }), false)
})
