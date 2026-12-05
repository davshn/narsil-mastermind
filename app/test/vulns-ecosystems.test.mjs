// What each ecosystem's reader makes of a small manifest and lockfile: the declared dependencies with the installed
// version, and the full tree the lockfile installs.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import ecosystems from '../vulns/ecosystems/index.cjs'
import adapter from '../vulns/adapter.cjs'
import toml from '../vulns/toml.cjs'

const { ADAPTERS, adapterOf } = ecosystems
const { globRegex, manifestOf, manifestsOf } = adapter
const { parseToml } = toml

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'vulns')

// Files as an adapter reads them: the key is the project path, the value a fixture's text.
function files(dir, map) {
  return Object.fromEntries(Object.entries(map).map(([path, fixture]) => [path, readFileSync(join(FIXTURES, dir, fixture), 'utf8')]))
}

const brief = deps => deps.map(d => `${d.name}@${d.installed ?? '-'}${d.isDev ? ' dev' : ''}`)

test('every ecosystem the audit reads has an adapter, each with the OSV name the audit needs', () => {
  assert.deepEqual(ADAPTERS.map(a => a.id).sort(), ['actions', 'cargo', 'go', 'maven', 'npm', 'nuget', 'pub', 'pypi', 'rubygems', 'swiftpm'])
  assert.equal(adapterOf('go').id, 'go')
  assert.equal(adapterOf('nope'), undefined)
})

test('npm reads package.json with the version package-lock.json installed, a dependency once, dependencies before dev', () => {
  const f = files('npm', { 'package.json': 'package.json', 'package-lock.json': 'package-lock.json' })
  assert.deepEqual(brief(adapterOf('npm').parse(f)), ['lodash@4.17.4', 'left-pad@1.3.0', '@scope/pkg@2.1.0', 'jest@29.0.0 dev'])
  // With no manifest, nothing; with a broken lockfile, the declared ones with no installed version.
  assert.deepEqual(adapterOf('npm').parse({}), [])
  assert.equal(adapterOf('npm').parse({ 'package.json': f['package.json'], 'package-lock.json': '{oops' })[0].installed, undefined)
})

test('npm tree lists every installed package of a v2/v3 lockfile once, the real name of an alias, no links', () => {
  const tree = adapterOf('npm').treeOf(files('npm', { 'package-lock.json': 'package-lock.json' }))
  assert.deepEqual(tree, [
    { name: 'lodash', version: '4.17.4' },
    { name: 'left-pad', version: '1.3.0' },
    { name: '@scope/pkg', version: '2.1.0' },
    { name: 'minimist', version: '0.0.8' },
    { name: 'jest', version: '29.0.0' },
    { name: 'real-name', version: '3.0.0' },
    { name: 'dupe', version: '1.0.0' },
  ])
  assert.deepEqual(adapterOf('npm').treeOf({ 'package-lock.json': 'not json' }), [])
})

test('pypi reads pyproject.toml (PEP 621, optional groups, PEP 735, Poetry) and requirements.txt with the locked version', () => {
  const f = files('pypi', { 'pyproject.toml': 'pyproject.toml', 'uv.lock': 'uv.lock', 'requirements.txt': 'requirements.txt' })
  assert.deepEqual(brief(adapterOf('pypi').parse(f)), [
    'Django@3.0.1',
    'requests@2.25.0',
    'numpy@-',
    'Sphinx@4.0.0 dev',
    'pytest@7 dev',
    'flask@1.0',
    'rich@12.0',
    'pyyaml@5.1',
    'flask_cors@3.0',
  ])
})

test('pypi tree is the lockfile packages by normalized name', () => {
  const tree = adapterOf('pypi').treeOf(files('pypi', { 'uv.lock': 'uv.lock' }))
  assert.deepEqual(tree, [
    { name: 'django', version: '3.0.1' },
    { name: 'requests', version: '2.25.0' },
    { name: 'urllib3', version: '1.26.0' },
  ])
})

test('go reads the direct requirements of go.mod without the indirect or replaced ones, and the tree adds the indirect', () => {
  const f = files('go', { 'go.mod': 'go.mod' })
  assert.deepEqual(adapterOf('go').parse(f).map(d => [d.name, d.spec, d.installed]), [
    ['github.com/gin-gonic/gin', 'v1.7.0', '1.7.0'],
    ['golang.org/x/text', 'v0.3.0', '0.3.0'],
  ])
  assert.deepEqual(adapterOf('go').treeOf(f), [
    { name: 'github.com/gin-gonic/gin', version: '1.7.0' },
    { name: 'golang.org/x/text', version: '0.3.0' },
    { name: 'github.com/indirect/dep', version: '1.0.0' },
  ])
})

test('cargo picks the locked version a requirement resolved to, skips path crates, honors renames and target tables', () => {
  const f = files('cargo', { 'Cargo.toml': 'Cargo.toml', 'Cargo.lock': 'Cargo.lock' })
  assert.deepEqual(brief(adapterOf('cargo').parse(f)), ['serde@1.0.100', 'tokio@1.2.0', 'real-crate@-', 'winapi@-', 'rand@- dev'])
})

test('cargo tree is the crates.io crates of Cargo.lock, every version, not the project own or git ones', () => {
  assert.deepEqual(adapterOf('cargo').treeOf(files('cargo', { 'Cargo.lock': 'Cargo.lock' })), [
    { name: 'serde', version: '1.0.100' },
    { name: 'serde', version: '0.9.0' },
    { name: 'tokio', version: '1.2.0' },
  ])
  assert.deepEqual(adapterOf('cargo').treeOf({}), [])
})

test('pub reads pubspec.yaml sections and nested fields, leaves out SDK and path packages, and the tree is the hosted ones', () => {
  const f = files('pub', { 'pubspec.yaml': 'pubspec.yaml', 'pubspec.lock': 'pubspec.lock' })
  assert.deepEqual(brief(adapterOf('pub').parse(f)), ['http@0.13.1', 'intl@-', 'test@- dev'])
  assert.deepEqual(adapterOf('pub').treeOf(f), [
    { name: 'http', version: '0.13.1' },
    { name: 'async', version: '2.5.0' },
  ])
})

test('rubygems reads the Gemfile with its groups and the Gemfile.lock GEM section, a platform suffix taken off', () => {
  const f = files('rubygems', { Gemfile: 'Gemfile', 'Gemfile.lock': 'Gemfile.lock' })
  assert.deepEqual(adapterOf('rubygems').parse(f).map(d => [d.name, d.spec, d.installed, d.isDev]), [
    ['rails', '~> 6.0.0', '6.0.3.1', false],
    ['nokogiri', '', '1.10.0', false],
    ['rspec', '>= 3.0, < 4', '3.9.0', true],
  ])
  assert.deepEqual(adapterOf('rubygems').treeOf(f), [
    { name: 'nokogiri', version: '1.10.0' },
    { name: 'rails', version: '6.0.3.1' },
    { name: 'rspec', version: '3.9.0' },
  ])
})

test('nuget reads PackageReference items, a version as attribute or child, and leaves out properties and ranges', () => {
  const f = files('nuget', { 'src/App.csproj': 'App.csproj.fixture' })
  assert.deepEqual(brief(adapterOf('nuget').parse(f)), ['Newtonsoft.Json@12.0.1', 'Serilog@2.9.0', 'Analyzer@1.0.0 dev'])
  assert.equal(adapterOf('nuget').parse({ 'readme.txt': '<PackageReference Include="X" Version="1.0.0"/>' }).length, 0)
})

test('swiftpm reads Package.swift calls with the version Package.resolved pins, a branch left out, and the tree is the pins', () => {
  const f = files('swiftpm', { 'Package.swift': 'Package.swift', 'Package.resolved': 'Package.resolved' })
  assert.deepEqual(adapterOf('swiftpm').parse(f).map(d => [d.name, d.spec, d.installed, d.display]), [
    ['https://github.com/Alamofire/Alamofire', '5.0.0', '5.2.0', 'Alamofire'],
    ['https://github.com/vapor/vapor', '4.0.0', '4.0.0', 'vapor'],
  ])
  assert.deepEqual(adapterOf('swiftpm').treeOf(f), [
    { name: 'https://github.com/Alamofire/Alamofire', version: '5.2.0' },
    { name: 'https://github.com/apple/swift-nio', version: '2.30.0' },
  ])
})

test('maven reads the version catalog, build.gradle(.kts) coordinates and plugins, and pom.xml with its properties', () => {
  const f = files('maven', { 'gradle/libs.versions.toml': 'libs.versions.toml', 'app/build.gradle.kts': 'build.gradle.kts.fixture', 'pom.xml': 'pom.xml.fixture' })
  const deps = adapterOf('maven').parse(f)
  assert.deepEqual(
    deps.map(d => `${d.name}@${d.installed}`),
    [
      'com.squareup.okio:okio@3.0.0',
      'junit:junit@4.12',
      'org.jetbrains.kotlin.jvm:org.jetbrains.kotlin.jvm.gradle.plugin@1.9.0',
      'io.ktor:ktor-client-core@2.0.0',
      'org.apache.logging.log4j:log4j-core@2.14.1',
      'com.example.plugin:com.example.plugin.gradle.plugin@1.2.3',
      'org.springframework:spring-core@5.2.0',
      'org.apache.maven.plugins:maven-compiler-plugin@3.8.0',
    ],
  )
  // Libraries sharing one version.ref are one row; test configurations are dev.
  assert.equal(deps.find(d => d.name === 'io.ktor:ktor-client-core').display, 'ktor (2)')
  const gradle = adapterOf('maven').parse({ 'x/build.gradle.kts': f['app/build.gradle.kts'] })
  assert.equal(gradle.find(d => d.name === 'junit:junit').isDev, true)
  assert.equal(adapterOf('maven').treeOf, undefined)
})

test('actions reads each uses: of a workflow with a whole version, a tag or a commit with its version in a comment', () => {
  const f = files('actions', { '.github/workflows/ci.yml': 'ci.yml' })
  assert.deepEqual(brief(adapterOf('actions').parse(f)), ['actions/checkout@3.5.2', 'actions/setup-node@4.0.1'])
})

test('manifests are found at the root or by glob, and a project with none uses no ecosystem', () => {
  assert.equal(globRegex('**/*.csproj').test('a/b/App.csproj'), true)
  assert.equal(globRegex('**/*.csproj').test('App.csproj'), true)
  assert.equal(globRegex('**/*.csproj').test('App.csproj.bak'), false)
  assert.equal(globRegex('.github/workflows/*.yml').test('.github/workflows/sub/ci.yml'), false)
  const nuget = adapterOf('nuget')
  assert.deepEqual(manifestsOf(nuget, ['x/App.csproj', 'README.md']), ['x/App.csproj'])
  assert.equal(manifestOf(adapterOf('npm'), ['package-lock.json']), undefined)
  assert.equal(manifestOf(adapterOf('npm'), ['package.json']), 'package.json')
  assert.equal(manifestOf(adapterOf('actions'), ['.github/workflows/ci.yml']), '.github/workflows/ci.yml')
})

test('the TOML reader handles tables, arrays of tables, dotted and quoted keys, strings of every kind and inline tables', () => {
  const t = parseToml(`
title = "a \\"quoted\\" \\u00e9"
literal = 'C:\\path'
multi = """
line one
line two"""
n = 1_000
f = true
list = [1, "two", [3]]
a.b.c = 1
"quoted key" = 2

[table]
inline = { x = 1, y = { z = "deep" } }

[[items]]
name = "first"

[[items]]
name = "second"
# a comment
`)
  assert.equal(t.title, 'a "quoted" é')
  assert.equal(t.literal, 'C:\\path')
  assert.equal(t.multi, 'line one\nline two')
  assert.equal(t.n, 1000)
  assert.equal(t.f, true)
  assert.deepEqual(t.list, [1, 'two', [3]])
  assert.deepEqual(t.a, { b: { c: 1 } })
  assert.equal(t['quoted key'], 2)
  assert.deepEqual(t.table, { inline: { x: 1, y: { z: 'deep' } } })
  assert.deepEqual(t.items, [{ name: 'first' }, { name: 'second' }])
  assert.throws(() => parseToml('key = "unclosed'), /TOML/)
})
