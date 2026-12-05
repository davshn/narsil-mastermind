// Swift's Package Manager: the packages Package.swift and an Xcode app's project.pbxproj declare, and the versions
// Package.resolved pins. A package is its git URL. A port of narsil-check's swiftpm.ts.
'use strict'

const MANIFEST = 'Package.swift'
const RESOLVED = 'Package.resolved'
const PBXPROJ_GLOB = '**/*.xcodeproj/project.pbxproj'
const RESOLVED_GLOBS = [`**/*.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/${RESOLVED}`, `**/*.xcworkspace/xcshareddata/swiftpm/${RESOLVED}`]

// A package URL as one name: lower-case host, no ".git", no trailing slash, so https://github.com/Alamofire/Alamofire.git
// and its spelling in Package.resolved meet.
function canonicalUrl(url) {
  const trimmed = url.trim().replace(/\/+$/, '').replace(/\.git$/, '')
  return trimmed.replace(/^(\w+:\/\/)([^/]+)/, (_, scheme, host) => `${scheme}${host.toLowerCase()}`)
}

// A package's short name: the last segment of its URL.
function packageName(url) {
  return canonicalUrl(url).split('/').pop() ?? url
}

// Each `.package(...)` call's text, its parentheses balanced, so a nested `.upToNextMajor(from: "1.0.0")` stays inside.
function packageCalls(text) {
  const calls = []
  for (const m of text.matchAll(/\.package\s*\(/g)) {
    let depth = 1
    let i = m.index + m[0].length
    const start = i
    for (; i < text.length && depth > 0; i++) {
      if (text[i] === '(') depth++
      else if (text[i] === ')') depth--
      else if (text[i] === '"') {
        // A string's parentheses are not the call's; an unclosed one ends it.
        const close = text.indexOf('"', i + 1)
        if (close < 0) break
        i = close
      }
    }
    calls.push(text.slice(start, i - 1))
  }
  return calls
}

// The lowest version a requirement allows: from: "1.2.0", .upToNextMajor(from:), .upToNextMinor(from:), exact:, .exact()
// and "1.0.0"..<"2.0.0". Undefined for a branch, a revision or a path.
function minimumOf(requirement) {
  if (/\b(branch|revision|path)\s*:/.test(requirement)) return undefined
  return /(?:from|exact)\s*:\s*"([^"]+)"/.exec(requirement)?.[1] ?? /\.exact\s*\(\s*"([^"]+)"/.exec(requirement)?.[1] ?? /"([0-9][^"]*)"\s*\.\.[.<]/.exec(requirement)?.[1]
}

function parsePackageSwift(text, path) {
  const deps = []
  for (const call of packageCalls(text)) {
    const url = /\burl\s*:\s*"([^"]+)"/.exec(call)?.[1]
    const minimum = minimumOf(call)
    if (!url || !minimum) continue
    deps.push({ name: canonicalUrl(url), spec: minimum, isDev: false, display: packageName(url), source: `file:${path}`, ...(/\bexact\s*:|\.exact\s*\(/.test(call) ? { isExact: true } : {}) })
  }
  return deps
}

// An Xcode app's packages: each XCRemoteSwiftPackageReference with a version requirement (a branch or revision one is
// left out).
function parsePbxproj(text, path) {
  const deps = []
  for (const m of text.matchAll(/isa\s*=\s*XCRemoteSwiftPackageReference;\s*repositoryURL\s*=\s*"?([^";]+)"?;\s*requirement\s*=\s*\{([^}]*)\}/g)) {
    const url = m[1]
    const requirement = m[2]
    if (/kind\s*=\s*(branch|revision)\b/.test(requirement)) continue
    const minimum = /(?:minimumVersion|version)\s*=\s*"?([0-9][^";]*)"?;/.exec(requirement)?.[1]
    if (minimum) deps.push({ name: canonicalUrl(url), spec: minimum, isDev: false, display: packageName(url), source: `file:${path}`, ...(/kind\s*=\s*exactVersion\b/.test(requirement) ? { isExact: true } : {}) })
  }
  return deps
}

// What Package.resolved pins, by canonical URL: version 1's object.pins with repositoryURL, versions 2 and 3's pins with
// location.
function resolvedVersions(text) {
  const pins = new Map()
  try {
    const json = JSON.parse(text)
    for (const p of json.pins ?? json.object?.pins ?? []) {
      const url = typeof p.location === 'string' ? p.location : typeof p.repositoryURL === 'string' ? p.repositoryURL : undefined
      if (url && typeof p.state?.version === 'string') pins.set(canonicalUrl(url), p.state.version)
    }
  } catch {
    // An unreadable Package.resolved: versions come from the requirements.
  }
  return pins
}

function pinsOf(files) {
  const pins = new Map()
  for (const [path, text] of Object.entries(files)) if (path.endsWith(RESOLVED)) for (const [url, v] of resolvedVersions(text)) pins.set(url, v)
  return pins
}

function parseSwiftpm(files) {
  const pins = pinsOf(files)
  const deps = []
  for (const [path, text] of Object.entries(files)) {
    const found = path === MANIFEST || path.endsWith(`/${MANIFEST}`) ? parsePackageSwift(text, path) : path.endsWith('project.pbxproj') ? parsePbxproj(text, path) : []
    for (const d of found) if (!deps.some(e => e.name === d.name)) deps.push({ ...d, installed: pins.get(d.name) ?? d.spec })
  }
  return deps
}

/** @type {import('../adapter.cjs').Adapter} */
const SWIFTPM = {
  id: 'swiftpm',
  label: 'SwiftPM',
  manifests: [MANIFEST],
  globs: [PBXPROJ_GLOB, ...RESOLVED_GLOBS],
  lockfiles: [RESOLVED],
  parse: parseSwiftpm,
  // Every package Package.resolved pins, wherever it is.
  treeOf: files => [...pinsOf(files)].map(([name, version]) => ({ name, version })),
}

module.exports = { SWIFTPM, canonicalUrl, packageName, minimumOf, parsePackageSwift, parsePbxproj, resolvedVersions, parseSwiftpm }
