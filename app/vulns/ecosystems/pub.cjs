// Dart and Flutter's Pub: what pubspec.yaml declares and what pubspec.lock says is installed. The YAML read here is
// the part these files use: top-level sections and their entries, by indentation. A port of narsil-check's pub.ts.
'use strict'

const MANIFEST = 'pubspec.yaml'
const LOCK = 'pubspec.lock'
const SECTIONS = { dependencies: false, dev_dependencies: true }

// Each `key: value` line with its indentation, comments and blank lines left out, quotes taken off the value.
function linesOf(text) {
  const out = []
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue
    const m = /^(\s*)([^:#\s][^:#]*?)\s*:\s*(.*?)\s*(?:\s#.*)?$/.exec(raw)
    if (!m) continue
    out.push({ indent: m[1].length, key: m[2].replace(/^["']|["']$/g, ''), value: m[3].replace(/^["']|["']$/g, '') })
  }
  return out
}

// The entries under each top-level section, with their nested fields: `http: ^1.2.0` is { http: { '': '^1.2.0' } };
// `flutter:\n  sdk: flutter` is { flutter: { sdk: 'flutter' } }.
function sectionsOf(text) {
  const sections = {}
  let section
  let entry
  let entryIndent = 0
  for (const l of linesOf(text)) {
    if (l.indent === 0) {
      section = l.key
      sections[section] = {}
      entry = undefined
      continue
    }
    if (!section) continue
    const own = sections[section]
    if (entry === undefined || l.indent <= entryIndent) {
      entry = l.key
      entryIndent = l.indent
      own[entry] = l.value ? { '': l.value } : {}
    } else {
      own[entry][l.key] = l.value
    }
  }
  return sections
}

function parsePub(files) {
  const text = files[MANIFEST]
  if (text === undefined) return []
  const manifest = sectionsOf(text)
  const locked = new Map()
  if (files[LOCK] !== undefined) {
    for (const [name, fields] of Object.entries(sectionsOf(files[LOCK]).packages ?? {})) {
      if (fields.version) locked.set(name, fields.version)
    }
  }
  const deps = []
  for (const [section, isDev] of Object.entries(SECTIONS)) {
    for (const [name, fields] of Object.entries(manifest[section] ?? {})) {
      // An SDK, path or git dependency is not pub.dev's.
      if (fields.sdk !== undefined || fields.path !== undefined || fields.git !== undefined) continue
      const spec = fields[''] ?? fields.version ?? 'any'
      if (!deps.some(d => d.name === name)) deps.push({ name, spec, isDev, installed: locked.get(name) })
    }
  }
  return deps
}

/** @type {import('../adapter.cjs').Adapter} */
const PUB = {
  id: 'pub',
  label: 'Pub',
  manifests: [MANIFEST],
  lockfiles: [LOCK],
  parse: parsePub,
  // pubspec.lock's packages from pub.dev (an SDK, path or git one is not).
  treeOf: files =>
    Object.entries(sectionsOf(files[LOCK] ?? '').packages ?? {})
      .filter(([, f]) => f.source === 'hosted' && !!f.version)
      .map(([name, f]) => ({ name, version: f.version })),
}

module.exports = { PUB, parsePub }
