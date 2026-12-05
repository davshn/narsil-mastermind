// Version arithmetic shared by every ecosystem: parsing, comparing, the kind of jump between two versions and
// whether a version meets a range. A port of narsil-check's semver.ts. Pure functions over plain values.
'use strict'

/**
 * `rest` holds the parts past the third that RubyGems and NuGet use (Rails 8.1.4.1); absent for three or fewer.
 * @typedef {{ major: number, minor: number, patch: number, pre: string, rest?: number[] }} Version
 * @typedef {'none' | 'patch' | 'minor' | 'major'} Bump
 */

// A Maven qualifier may follow a dot instead of a dash: 5.6.15.Final.
const VERSION = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?((?:\.\d+)*)(?:[-.]([0-9A-Za-z][0-9A-Za-z.-]*))?(?:\+[0-9A-Za-z.-]+)?$/

/** @param {string} text @returns {Version | undefined} */
function parseVersion(text) {
  const m = VERSION.exec(text.trim())
  if (!m) return undefined
  const v = { major: Number(m[1]), minor: Number(m[2] ?? 0), patch: Number(m[3] ?? 0), pre: m[5] ?? '' }
  if (m[4]) v.rest = m[4].slice(1).split('.').map(Number)
  return v
}

/** @param {Version} a @param {Version} b */
function compare(a, b) {
  if (a.major !== b.major) return a.major - b.major
  if (a.minor !== b.minor) return a.minor - b.minor
  if (a.patch !== b.patch) return a.patch - b.patch
  const ar = a.rest ?? []
  const br = b.rest ?? []
  for (let n = 0; n < Math.max(ar.length, br.length); n++) {
    const d = (ar[n] ?? 0) - (br[n] ?? 0)
    if (d !== 0) return d
  }
  // A prerelease comes before its release.
  if (a.pre === b.pre) return 0
  if (a.pre === '') return 1
  if (b.pre === '') return -1
  return a.pre < b.pre ? -1 : 1
}

// Below 1.0.0 a minor is a breaking change (0.3 -> 0.4) and below 0.1.0 so is a patch, as npm's caret ranges treat them.
/** @param {Version} from @param {Version} to @returns {Bump} */
function bumpOf(from, to) {
  if (compare(to, from) <= 0) return 'none'
  if (to.major !== from.major) return 'major'
  if (to.minor !== from.minor) return from.major === 0 ? 'major' : 'minor'
  if (to.patch !== from.patch) return from.major === 0 && from.minor === 0 ? 'major' : 'patch'
  return 'patch'
}

// The version a range is written from: "^1.2.3" -> 1.2.3. Undefined for what names no version (a tag, a path, a git or
// workspace link, "*").
/** @param {string} spec @returns {Version | undefined} */
function baseOf(spec) {
  const s = spec.trim()
  if (/^(workspace|file|link|git|git\+\w+|https?|npm|github):/.test(s) || s.includes('/')) return undefined
  const first = s.split(/\s*\|\|\s*/)[0]?.split(/\s+/)[0] ?? ''
  return parseVersion(first.replace(/^(\^|~|>=|<=|>|<|=)/, ''))
}

// Whether `version` meets `range`, as npm reads ranges: sets joined by ||, each a list of comparators that must all hold,
// with ^, ~, <, <=, >, >=, =, hyphen ranges, partial versions and "*". A comparator it cannot read is taken as met, so
// an unknown range never raises a false alarm.
/** @param {Version} version @param {string} range */
function satisfies(version, range) {
  const sets = range.trim() === '' ? ['*'] : range.split(/\s*\|\|\s*/)
  return sets.some(set => comparators(set).every(c => meets(version, c)))
}

/** @param {string} text @returns {{ major?: number, minor?: number, patch?: number, pre: string } | undefined} */
function partial(text) {
  const m = /^v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(text.trim())
  if (!m) return undefined
  const num = s => (s === undefined || /^[xX*]$/.test(s) ? undefined : Number(s))
  const major = num(m[1])
  const minor = major === undefined ? undefined : num(m[2])
  const patch = minor === undefined ? undefined : num(m[3])
  return { major, minor, patch, pre: m[4] ?? '' }
}

const full = p => ({ major: p.major ?? 0, minor: p.minor ?? 0, patch: p.patch ?? 0, pre: p.pre })

// The comparators of one set, a hyphen range spelled as two.
function comparators(set) {
  const hyphen = /^\s*(\S+)\s+-\s+(\S+)\s*$/.exec(set)
  if (hyphen) return [`>=${hyphen[1]}`, `<=${hyphen[2]}`]
  // ">= 1.2" is ">=1.2": an operator may stand apart from its version.
  return set.trim().replace(/(\^|~|>=|<=|>|<|=)\s+/g, '$1').split(/\s+/).filter(Boolean)
}

// The version just past a partial one: "9" -> 10.0.0, "9.2" -> 9.3.0.
function above(p) {
  if (p.major === undefined) return undefined
  if (p.minor === undefined) return { major: p.major + 1, minor: 0, patch: 0, pre: '' }
  if (p.patch === undefined) return { major: p.major, minor: p.minor + 1, patch: 0, pre: '' }
  return undefined
}

function meets(v, comparator) {
  const op = /^(\^|~|>=|<=|>|<|=)?/.exec(comparator)?.[1] ?? ''
  const p = partial(comparator.slice(op.length))
  if (!p) return true
  if (p.major === undefined) return true
  const base = full(p)
  const atLeast = compare(v, base) >= 0
  switch (op) {
    case '>=':
      return atLeast
    case '>':
      // ">9" means past every 9.x.
      return above(p) ? compare(v, above(p)) >= 0 : compare(v, base) > 0
    case '<':
      return compare(v, base) < 0
    case '<=': {
      const next = above(p)
      return next ? compare(v, next) < 0 : compare(v, base) <= 0
    }
    case '~': {
      const end = p.minor === undefined ? { major: base.major + 1, minor: 0, patch: 0, pre: '' } : { major: base.major, minor: base.minor + 1, patch: 0, pre: '' }
      return atLeast && compare(v, end) < 0
    }
    case '^': {
      if (!atLeast) return false
      if (base.major > 0 || p.minor === undefined) return v.major === base.major
      if (base.minor > 0 || p.patch === undefined) return v.major === 0 && v.minor === base.minor
      return v.major === 0 && v.minor === 0 && v.patch === base.patch
    }
    default: {
      // A bare or "=" partial version is the range it spells: "9" is 9.x.
      const next = above(p)
      return next ? atLeast && compare(v, next) < 0 : compare(v, base) === 0
    }
  }
}

/** @param {Version} v */
function show(v) {
  return `${v.major}.${v.minor}.${v.patch}${v.rest ? `.${v.rest.join('.')}` : ''}${v.pre ? `-${v.pre}` : ''}`
}

module.exports = { parseVersion, compare, bumpOf, baseOf, satisfies, show }
