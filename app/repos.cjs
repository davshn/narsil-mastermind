// The repositories a conversation can be opened in by voice: the folders of the projects folder that hold a .git
// (a folder, or the file of a worktree or submodule). Read when the page asks; nothing is changed.
'use strict'

const { existsSync, readdirSync } = require('node:fs')
const path = require('node:path')

/**
 * MASTERMIND_PROJECTS_DIR, else the folder that holds this repository (E:\Proyectos for its app folder), or the one
 * above when that is a folder of worktrees (E:\Proyectos\narsil-mastermind-worktrees).
 */
function projectsDir(env = process.env, appDir = __dirname) {
  if (env.MASTERMIND_PROJECTS_DIR) return env.MASTERMIND_PROJECTS_DIR
  const holder = path.dirname(path.dirname(appDir))
  return path.basename(holder).endsWith('-worktrees') ? path.dirname(holder) : holder
}

/** { name, path } of each repository in root, by name; none when root cannot be read. */
function listRepos(root) {
  let entries
  try {
    entries = readdirSync(root, { withFileTypes: true })
  } catch {
    return []
  }
  return entries
    .filter(entry => entry.isDirectory() && existsSync(path.join(root, entry.name, '.git')))
    .map(entry => ({ name: entry.name, path: path.join(root, entry.name) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

module.exports = { listRepos, projectsDir }
