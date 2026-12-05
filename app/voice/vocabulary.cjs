// The words Gemini Live is told to expect in a dictation (customVocabulary), so it writes them as they are meant:
// Narsil's own names, the software words said in Spanish ("ya mergeé" came out as "Llámame hey"), the projects of
// the open sessions, and the owner's own list, vocabulary.txt in the hub's state folder, one word or phrase a line
// (# starts a comment). Read on every dictation, so a new word needs no restart.
'use strict'

const { readFileSync } = require('node:fs')
const { join } = require('node:path')

// Gemini takes up to 1,000 terms; it works best with up to 100, so the built-in list stays under that.
const VOCABULARY_MAX = 1000
// Longer than this, a line is not a word or a phrase.
const WORD_MAX = 60

const VOCABULARY = Object.freeze([
  // Narsil's own names and words.
  'Narsil',
  'Mastermind',
  'Narsil Mastermind',
  'narsil-pet',
  'narsil-boss',
  'narsil-idea',
  'narsil-check',
  'gentle-ai',
  'Anduril',
  'Confirmo',
  'orquestador',
  'orquestadora',
  'brief',
  'hub',
  'mod',
  'Claude',
  'Claude Code',
  'Gemini',
  'Fish Audio',
  'Opus',
  'Sonnet',
  'Haiku',
  'Engram',
  'CodeGraph',
  // Git and GitHub, as they are said in Spanish.
  'merge',
  'mergear',
  'mergeé',
  'mergeado',
  'pull request',
  'PR',
  'rama',
  'branch',
  'main',
  'commit',
  'commitear',
  'push',
  'pushear',
  'pull',
  'rebase',
  'checkout',
  'stash',
  'diff',
  'worktree',
  'repo',
  'repositorio',
  'GitHub',
  'issue',
  'review',
  'code review',
  'release',
  'tag',
  'CI',
  'pipeline',
  // Building and shipping software, as it is said in Spanish.
  'build',
  'buildear',
  'deploy',
  'deployar',
  'testear',
  'test',
  'debuggear',
  'bug',
  'fix',
  'hotfix',
  'feature',
  'refactor',
  'refactorizar',
  'frontend',
  'backend',
  'endpoint',
  'API',
  'hook',
  'plugin',
  'script',
  'prompt',
  'token',
  'JSON',
  'TypeScript',
  'JavaScript',
  'Node',
  'Electron',
  'npm',
  'linter',
  'loguear',
  'setear',
  'resetear',
  'parsear',
  'renderizar',
  'crashear',
  'backlog',
])

// A line that is a word or a phrase: no control characters, not too long.
const isWord = text => text !== '' && text.length <= WORD_MAX && !/[\u0000-\u001f\u007f]/.test(text)

/** The open sessions' projects: each session folder's own name, once. */
function projectNames(sessions) {
  if (!Array.isArray(sessions)) return []
  const names = sessions
    .map(session => (typeof session?.cwd === 'string' ? session.cwd.split(/[\\/]+/).filter(Boolean).at(-1) : undefined))
    .filter(name => typeof name === 'string' && isWord(name))
  return [...new Set(names)]
}

// The owner's words in vocabulary.txt; none when it is missing.
function ownWords(stateDir) {
  try {
    return readFileSync(join(stateDir, 'vocabulary.txt'), 'utf8')
      .replace(/^﻿/, '')
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => !line.startsWith('#'))
  } catch {
    return []
  }
}

/**
 * The words to give a dictation: the built-in ones, the projects, then vocabulary.txt's; each once (case does not
 * matter), at most VOCABULARY_MAX.
 */
function dictationVocabulary({ stateDir, projects = [] }) {
  const seen = new Set()
  const words = []
  for (const word of [...VOCABULARY, ...projects, ...ownWords(stateDir)]) {
    const key = typeof word === 'string' ? word.toLowerCase() : ''
    if (!isWord(key) || seen.has(key)) continue
    seen.add(key)
    words.push(word)
    if (words.length === VOCABULARY_MAX) break
  }
  return words
}

module.exports = { VOCABULARY, VOCABULARY_MAX, dictationVocabulary, projectNames }
