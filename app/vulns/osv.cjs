// Known vulnerabilities from OSV.dev, one source for every ecosystem: the batch query for the project's packages, each
// advisory's severity and fixing version, and advisories that are one issue under two ids merged. A port of
// narsil-check's osv.ts. Pure: audit.cjs fetches.
'use strict'

const { compare, parseVersion } = require('./semver.cjs')

/**
 * @typedef {'npm' | 'pypi' | 'go' | 'cargo' | 'pub' | 'maven' | 'nuget' | 'rubygems' | 'swiftpm' | 'gradle-wrapper' | 'actions'} Ecosystem
 * @typedef {'critical' | 'high' | 'moderate' | 'low' | 'unknown'} Severity
 * @typedef {{ id: string, aliases: string[], summary: string, severity: Severity, fixed?: string }} Vuln
 * @typedef {{ name: string, display?: string, ecosystem: Ecosystem, version: string, isDirect: boolean, vulns: Vuln[] }} Finding
 * @typedef {{ name: string, version: string, ecosystem: Ecosystem, isDirect: boolean, display?: string }} Package
 */

const OSV_BATCH = 'https://api.osv.dev/v1/querybatch'
const OSV_VULN = 'https://api.osv.dev/v1/vulns/'
// OSV takes at most 1000 queries per batch.
const BATCH_SIZE = 500

// Each ecosystem as OSV names it.
const OSV_ECOSYSTEM = {
  npm: 'npm',
  pypi: 'PyPI',
  go: 'Go',
  cargo: 'crates.io',
  pub: 'Pub',
  maven: 'Maven',
  nuget: 'NuGet',
  rubygems: 'RubyGems',
  swiftpm: 'SwiftURL',
  actions: 'GitHub Actions',
  // OSV has no such ecosystem, and one unknown name fails the whole batch.
  'gradle-wrapper': '',
}

// A package's name as OSV knows it: a Swift package is its URL with no scheme (github.com/vapor/vapor).
/** @param {Ecosystem} ecosystem @param {string} name */
function osvName(ecosystem, name) {
  return ecosystem === 'swiftpm' ? name.replace(/^\w+:\/\//, '').replace(/\.git$/, '') : name
}

/** @param {Package[]} packages */
function batchBody(packages) {
  return JSON.stringify({
    queries: packages.map(p => ({ package: { name: osvName(p.ecosystem, p.name), ecosystem: OSV_ECOSYSTEM[p.ecosystem] }, version: p.version })),
  })
}

// The ids of the advisories each query of a batch answered, in order.
/** @param {string} text @returns {{ id: string, modified: string }[][]} */
function batchIds(text) {
  const results = JSON.parse(text).results ?? []
  return results.map(r => (r.vulns ?? []).filter(v => typeof v.id === 'string').map(v => ({ id: v.id, modified: typeof v.modified === 'string' ? v.modified : '' })))
}

// CVSS v3.x base score from its vector, as FIRST's specification computes it.
const WEIGHTS = {
  AV: { N: 0.85, A: 0.62, L: 0.55, P: 0.2 },
  AC: { L: 0.77, H: 0.44 },
  UI: { N: 0.85, R: 0.62 },
  C: { H: 0.56, L: 0.22, N: 0 },
  I: { H: 0.56, L: 0.22, N: 0 },
  A: { H: 0.56, L: 0.22, N: 0 },
}

function roundUp(n) {
  const i = Math.round(n * 100000)
  return i % 10000 === 0 ? i / 100000 : (Math.floor(i / 10000) + 1) / 10
}

/** @param {string} vector @returns {number | undefined} */
function cvss3Score(vector) {
  if (!/^CVSS:3\.[01]\//.test(vector)) return undefined
  const m = {}
  for (const part of vector.split('/').slice(1)) {
    const [k, v] = part.split(':')
    if (k && v) m[k] = v
  }
  const scope = m.S
  const pr = m.PR === 'N' ? 0.85 : m.PR === 'L' ? (scope === 'C' ? 0.68 : 0.62) : m.PR === 'H' ? (scope === 'C' ? 0.5 : 0.27) : undefined
  const get = k => WEIGHTS[k]?.[m[k] ?? '']
  const [av, ac, ui, c, i, a] = [get('AV'), get('AC'), get('UI'), get('C'), get('I'), get('A')]
  if ([av, ac, ui, c, i, a, pr].some(x => x === undefined) || (scope !== 'U' && scope !== 'C')) return undefined
  const iss = 1 - (1 - c) * (1 - i) * (1 - a)
  const impact = scope === 'U' ? 6.42 * iss : 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15
  if (impact <= 0) return 0
  const exploitability = 8.22 * av * ac * pr * ui
  return scope === 'U' ? roundUp(Math.min(impact + exploitability, 10)) : roundUp(Math.min(1.08 * (impact + exploitability), 10))
}

// CVSS's bands: 9.0 critical, 7.0 high, 4.0 moderate, above 0 low.
/** @param {number} score @returns {Severity} */
function severityOfScore(score) {
  return score >= 9 ? 'critical' : score >= 7 ? 'high' : score >= 4 ? 'moderate' : score > 0 ? 'low' : 'unknown'
}

// The advisory's own rating (GitHub's CRITICAL, HIGH, MODERATE, LOW), else its CVSS v3 vector's score.
/** @param {object} advisory @returns {Severity} */
function severityOf(advisory) {
  const named = [advisory.database_specific?.severity, ...(advisory.affected ?? []).flatMap(a => [a.database_specific?.severity, a.ecosystem_specific?.severity])].find(s => typeof s === 'string')
  const word = named?.toLowerCase()
  if (word === 'critical') return 'critical'
  if (word === 'high') return 'high'
  if (word === 'moderate' || word === 'medium') return 'moderate'
  if (word === 'low') return 'low'
  for (const s of advisory.severity ?? []) {
    const score = typeof s.score === 'string' ? cvss3Score(s.score) : undefined
    if (score !== undefined) return severityOfScore(score)
  }
  return 'unknown'
}

function sameName(ecosystem, a, b) {
  const norm = s => (ecosystem === 'pypi' ? s.toLowerCase().replace(/[-_.]+/g, '-') : ecosystem === 'nuget' ? s.toLowerCase() : s)
  return norm(a) === norm(b)
}

// The lowest version that fixes the advisory past the installed one, from its affected ranges for this package.
/** @param {object} advisory @param {Package} pkg @returns {string | undefined} */
function fixedFor(advisory, pkg) {
  const installed = parseVersion(pkg.version)
  const name = osvName(pkg.ecosystem, pkg.name)
  const fixes = []
  for (const a of advisory.affected ?? []) {
    if (typeof a.package?.name !== 'string' || !sameName(pkg.ecosystem, a.package.name, name)) continue
    for (const r of a.ranges ?? []) for (const e of r.events ?? []) if (typeof e.fixed === 'string') fixes.push(e.fixed.replace(/^v/, ''))
  }
  const above = fixes
    .map(f => ({ f, v: parseVersion(f) }))
    .filter(x => x.v && (!installed || compare(x.v, installed) > 0))
    .sort((x, y) => compare(x.v, y.v))
  return above[0]?.f ?? (installed ? undefined : fixes[0])
}

/** @param {object} advisory @param {Package} pkg @returns {Vuln} */
function vulnOf(advisory, pkg) {
  const id = typeof advisory.id === 'string' ? advisory.id : 'unknown'
  const aliases = Array.isArray(advisory.aliases) ? advisory.aliases.filter(a => typeof a === 'string') : []
  const raw = typeof advisory.summary === 'string' && advisory.summary.trim() ? advisory.summary : typeof advisory.details === 'string' ? advisory.details.split('\n')[0] ?? '' : ''
  const vuln = { id, aliases, summary: raw.trim().slice(0, 300), severity: severityOf(advisory) }
  const fixed = fixedFor(advisory, pkg)
  if (fixed) vuln.fixed = fixed
  return vuln
}

/** @type {Severity[]} */
const SEVERITIES = ['critical', 'high', 'moderate', 'low', 'unknown']

// Advisories that are one issue under two ids (GHSA-x and PYSEC-y that alias each other) count once, the GHSA kept for
// its rating.
/** @param {Vuln[]} vulns @returns {Vuln[]} */
function mergeVulns(vulns) {
  const out = []
  for (const v of [...vulns].sort((a, b) => Number(b.id.startsWith('GHSA-')) - Number(a.id.startsWith('GHSA-')))) {
    const names = new Set([v.id, ...v.aliases])
    const twin = out.find(o => names.has(o.id) || o.aliases.some(a => names.has(a)))
    if (!twin) {
      out.push({ ...v })
      continue
    }
    if (twin.severity === 'unknown' && v.severity !== 'unknown') twin.severity = v.severity
    if (!twin.fixed && v.fixed) twin.fixed = v.fixed
  }
  return out.sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || a.id.localeCompare(b.id))
}

/** @param {Vuln[]} vulns @returns {Severity} */
function worstOf(vulns) {
  return SEVERITIES.find(s => vulns.some(v => v.severity === s)) ?? 'unknown'
}

module.exports = {
  OSV_BATCH,
  OSV_VULN,
  BATCH_SIZE,
  OSV_ECOSYSTEM,
  SEVERITIES,
  osvName,
  batchBody,
  batchIds,
  cvss3Score,
  severityOfScore,
  severityOf,
  fixedFor,
  vulnOf,
  mergeVulns,
  worstOf,
}
