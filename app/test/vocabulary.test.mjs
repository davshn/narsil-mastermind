// The words dictations are biased toward: Narsil's own names, the software words said in Spanish, the projects of
// the open sessions and the owner's own list (vocabulary.txt).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import vocabulary from '../voice/vocabulary.cjs'

const { VOCABULARY, VOCABULARY_MAX, dictationVocabulary, projectNames } = vocabulary

function stateDir(t, text) {
  const dir = mkdtempSync(join(tmpdir(), 'mastermind-vocabulary-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  if (text !== undefined) writeFileSync(join(dir, 'vocabulary.txt'), text)
  return dir
}

test("the built-in words hold Narsil's names and the software words said in Spanish, within the 100 that work best", () => {
  for (const word of ['Narsil', 'Mastermind', 'gentle-ai', 'Anduril', 'Confirmo', 'mergear', 'mergeé', 'pull request', 'rama', 'commit', 'pushear', 'rebase', 'deploy']) {
    assert.ok(VOCABULARY.includes(word), word)
  }
  assert.ok(VOCABULARY.length <= 100, `${VOCABULARY.length} built-in words`)
  assert.equal(new Set(VOCABULARY.map(word => word.toLowerCase())).size, VOCABULARY.length, 'no word twice')
})

test("the open sessions' projects are their folders' names, each once", () => {
  const sessions = [
    { sessionId: 'a', cwd: 'E:\\Proyectos\\narsil-mastermind' },
    { sessionId: 'b', cwd: '/home/me/narsil-pet/' },
    { sessionId: 'c', cwd: 'E:\\Proyectos\\narsil-mastermind' },
    { sessionId: 'd', cwd: '' },
    { sessionId: 'e' },
    null,
  ]
  assert.deepEqual(projectNames(sessions), ['narsil-mastermind', 'narsil-pet'])
  assert.deepEqual(projectNames(undefined), [])
})

test('the dictation vocabulary: the built-in words, then the projects, then vocabulary.txt, each word once', t => {
  const dir = stateDir(t, '\uFEFF# my words\r\nKubernetes\r\n\r\n  narsil  \r\nmergear\r\nSupabase\n')
  const words = dictationVocabulary({ stateDir: dir, projects: ['estanteria', 'Narsil', 'mi-proyecto', 'narsil-pet'] })
  assert.deepEqual(words.slice(0, VOCABULARY.length), VOCABULARY)
  assert.deepEqual(words.slice(VOCABULARY.length), ['estanteria', 'mi-proyecto', 'Kubernetes', 'Supabase'])
})

test('without vocabulary.txt the built-in words and the projects still go; odd lines are dropped', t => {
  assert.deepEqual(dictationVocabulary({ stateDir: stateDir(t) }), VOCABULARY)
  const odd = stateDir(t, `${'x'.repeat(61)}\nbad\u0007word\nbien\n`)
  assert.deepEqual(dictationVocabulary({ stateDir: odd }).slice(VOCABULARY.length), ['bien'])
})

test('never more words than Gemini takes', t => {
  const many = Array.from({ length: 2000 }, (_, i) => `palabra${i}`).join('\n')
  const words = dictationVocabulary({ stateDir: stateDir(t, many) })
  assert.equal(words.length, VOCABULARY_MAX)
  assert.equal(VOCABULARY_MAX, 1000)
})
