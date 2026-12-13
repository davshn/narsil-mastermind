// The vulnerability audit end to end, with a fake OSV: which packages it asks about, how the answers become findings,
// the advisory cache and what a failure looks like. Nothing here touches the network.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import auditModule from '../vulns/audit.cjs'

const { createAudit, nodeAuditDeps } = auditModule

const CWD = join(tmpdir(), 'mastermind-audit-project')
const CRITICAL_VECTOR = 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H'

const lockOf = packages => JSON.stringify({ lockfileVersion: 3, packages: { '': {}, ...Object.fromEntries(packages.map(([name, version]) => [`node_modules/${name}`, { version }])) } })

// A project's files by relative path, read the way the audit reads them.
function project(files, tracked = Object.keys(files)) {
  return {
    readFile: async abs => files[relative(CWD, abs).split(sep).join('/')],
    listFiles: async () => tracked,
  }
}

const advisory = (id, extra = {}) => ({ id, aliases: [], summary: `${id} summary`, ...extra })

// A fake OSV: `answers` maps "name@version" to what the batch lists for it, `records` maps an id to its record.
function fakeOsv({ answers = {}, records = {}, modified = {} } = {}) {
  const calls = []
  const fetch = async (url, init = {}) => {
    calls.push({ url, init })
    if (url === 'https://api.osv.dev/v1/querybatch') {
      const { queries } = JSON.parse(init.body)
      const results = queries.map(q => ({ vulns: (answers[`${q.package.name}@${q.version}`] ?? []).map(id => ({ id, modified: modified[id] ?? 't1' })) }))
      return { ok: true, status: 200, text: async () => JSON.stringify({ results }) }
    }
    const id = decodeURIComponent(url.slice('https://api.osv.dev/v1/vulns/'.length))
    return records[id] ? { ok: true, status: 200, text: async () => JSON.stringify(records[id]) } : { ok: false, status: 404, text: async () => '' }
  }
  return { fetch, calls, batches: () => calls.filter(c => c.url.endsWith('/querybatch')), advisories: () => calls.filter(c => c.url.includes('/vulns/')) }
}

const npmProject = () =>
  project({
    'package.json': JSON.stringify({ dependencies: { lodash: '^4.17.4', 'left-pad': '^1.3.0' } }),
    'package-lock.json': lockOf([['lodash', '4.17.4'], ['left-pad', '1.3.0'], ['minimist', '0.0.8'], ['abbrev', '1.0.0'], ['ws', '1.0.0']]),
  })

const npmOsv = () =>
  fakeOsv({
    answers: { 'lodash@4.17.4': ['GHSA-aaaa', 'GHSA-bbbb'], 'minimist@0.0.8': ['GHSA-cccc'], 'abbrev@1.0.0': ['GHSA-dddd'], 'ws@1.0.0': ['GHSA-eeee'] },
    records: {
      'GHSA-aaaa': advisory('GHSA-aaaa', { aliases: ['CVE-2019-1'], database_specific: { severity: 'HIGH' }, affected: [{ package: { name: 'lodash', ecosystem: 'npm' }, ranges: [{ events: [{ introduced: '0' }, { fixed: '4.17.12' }] }] }] }),
      'GHSA-bbbb': advisory('GHSA-bbbb', { database_specific: { severity: 'CRITICAL' }, affected: [{ package: { name: 'lodash' }, ranges: [{ events: [{ fixed: '4.17.21' }] }] }] }),
      'GHSA-cccc': advisory('GHSA-cccc', { severity: [{ type: 'CVSS_V3', score: CRITICAL_VECTOR }], affected: [{ package: { name: 'minimist' }, ranges: [{ events: [{ fixed: '0.2.1' }] }] }] }),
      'GHSA-dddd': advisory('GHSA-dddd', { database_specific: { severity: 'CRITICAL' } }),
      'GHSA-eeee': advisory('GHSA-eeee', { summary: undefined, database_specific: { severity: 'LOW' }, details: 'first line\nmore' }),
    },
  })

test('a package-lock.json project: every installed package is asked about, findings are worst first, direct before indirect, then by name', async () => {
  const osv = npmOsv()
  const result = await createAudit({ fetch: osv.fetch, ...npmProject(), cache: new Map() }).audit(CWD)
  assert.equal(result.state, 'done')
  assert.equal(result.checked, 5)
  assert.equal(typeof result.at, 'number')
  assert.deepEqual(result.findings.map(f => [f.name, f.version, f.isDirect]), [
    ['lodash', '4.17.4', true],
    ['abbrev', '1.0.0', false],
    ['minimist', '0.0.8', false],
    ['ws', '1.0.0', false],
  ])
  const [lodash, , minimist, ws] = result.findings
  assert.equal(lodash.ecosystem, 'npm')
  // Two advisories of one package, the critical one first, each with the lowest fixing version.
  assert.deepEqual(lodash.vulns, [
    { id: 'GHSA-bbbb', aliases: [], summary: 'GHSA-bbbb summary', severity: 'critical', fixed: '4.17.21' },
    { id: 'GHSA-aaaa', aliases: ['CVE-2019-1'], summary: 'GHSA-aaaa summary', severity: 'high', fixed: '4.17.12' },
  ])
  // A rating that comes only from the CVSS vector, and a summary from the first line of the details.
  assert.deepEqual(minimist.vulns, [{ id: 'GHSA-cccc', aliases: [], summary: 'GHSA-cccc summary', severity: 'critical', fixed: '0.2.1' }])
  assert.deepEqual(ws.vulns, [{ id: 'GHSA-eeee', aliases: [], summary: 'first line', severity: 'low' }])
  // The batch carries the lockfile's packages in OSV's names, in one request, with a timeout and no credentials.
  assert.equal(osv.batches().length, 1)
  assert.equal(osv.batches()[0].init.method, 'POST')
  assert.deepEqual(JSON.parse(osv.batches()[0].init.body).queries[0], { package: { name: 'lodash', ecosystem: 'npm' }, version: '4.17.4' })
  assert.ok(osv.calls.every(c => c.init.signal instanceof AbortSignal))
  assert.ok(osv.calls.every(c => !Object.keys(c.init.headers ?? {}).some(h => /auth|key|token/i.test(h))))
})

test('a second audit reuses the cached advisories while OSV says they have not changed, and fetches the one that did', async () => {
  const osv = npmOsv()
  const cache = new Map()
  const audit = createAudit({ fetch: osv.fetch, ...npmProject(), cache })
  const first = await audit.audit(CWD)
  assert.equal(osv.advisories().length, 5)
  const second = await audit.audit(CWD)
  assert.equal(osv.advisories().length, 5)
  assert.equal(osv.batches().length, 2)
  assert.deepEqual(second.findings, first.findings)
  // GHSA-aaaa was modified since: only it is read again.
  const changed = fakeOsv({ answers: { 'lodash@4.17.4': ['GHSA-aaaa'] }, records: { 'GHSA-aaaa': advisory('GHSA-aaaa', { database_specific: { severity: 'LOW' } }) }, modified: { 'GHSA-aaaa': 't2' } })
  const third = await createAudit({ fetch: changed.fetch, ...npmProject(), cache }).audit(CWD)
  assert.equal(changed.advisories().length, 1)
  assert.equal(third.findings[0].vulns[0].severity, 'low')
  // The cache keeps only what the audit reads.
  assert.deepEqual(Object.keys(cache.get('osv:GHSA-aaaa').advisory).sort(), ['affected', 'aliases', 'database_specific', 'details', 'id', 'severity', 'summary'])
})

test('with no lockfile the declared dependencies are asked about, at the version installed or the one the range is written from', async () => {
  const osv = fakeOsv()
  const files = project({ 'package.json': JSON.stringify({ dependencies: { a: '^1.2.3', b: '~2.0.0', c: 'workspace:*', d: 'latest' }, devDependencies: { e: '>=3.1.0 <4' } }) })
  const result = await createAudit({ fetch: osv.fetch, ...files, cache: new Map() }).audit(CWD)
  assert.deepEqual(result, { state: 'done', findings: [], checked: 3, at: result.at })
  assert.deepEqual(JSON.parse(osv.batches()[0].init.body).queries.map(q => `${q.package.name}@${q.version}`), ['a@1.2.3', 'b@2.0.0', 'e@3.1.0'])
})

test('a project with no known manifest is done with nothing found and asks OSV nothing', async () => {
  const osv = fakeOsv()
  const files = project({ 'README.md': 'hello', 'package-lock.json': lockOf([['x', '1.0.0']]) })
  const result = await createAudit({ fetch: osv.fetch, ...files, cache: new Map() }).audit(CWD)
  assert.equal(result.state, 'done')
  assert.deepEqual(result.findings, [])
  assert.equal(result.checked, 0)
  assert.equal(osv.calls.length, 0)
})

test('more than 500 packages go in chunks of 500, each answer matched to its own package', async () => {
  const packages = Array.from({ length: 1203 }, (_, n) => [`pkg-${n}`, '1.0.0'])
  const osv = fakeOsv({ answers: { 'pkg-700@1.0.0': ['GHSA-far'], 'pkg-1202@1.0.0': ['GHSA-last'] }, records: { 'GHSA-far': advisory('GHSA-far', { database_specific: { severity: 'HIGH' } }), 'GHSA-last': advisory('GHSA-last', { database_specific: { severity: 'LOW' } }) } })
  const files = project({ 'package.json': '{}', 'package-lock.json': lockOf(packages) })
  const result = await createAudit({ fetch: osv.fetch, ...files, cache: new Map() }).audit(CWD)
  assert.deepEqual(osv.batches().map(b => JSON.parse(b.init.body).queries.length), [500, 500, 203])
  assert.equal(result.checked, 1203)
  assert.deepEqual(result.findings.map(f => f.name), ['pkg-700', 'pkg-1202'])
})

test('every ecosystem found is audited together: root manifests, and the ones found among the tracked files by glob', async () => {
  const osv = fakeOsv({
    answers: { 'github.com/gin-gonic/gin@1.7.0': ['GO-1'], 'Newtonsoft.Json@12.0.1': ['GHSA-nuget'], 'actions/checkout@3.5.2': ['GHSA-action'] },
    records: { 'GO-1': advisory('GO-1', { database_specific: { severity: 'HIGH' } }), 'GHSA-nuget': advisory('GHSA-nuget', { database_specific: { severity: 'MODERATE' } }), 'GHSA-action': advisory('GHSA-action', { database_specific: { severity: 'LOW' } }) },
  })
  const files = project(
    {
      'go.mod': 'module x\n\nrequire github.com/gin-gonic/gin v1.7.0\n',
      'src/App.csproj': '<Project><ItemGroup><PackageReference Include="Newtonsoft.Json" Version="12.0.1" /></ItemGroup></Project>',
      '.github/workflows/ci.yml': 'steps:\n  - uses: actions/checkout@v3.5.2\n',
      'vendor/thing/Package.swift': '// not tracked',
    },
    ['go.mod', 'src/App.csproj', '.github/workflows/ci.yml'],
  )
  const result = await createAudit({ fetch: osv.fetch, ...files, cache: new Map() }).audit(CWD)
  assert.deepEqual(result.findings.map(f => [f.ecosystem, f.name]), [['go', 'github.com/gin-gonic/gin'], ['nuget', 'Newtonsoft.Json'], ['actions', 'actions/checkout']])
  assert.deepEqual(
    JSON.parse(osv.batches()[0].init.body).queries.map(q => q.package.ecosystem),
    ['Go', 'NuGet', 'GitHub Actions'],
  )
})

test('a Swift package is asked about by its URL with no scheme, and a Gradle catalog by its coordinates', async () => {
  const osv = fakeOsv()
  const files = project({
    'Package.swift': '.package(url: "https://github.com/vapor/vapor.git", from: "4.0.0")',
    'gradle/libs.versions.toml': '[libraries]\nokio = "com.squareup.okio:okio:3.0.0"\n',
  })
  await createAudit({ fetch: osv.fetch, ...files, cache: new Map() }).audit(CWD)
  assert.deepEqual(JSON.parse(osv.batches()[0].init.body).queries, [
    { package: { name: 'com.squareup.okio:okio', ecosystem: 'Maven' }, version: '3.0.0' },
    { package: { name: 'github.com/vapor/vapor', ecosystem: 'SwiftURL' }, version: '4.0.0' },
  ])
})

test('a manifest that cannot be read leaves out its ecosystem and not the others', async () => {
  const osv = fakeOsv()
  const files = project({ 'package.json': '{oops', 'go.mod': 'require github.com/a/b v1.0.0\n' })
  const result = await createAudit({ fetch: osv.fetch, ...files, cache: new Map() }).audit(CWD)
  assert.equal(result.state, 'done')
  assert.equal(result.checked, 1)
})

test('an advisory OSV cannot give is left out of its package, and the package with none left is no finding', async () => {
  const osv = fakeOsv({ answers: { 'lodash@4.17.4': ['GHSA-gone'] } })
  const files = project({ 'package.json': '{}', 'package-lock.json': lockOf([['lodash', '4.17.4']]) })
  const result = await createAudit({ fetch: osv.fetch, ...files, cache: new Map() }).audit(CWD)
  assert.equal(result.state, 'done')
  assert.deepEqual(result.findings, [])
})

test('a failed batch is an error with the reason, whether OSV answers badly or the request fails', async () => {
  const files = { ...npmProject(), cache: new Map() }
  const bad = await createAudit({ fetch: async () => ({ ok: false, status: 503, text: async () => '' }), ...files }).audit(CWD)
  assert.equal(bad.state, 'error')
  assert.match(bad.message, /503/)
  const down = await createAudit({ fetch: async () => { throw new Error('getaddrinfo ENOTFOUND api.osv.dev') }, ...files }).audit(CWD)
  assert.deepEqual(down, { state: 'error', message: 'getaddrinfo ENOTFOUND api.osv.dev' })
  const garbled = await createAudit({ fetch: async () => ({ ok: true, status: 200, text: async () => 'not json' }), ...files }).audit(CWD)
  assert.equal(garbled.state, 'error')
})

test('the production helpers read a file or nothing, list the files git tracks or would track, and hold advisories in a Map', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mastermind-audit-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const deps = nodeAuditDeps()
  assert.equal(deps.fetch, globalThis.fetch)
  assert.ok(deps.cache instanceof Map)
  assert.equal(await deps.readFile(join(dir, 'missing.txt')), undefined)
  writeFileSync(join(dir, 'a.txt'), 'hello')
  assert.equal(await deps.readFile(join(dir, 'a.txt')), 'hello')
  // A folder git cannot list: no files, not an error.
  assert.deepEqual(await deps.listFiles(join(dir, 'nowhere')), [])
  execFileSync('git', ['init', '-q'], { cwd: dir })
  mkdirSync(join(dir, 'sub dir'))
  writeFileSync(join(dir, 'sub dir', 'App.csproj'), '<Project/>')
  writeFileSync(join(dir, 'ignored.log'), 'x')
  writeFileSync(join(dir, '.gitignore'), '*.log\n')
  assert.deepEqual((await deps.listFiles(dir)).sort(), ['.gitignore', 'a.txt', 'sub dir/App.csproj'])
})

test("listing a repository's files runs no program its own configuration names as a file monitor", async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mastermind-audit-'))
  const outside = mkdtempSync(join(tmpdir(), 'mastermind-audit-hook-'))
  t.after(() => {
    rmSync(dir, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  })
  const slashed = path => path.split(sep).join('/')
  const marker = join(outside, 'ran')
  const hook = join(outside, 'monitor.sh')
  writeFileSync(hook, `#!/bin/sh\necho ran > '${slashed(marker)}'\n`, { mode: 0o755 })
  execFileSync('git', ['init', '-q'], { cwd: dir })
  writeFileSync(join(dir, 'a.txt'), 'hello')
  execFileSync('git', ['config', 'core.fsmonitor', slashed(hook)], { cwd: dir })

  assert.deepEqual(await nodeAuditDeps().listFiles(dir), ['a.txt'])
  assert.equal(existsSync(marker), false)
})

test('a project whose manifests sit in subfolders (app/, a workspace) is audited there too; test fixtures and installed packages are not', async () => {
  const files = {
    'README.md': '# repo',
    'app/package.json': JSON.stringify({ dependencies: { lodash: '^4.17.4' } }),
    'app/package-lock.json': lockOf([['lodash', '4.17.4'], ['minimist', '0.0.8']]),
    'tools/web/package.json': JSON.stringify({ dependencies: { lodash: '^4.17.4' } }),
    'tools/web/package-lock.json': lockOf([['lodash', '4.17.4']]),
    'app/test/fixtures/npm/package.json': JSON.stringify({ dependencies: { ws: '1.0.0' } }),
    'app/test/fixtures/npm/package-lock.json': lockOf([['ws', '1.0.0']]),
    'app/node_modules/abbrev/package.json': JSON.stringify({ dependencies: {} }),
  }
  const osv = npmOsv()
  const result = await createAudit({ fetch: osv.fetch, ...project(files), cache: new Map() }).audit(CWD)
  assert.equal(result.state, 'done')
  // lodash, installed in two folders, is asked about once; ws lives only in a test fixture.
  assert.equal(result.checked, 2)
  assert.deepEqual(result.findings.map(f => [f.name, f.isDirect]), [
    ['lodash', true],
    ['minimist', false],
  ])
})
