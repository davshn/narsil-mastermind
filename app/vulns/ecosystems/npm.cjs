// npm (JavaScript and TypeScript): what package.json declares and what package-lock.json (v2 and v3) installs.
// A port of narsil-check's npm.ts and its adapter.
'use strict'

const MANIFEST = 'package.json'
const LOCK = 'package-lock.json'

// The dependencies and devDependencies package.json declares, a name once.
function parseManifest(text) {
  const json = JSON.parse(text)
  const list = []
  for (const [field, isDev] of [['dependencies', false], ['devDependencies', true]]) {
    const deps = json[field]
    if (!deps || typeof deps !== 'object') continue
    for (const [name, spec] of Object.entries(deps)) {
      if (typeof spec === 'string' && !list.some(d => d.name === name)) list.push({ name, spec, isDev })
    }
  }
  return list
}

// The installed version as package-lock.json (v2 and v3) records it.
function lockedVersion(lock, name) {
  const version = lock?.packages?.[`node_modules/${name}`]?.version
  return typeof version === 'string' ? version : undefined
}

function lockOf(files) {
  try {
    return files[LOCK] ? JSON.parse(files[LOCK]) : undefined
  } catch {
    return undefined
  }
}

/** @type {import('../adapter.cjs').Adapter} */
const NPM = {
  id: 'npm',
  label: 'npm',
  manifests: [MANIFEST],
  // The other managers' lockfiles are not read: only package-lock.json lists what is installed.
  lockfiles: [LOCK],
  parse: files => {
    const text = files[MANIFEST]
    if (text === undefined) return []
    const lock = lockOf(files)
    return parseManifest(text).map(d => ({ ...d, installed: lockedVersion(lock, d.name) }))
  },
  // package-lock.json (v2 and v3) lists every installed package by path.
  treeOf: files => {
    const tree = []
    for (const [path, entry] of Object.entries(lockOf(files)?.packages ?? {})) {
      if (!path.includes('node_modules/') || entry.link === true || typeof entry.version !== 'string') continue
      const name = typeof entry.name === 'string' ? entry.name : path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length)
      if (!tree.some(p => p.name === name && p.version === entry.version)) tree.push({ name, version: entry.version })
    }
    return tree
  },
}

module.exports = { NPM, parseManifest, lockedVersion }
