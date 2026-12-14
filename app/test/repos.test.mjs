// The repositories a conversation can be opened in by voice: the folders with a .git in the projects folder.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import reposModule from '../repos.cjs'

const { listRepos, projectsDir } = reposModule

test('the folders holding a .git, a folder or a worktree file, sorted by name', t => {
  const root = mkdtempSync(join(tmpdir(), 'repos-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'narsil-pet', '.git'), { recursive: true })
  mkdirSync(join(root, 'anduril', '.git'), { recursive: true })
  mkdirSync(join(root, 'notes'))
  mkdirSync(join(root, 'linked'))
  writeFileSync(join(root, 'linked', '.git'), 'gitdir: elsewhere')
  writeFileSync(join(root, 'file.txt'), '')
  assert.deepEqual(listRepos(root), [
    { name: 'anduril', path: join(root, 'anduril') },
    { name: 'linked', path: join(root, 'linked') },
    { name: 'narsil-pet', path: join(root, 'narsil-pet') },
  ])
})

test('a missing folder lists nothing', () => {
  assert.deepEqual(listRepos(join(tmpdir(), 'no-such-projects-folder-xyz')), [])
})

test('the projects folder is MASTERMIND_PROJECTS_DIR, else the one holding this repository', () => {
  assert.equal(projectsDir({ MASTERMIND_PROJECTS_DIR: 'D:\\Code' }, 'E:\\Proyectos\\narsil-mastermind\\app'), 'D:\\Code')
  assert.equal(projectsDir({}, join('E:', 'Proyectos', 'narsil-mastermind', 'app')), join('E:', 'Proyectos'))
})

test('a window launched from a worktree finds the projects folder above the worktrees folder', () => {
  assert.equal(projectsDir({}, join('E:', 'Proyectos', 'narsil-mastermind-worktrees', 'switches', 'app')), join('E:', 'Proyectos'))
  assert.equal(projectsDir({ MASTERMIND_PROJECTS_DIR: 'D:\\Code' }, join('E:', 'Proyectos', 'narsil-mastermind-worktrees', 'switches', 'app')), 'D:\\Code')
})
