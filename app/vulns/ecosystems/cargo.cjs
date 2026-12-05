// Rust's Cargo: what Cargo.toml declares and what Cargo.lock says is installed. A port of narsil-check's cargo.ts.
'use strict'

const { parseVersion, satisfies } = require('../semver.cjs')
const { parseToml, tableOf } = require('../toml.cjs')

const MANIFEST = 'Cargo.toml'
const LOCK = 'Cargo.lock'
const SECTIONS = [
  ['dependencies', false],
  ['dev-dependencies', true],
  ['build-dependencies', true],
]

// A Cargo requirement as an npm-style range: a bare "1.2" means "^1.2".
function cargoRange(spec) {
  return spec
    .split(',')
    .map(part => part.trim())
    .map(part => (/^\d/.test(part) ? `^${part}` : part))
    .join(' ')
}

// One entry of a dependency table: its crate name and requirement, or undefined for what crates.io does not serve (a
// path, a git source, the workspace's own).
function entryOf(key, value) {
  if (typeof value === 'string') return { name: key, spec: value }
  const t = tableOf(value)
  if (!t || typeof t.version !== 'string' || t.path !== undefined || t.git !== undefined) return undefined
  return { name: typeof t.package === 'string' ? t.package : key, spec: t.version }
}

function tablesOf(manifest) {
  const found = []
  for (const [section, isDev] of SECTIONS) {
    const own = tableOf(manifest[section])
    if (own) found.push([own, isDev])
    // [target.'cfg(windows)'.dependencies] and the like.
    for (const target of Object.values(tableOf(manifest.target) ?? {})) {
      const nested = tableOf(tableOf(target)?.[section])
      if (nested) found.push([nested, isDev])
    }
  }
  return found
}

function parseCargo(files) {
  const text = files[MANIFEST]
  if (text === undefined) return []
  const manifest = parseToml(text)
  const locked = new Map()
  try {
    const lock = files[LOCK] ? parseToml(files[LOCK]) : {}
    for (const p of Array.isArray(lock.package) ? lock.package : []) {
      const t = tableOf(p)
      if (t && typeof t.name === 'string' && typeof t.version === 'string') locked.set(t.name, [...(locked.get(t.name) ?? []), t.version])
    }
  } catch {
    // An unreadable lockfile: versions come from the requirements.
  }
  const deps = []
  for (const [table, isDev] of tablesOf(manifest)) {
    for (const [key, value] of Object.entries(table)) {
      const entry = entryOf(key, value)
      if (!entry || deps.some(d => d.name === entry.name)) continue
      // Cargo.lock may hold several versions of a crate: the one this requirement resolved to.
      const range = cargoRange(entry.spec)
      const installed = (locked.get(entry.name) ?? []).find(v => {
        const parsed = parseVersion(v)
        return parsed !== undefined && satisfies(parsed, range)
      })
      deps.push({ name: entry.name, spec: entry.spec, isDev, installed })
    }
  }
  return deps
}

/** @type {import('../adapter.cjs').Adapter} */
const CARGO = {
  id: 'cargo',
  label: 'Cargo',
  manifests: [MANIFEST],
  lockfiles: [LOCK],
  parse: parseCargo,
  // Cargo.lock's crates from crates.io (a path or git crate is the project's own).
  treeOf: files => {
    try {
      const lock = parseToml(files[LOCK] ?? '')
      return (Array.isArray(lock.package) ? lock.package : [])
        .map(p => tableOf(p))
        .filter(t => !!t && typeof t.name === 'string' && typeof t.version === 'string' && typeof t.source === 'string' && t.source.startsWith('registry+'))
        .map(t => ({ name: t.name, version: t.version }))
    } catch {
      return []
    }
  },
}

module.exports = { CARGO, cargoRange, parseCargo }
