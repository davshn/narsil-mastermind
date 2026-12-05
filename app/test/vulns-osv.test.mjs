// The pure parts of the vulnerability audit: version arithmetic and what OSV's records are read as.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import semver from '../vulns/semver.cjs'
import osv from '../vulns/osv.cjs'

const { parseVersion, compare, baseOf, satisfies, bumpOf, show } = semver
const { batchBody, batchIds, BATCH_SIZE, cvss3Score, severityOf, severityOfScore, fixedFor, vulnOf, mergeVulns, worstOf, osvName } = osv

const pkg = (name, version, ecosystem = 'npm') => ({ name, version, ecosystem, isDirect: true })

test('versions parse with a v, a prerelease, build metadata and the extra parts of RubyGems and NuGet', () => {
  assert.deepEqual(parseVersion('v1.2.3-beta.1+build5'), { major: 1, minor: 2, patch: 3, pre: 'beta.1' })
  assert.deepEqual(parseVersion('8.1.4.1'), { major: 8, minor: 1, patch: 4, pre: '', rest: [1] })
  assert.deepEqual(parseVersion('5.6.15.Final'), { major: 5, minor: 6, patch: 15, pre: 'Final' })
  assert.equal(parseVersion('not a version'), undefined)
})

test('versions compare by part, a prerelease before its release', () => {
  const v = text => parseVersion(text)
  assert.ok(compare(v('1.10.0'), v('1.9.9')) > 0)
  assert.ok(compare(v('2.0.0'), v('2.0.0-rc.1')) > 0)
  assert.ok(compare(v('1.0.0-alpha'), v('1.0.0-beta')) < 0)
  assert.ok(compare(v('8.1.4.1'), v('8.1.4')) > 0)
  assert.equal(compare(v('1.2.3'), v('1.2.3')), 0)
})

test('baseOf reads the version a range is written from and nothing for links and tags', () => {
  assert.equal(show(baseOf('^1.2.3')), '1.2.3')
  assert.equal(show(baseOf('>=4.8.4 <6.1.0')), '4.8.4')
  assert.equal(baseOf('workspace:*'), undefined)
  assert.equal(baseOf('github:user/repo'), undefined)
  assert.equal(baseOf('latest'), undefined)
})

test('satisfies reads npm ranges and takes a range it cannot read as met', () => {
  const v = parseVersion('1.4.2')
  assert.equal(satisfies(v, '^1.2.0'), true)
  assert.equal(satisfies(v, '^2.0.0'), false)
  assert.equal(satisfies(v, '~1.4.0'), true)
  assert.equal(satisfies(v, '~1.3.0'), false)
  assert.equal(satisfies(v, '>=1.0.0 <1.4.0'), false)
  assert.equal(satisfies(v, '1.x || 3'), true)
  assert.equal(satisfies(v, '1 - 2'), true)
  assert.equal(satisfies(v, 'weird'), true)
  assert.equal(bumpOf(parseVersion('0.3.1'), parseVersion('0.4.0')), 'major')
  assert.equal(bumpOf(parseVersion('1.3.1'), parseVersion('1.4.0')), 'minor')
})

test('severityOf prefers the advisory own rating, in GitHub words or in the affected entries', () => {
  assert.equal(severityOf({ database_specific: { severity: 'CRITICAL' } }), 'critical')
  assert.equal(severityOf({ database_specific: { severity: 'HIGH' } }), 'high')
  assert.equal(severityOf({ database_specific: { severity: 'MODERATE' } }), 'moderate')
  assert.equal(severityOf({ database_specific: { severity: 'medium' } }), 'moderate')
  assert.equal(severityOf({ database_specific: { severity: 'LOW' } }), 'low')
  assert.equal(severityOf({ affected: [{ ecosystem_specific: { severity: 'High' } }] }), 'high')
})

test('severityOf falls back on the CVSS v3 vector score, and is unknown with neither', () => {
  // 9.8 is the textbook network, no-privilege, no-interaction, full-impact vector.
  assert.equal(cvss3Score('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H'), 9.8)
  assert.equal(cvss3Score('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N'), 0)
  assert.equal(cvss3Score('CVSS:3.0/AV:N/AC:L/PR:L/UI:R/S:C/C:L/I:L/A:N'), 5.4)
  assert.equal(cvss3Score('CVSS:2.0/AV:N'), undefined)
  assert.equal(cvss3Score('garbage'), undefined)
  assert.equal(severityOf({ severity: [{ type: 'CVSS_V3', score: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' }] }), 'critical')
  assert.equal(severityOf({ severity: [{ type: 'CVSS_V3', score: 'CVSS:3.1/AV:L/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' }] }), 'high')
  assert.equal(severityOf({ severity: [{ type: 'CVSS_V3', score: 'CVSS:3.0/AV:N/AC:L/PR:L/UI:R/S:C/C:L/I:L/A:N' }] }), 'moderate')
  assert.equal(severityOf({ severity: [{ type: 'CVSS_V3', score: 'CVSS:3.1/AV:P/AC:H/PR:H/UI:R/S:U/C:L/I:N/A:N' }] }), 'low')
  assert.equal(severityOf({ severity: [{ type: 'CVSS_V2', score: 'AV:N/AC:L' }] }), 'unknown')
  assert.equal(severityOf({}), 'unknown')
})

test('the severity bands are 9 critical, 7 high, 4 moderate, above 0 low', () => {
  assert.deepEqual([9, 8.9, 7, 6.9, 4, 3.9, 0.1, 0].map(severityOfScore), ['critical', 'high', 'high', 'moderate', 'moderate', 'low', 'low', 'unknown'])
})

test('fixedFor names the lowest fixing version above the installed one, for this package only', () => {
  const advisory = {
    affected: [
      { package: { name: 'lodash', ecosystem: 'npm' }, ranges: [{ events: [{ introduced: '0' }, { fixed: '4.17.12' }] }, { events: [{ fixed: 'v4.17.21' }] }] },
      { package: { name: 'other', ecosystem: 'npm' }, ranges: [{ events: [{ fixed: '9.9.9' }] }] },
    ],
  }
  assert.equal(fixedFor(advisory, pkg('lodash', '4.17.4')), '4.17.12')
  assert.equal(fixedFor(advisory, pkg('lodash', '4.17.15')), '4.17.21')
  assert.equal(fixedFor(advisory, pkg('lodash', '4.17.21')), undefined)
  // A version it cannot read: the first fix there is.
  assert.equal(fixedFor(advisory, pkg('lodash', 'nightly')), '4.17.12')
})

test('fixedFor matches a PyPI name by its normalized form and a Swift URL by its OSV name', () => {
  const py = { affected: [{ package: { name: 'Django_Thing' }, ranges: [{ events: [{ fixed: '2.0' }] }] }] }
  assert.equal(fixedFor(py, pkg('django-thing', '1.0', 'pypi')), '2.0')
  assert.equal(osvName('swiftpm', 'https://github.com/vapor/vapor.git'), 'github.com/vapor/vapor')
  assert.equal(osvName('npm', 'x'), 'x')
})

test('vulnOf keeps the id, aliases, a summary of at most 300 characters or the first details line, the severity and the fix', () => {
  const v = vulnOf({ id: 'GHSA-aaaa', aliases: ['CVE-1', 7], summary: '  Bad thing  ', database_specific: { severity: 'HIGH' }, affected: [{ package: { name: 'x' }, ranges: [{ events: [{ fixed: '2.0.0' }] }] }] }, pkg('x', '1.0.0'))
  assert.deepEqual(v, { id: 'GHSA-aaaa', aliases: ['CVE-1'], summary: 'Bad thing', severity: 'high', fixed: '2.0.0' })
  assert.equal(vulnOf({ id: 'X', details: 'first line\nsecond' }, pkg('x', '1.0.0')).summary, 'first line')
  assert.equal(vulnOf({ id: 'X', summary: 'a'.repeat(400) }, pkg('x', '1.0.0')).summary.length, 300)
  assert.equal('fixed' in vulnOf({ id: 'X' }, pkg('x', '1.0.0')), false)
})

test('mergeVulns counts one issue under two ids once, keeps the GHSA, fills what it lacks and sorts worst first', () => {
  const merged = mergeVulns([
    { id: 'PYSEC-1', aliases: ['GHSA-b', 'CVE-1'], summary: 'py', severity: 'high', fixed: '1.2.0' },
    { id: 'GHSA-b', aliases: ['CVE-1'], summary: 'gh', severity: 'unknown' },
    { id: 'GHSA-z', aliases: [], summary: 'other', severity: 'critical' },
    { id: 'GHSA-low', aliases: [], summary: 'low', severity: 'low' },
  ])
  assert.deepEqual(merged.map(v => v.id), ['GHSA-z', 'GHSA-b', 'GHSA-low'])
  const twin = merged.find(v => v.id === 'GHSA-b')
  assert.equal(twin.severity, 'high')
  assert.equal(twin.fixed, '1.2.0')
  assert.equal(twin.summary, 'gh')
})

test('worstOf is the most severe of a list and unknown for an empty one', () => {
  assert.equal(worstOf([{ severity: 'low' }, { severity: 'high' }]), 'high')
  assert.equal(worstOf([]), 'unknown')
})

test('batchBody names each package with its OSV ecosystem and version', () => {
  const body = JSON.parse(batchBody([pkg('lodash', '4.17.4'), pkg('Django', '3.0', 'pypi'), pkg('github.com/a/b', '1.0.0', 'go'), pkg('https://github.com/x/y.git', '2.0.0', 'swiftpm')]))
  assert.deepEqual(body.queries, [
    { package: { name: 'lodash', ecosystem: 'npm' }, version: '4.17.4' },
    { package: { name: 'Django', ecosystem: 'PyPI' }, version: '3.0' },
    { package: { name: 'github.com/a/b', ecosystem: 'Go' }, version: '1.0.0' },
    { package: { name: 'github.com/x/y', ecosystem: 'SwiftURL' }, version: '2.0.0' },
  ])
  assert.equal(BATCH_SIZE, 500)
})

test('batchIds lists each query answer in order, with the modified stamp, ignoring malformed entries', () => {
  const ids = batchIds(JSON.stringify({ results: [{ vulns: [{ id: 'A', modified: 't1' }, { id: 5 }, { id: 'B' }] }, {}, { vulns: [] }] }))
  assert.deepEqual(ids, [[{ id: 'A', modified: 't1' }, { id: 'B', modified: '' }], [], []])
  assert.deepEqual(batchIds('{}'), [])
})
