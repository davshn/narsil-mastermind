// Opening a conversation in the Claude app from the window.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import link from '../claude-link.cjs'

const { claudeLinkFor, newConversationLink, openInClaude, openNewConversation } = link

const REPOS = [{ name: 'anduril', path: 'E:\\Proyectos\\anduril' }, { name: 'pet', path: 'E:\\Proyectos\\narsil-pet' }]

test('a new conversation opens as the app\'s own draft in the folder, with what it is for already written', () => {
  assert.equal(newConversationLink('E:\\Proyectos\\anduril', 'arreglar el login & más'), 'claude://code/new?folder=E%3A%5CProyectos%5Canduril&q=arreglar%20el%20login%20%26%20m%C3%A1s&source=desktop_action')
  assert.equal(newConversationLink('E:\\Proyectos\\anduril'), 'claude://code/new?folder=E%3A%5CProyectos%5Canduril&source=desktop_action')
  assert.equal(newConversationLink('E:\\Proyectos\\anduril', '   '), 'claude://code/new?folder=E%3A%5CProyectos%5Canduril&source=desktop_action')
  assert.equal(new URL(newConversationLink('E:\\x', 'a'.repeat(5000))).searchParams.get('q').length, 2000)
})

test('a new conversation opens only in a repository the window knows, and says whether it did', async () => {
  const opened = []
  const openExternal = async url => void opened.push(url)
  assert.equal(await openNewConversation({ folder: 'E:\\Proyectos\\narsil-pet', prompt: 'revisa' }, { repos: REPOS, openExternal }), true)
  for (const folder of ['C:\\Windows', 'E:\\Proyectos', '\\\\server\\share', undefined, 42]) {
    assert.equal(await openNewConversation({ folder, prompt: 'x' }, { repos: REPOS, openExternal }), false, String(folder))
  }
  assert.deepEqual(opened, ['claude://code/new?folder=E%3A%5CProyectos%5Cnarsil-pet&q=revisa&source=desktop_action'])
  assert.equal(await openNewConversation({ folder: 'E:\\Proyectos\\anduril' }, { repos: REPOS, openExternal: async () => { throw new Error('no handler') } }), false)
})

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
