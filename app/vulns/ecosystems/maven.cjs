// Kotlin and Java on Maven repositories: Gradle's version catalog read exactly, build.gradle(.kts) files as well as code
// allows, and pom.xml. A port of narsil-check's maven.ts: its upgrade, registry and conflict code is left out.
'use strict'

const { globRegex } = require('../adapter.cjs')
const { parseToml, tableOf } = require('../toml.cjs')

const CATALOG = 'gradle/libs.versions.toml'
const GRADLE_GLOBS = ['**/build.gradle.kts', '**/build.gradle']
const POM_GLOB = '**/pom.xml'

// A plugin id's marker artifact: how a Gradle plugin is published.
function pluginCoordinate(id) {
  return `${id}:${id}.gradle.plugin`
}

// A catalog version: "1.2.3", or { require | strictly | prefer = "1.2.3" }.
function catalogVersion(value) {
  if (typeof value === 'string') return value
  const t = tableOf(value)
  const v = t?.require ?? t?.strictly ?? t?.prefer
  return typeof v === 'string' ? v : undefined
}

function catalogEntries(catalog) {
  const entries = []
  for (const [alias, value] of Object.entries(tableOf(catalog.libraries) ?? {})) {
    if (typeof value === 'string') {
      const [group, artifact, version] = value.split(':')
      if (group && artifact && version) entries.push({ coordinate: `${group}:${artifact}`, version, alias, kind: 'libraries' })
      continue
    }
    const t = tableOf(value)
    if (!t) continue
    const module = typeof t.module === 'string' ? t.module : typeof t.group === 'string' && typeof t.name === 'string' ? `${t.group}:${t.name}` : undefined
    if (!module) continue
    const ref = tableOf(t.version)?.ref
    entries.push({ coordinate: module, version: catalogVersion(t.version), ref: typeof ref === 'string' ? ref : undefined, alias, kind: 'libraries' })
  }
  for (const [alias, value] of Object.entries(tableOf(catalog.plugins) ?? {})) {
    if (typeof value === 'string') {
      const [id, version] = value.split(':')
      if (id && version) entries.push({ coordinate: pluginCoordinate(id), version, alias, kind: 'plugins' })
      continue
    }
    const t = tableOf(value)
    if (!t || typeof t.id !== 'string') continue
    const ref = tableOf(t.version)?.ref
    entries.push({ coordinate: pluginCoordinate(t.id), version: catalogVersion(t.version), ref: typeof ref === 'string' ? ref : undefined, alias, kind: 'plugins' })
  }
  return entries
}

// The catalog's dependencies, one per version: a version.ref several libraries share (ktor for eight) is one row.
function parseCatalog(text) {
  const catalog = parseToml(text)
  const versions = tableOf(catalog.versions) ?? {}
  const entries = catalogEntries(catalog)
  const deps = []
  const byRef = new Map()
  for (const e of entries) {
    if (e.ref) byRef.set(e.ref, [...(byRef.get(e.ref) ?? []), e])
    else if (e.version) {
      deps.push({ name: e.coordinate, spec: e.version, isDev: false, installed: e.version, display: e.kind === 'plugins' ? e.coordinate.split(':')[0] : undefined, source: `catalog:${e.kind}.${e.alias}` })
    }
  }
  for (const [ref, list] of byRef) {
    const version = catalogVersion(versions[ref])
    if (!version) continue
    // A library is asked for before a plugin marker: Central answers for most.
    const lead = list.find(e => e.kind === 'libraries') ?? list[0]
    deps.push({ name: lead.coordinate, spec: version, isDev: false, installed: version, display: list.length > 1 ? `${ref} (${list.length})` : ref, source: `catalog:versions.${ref}` })
  }
  return deps
}

// Coordinates written into a build file: "group:artifact:version" in any configuration, and `id("x") version "1.2"`
// plugins. Versions held in a variable ($kotlinVersion) are code, not text, and left out.
function parseGradle(text, path) {
  const deps = []
  for (const m of text.matchAll(/(\w+)\s*\(?\s*["']([\w.-]+):([\w.-]+):([0-9][\w.+-]*)["']/g)) {
    const [, config, group, artifact, version] = m
    deps.push({ name: `${group}:${artifact}`, spec: version, isDev: /test/i.test(config), installed: version, source: `file:${path}` })
  }
  for (const m of text.matchAll(/\bid\s*\(?\s*["']([\w.-]+)["']\s*\)?\s+version\s+["']([0-9][^"']*)["']/g)) {
    const [, id, version] = m
    deps.push({ name: pluginCoordinate(id), spec: version, isDev: false, installed: version, display: id, source: `file:${path}` })
  }
  return deps
}

function tag(block, name) {
  return new RegExp(`<${name}>\\s*([^<]+?)\\s*</${name}>`).exec(block)?.[1]
}

// pom.xml's dependencies and build plugins, with ${property} versions read from <properties>. A version a parent POM or
// a BOM manages is left out.
function parsePom(text, path) {
  const props = new Map()
  const properties = /<properties>([\s\S]*?)<\/properties>/.exec(text)?.[1] ?? ''
  for (const m of properties.matchAll(/<([\w.-]+)>\s*([^<]+?)\s*<\/\1>/g)) props.set(m[1], m[2])
  const deps = []
  for (const m of text.matchAll(/<(dependency|plugin)>([\s\S]*?)<\/\1>/g)) {
    const block = m[2]
    const group = tag(block, 'groupId') ?? (m[1] === 'plugin' ? 'org.apache.maven.plugins' : undefined)
    const artifact = tag(block, 'artifactId')
    const raw = tag(block, 'version')
    if (!group || !artifact || !raw) continue
    const prop = /^\$\{([\w.-]+)\}$/.exec(raw)?.[1]
    const version = prop ? props.get(prop) : raw
    if (!version || !/^\d/.test(version)) continue
    const name = `${group}:${artifact}`
    if (deps.some(d => d.name === name)) continue
    deps.push({ name, spec: version, isDev: tag(block, 'scope') === 'test', installed: version, source: prop ? `pom-prop:${path}:${prop}` : `pom:${path}` })
  }
  return deps
}

function parseMaven(files) {
  const deps = []
  const add = list => {
    for (const d of list) if (!deps.some(e => e.name === d.name)) deps.push(d)
  }
  if (files[CATALOG] !== undefined) add(parseCatalog(files[CATALOG]))
  const gradle = GRADLE_GLOBS.map(globRegex)
  const pom = globRegex(POM_GLOB)
  for (const [path, text] of Object.entries(files)) {
    if (gradle.some(g => g.test(path))) add(parseGradle(text, path))
    else if (pom.test(path)) add(parsePom(text, path))
  }
  return deps
}

// narsil-check's Maven adapter has no treeOf either (gradle.lockfile is read only for upgrade conflicts), so the
// declared versions are what the audit checks.
/** @type {import('../adapter.cjs').Adapter} */
const MAVEN = {
  id: 'maven',
  label: 'Maven',
  manifests: [CATALOG, 'pom.xml', 'build.gradle.kts', 'build.gradle'],
  globs: [...GRADLE_GLOBS, POM_GLOB],
  lockfiles: [],
  parse: parseMaven,
}

module.exports = { MAVEN, CATALOG, pluginCoordinate, parseCatalog, parseGradle, parsePom, parseMaven }
