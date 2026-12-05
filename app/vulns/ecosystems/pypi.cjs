// Python's PyPI: what pyproject.toml (PEP 621, PEP 735 groups and Poetry's tables) and requirements.txt declare, and
// what uv.lock or poetry.lock says is installed. A port of narsil-check's pypi.ts.
'use strict'

const { parseToml, tableOf } = require('../toml.cjs')

const PYPROJECT = 'pyproject.toml'
const REQUIREMENTS = 'requirements.txt'
const DEV_REQUIREMENTS = 'requirements-dev.txt'
const LOCKS = ['uv.lock', 'poetry.lock']

// A distribution's name as PyPI compares it (PEP 503): lower case, runs of "-", "_" and "." as one "-".
function normalize(name) {
  return name.toLowerCase().replace(/[-_.]+/g, '-')
}

// One PEP 508 requirement: "Django[argon2]~=4.2 ; python_version > '3.8'" is Django with "~=4.2". Undefined for a URL, a
// path or an option line.
function parseRequirement(text) {
  const line = text.split(/\s+#/)[0]?.split(';')[0]?.trim() ?? ''
  if (!line || line.startsWith('-') || /^(git\+|https?:|file:|\.|\/)/.test(line) || line.includes(' @ ')) return undefined
  const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*(\[[^\]]*\])?\s*(.*)$/.exec(line)
  if (!m) return undefined
  return { name: m[1], spec: m[3].replace(/^\(|\)$/g, '').replace(/\s+/g, '') }
}

// The version a requirement is written from: "==2.31.0", "~=4.2" and ">=2.31,<3" are 2.31.0, 4.2 and 2.31.
function pinOf(spec) {
  return /(?:===|==|~=|>=|\^|~)\s*v?([0-9][0-9A-Za-z.]*)/.exec(spec)?.[1]
}

function requirementsOf(text, isDev) {
  const deps = []
  for (const line of text.split(/\r?\n/)) {
    const r = parseRequirement(line)
    if (r) deps.push({ name: r.name, spec: r.spec, isDev })
  }
  return deps
}

function stringsOf(value) {
  return Array.isArray(value) ? value.filter(v => typeof v === 'string') : []
}

// pyproject.toml's dependencies: PEP 621's, its optional groups, PEP 735's groups and Poetry's tables.
function pyprojectOf(text) {
  const t = parseToml(text)
  const deps = []
  const add = (name, spec, isDev) => {
    if (normalize(name) !== 'python' && !deps.some(d => normalize(d.name) === normalize(name))) deps.push({ name, spec, isDev })
  }
  const pep508 = (list, isDev) => {
    for (const item of list) {
      const r = parseRequirement(item)
      if (r) add(r.name, r.spec, isDev)
    }
  }
  const project = tableOf(t.project)
  pep508(stringsOf(project?.dependencies), false)
  for (const group of Object.values(tableOf(project?.['optional-dependencies']) ?? {})) pep508(stringsOf(group), true)
  for (const group of Object.values(tableOf(t['dependency-groups']) ?? {})) pep508(stringsOf(group), true)
  const poetry = tableOf(tableOf(t.tool)?.poetry)
  const poetryTable = (table, isDev) => {
    for (const [name, value] of Object.entries(table ?? {})) {
      const spec = typeof value === 'string' ? value : tableOf(value)?.version
      if (typeof spec === 'string') add(name, spec, isDev)
    }
  }
  poetryTable(tableOf(poetry?.dependencies), false)
  poetryTable(tableOf(poetry?.['dev-dependencies']), true)
  for (const group of Object.values(tableOf(poetry?.group) ?? {})) poetryTable(tableOf(tableOf(group)?.dependencies), true)
  return deps
}

// What uv.lock or poetry.lock records as installed, by normalized name.
function lockedOf(files) {
  const locked = new Map()
  for (const file of LOCKS) {
    const text = files[file]
    if (text === undefined) continue
    try {
      const t = parseToml(text)
      for (const p of Array.isArray(t.package) ? t.package : []) {
        const pkg = tableOf(p)
        if (pkg && typeof pkg.name === 'string' && typeof pkg.version === 'string') locked.set(normalize(pkg.name), pkg.version)
      }
    } catch {
      // An unreadable lockfile: versions come from the requirements.
    }
  }
  return locked
}

function parsePypi(files) {
  const declared = []
  if (files[PYPROJECT] !== undefined) declared.push(...pyprojectOf(files[PYPROJECT]))
  if (files[REQUIREMENTS] !== undefined) declared.push(...requirementsOf(files[REQUIREMENTS], false))
  if (files[DEV_REQUIREMENTS] !== undefined) declared.push(...requirementsOf(files[DEV_REQUIREMENTS], true))
  const locked = lockedOf(files)
  const deps = []
  for (const d of declared) {
    if (deps.some(e => normalize(e.name) === normalize(d.name))) continue
    deps.push({ ...d, installed: locked.get(normalize(d.name)) ?? pinOf(d.spec) })
  }
  return deps
}

/** @type {import('../adapter.cjs').Adapter} */
const PYPI = {
  id: 'pypi',
  label: 'PyPI',
  manifests: [PYPROJECT, REQUIREMENTS],
  lockfiles: [...LOCKS, DEV_REQUIREMENTS],
  parse: parsePypi,
  // uv.lock or poetry.lock's packages.
  treeOf: files => [...lockedOf(files)].map(([name, version]) => ({ name, version })),
}

module.exports = { PYPI, normalize, parseRequirement, pinOf, parsePypi }
