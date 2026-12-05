// Ruby's RubyGems: what the Gemfile declares (with its groups) and what Gemfile.lock says is installed. A port of
// narsil-check's rubygems.ts.
'use strict'

const MANIFEST = 'Gemfile'
const LOCK = 'Gemfile.lock'
const DEV_GROUPS = /:(development|test)\b/

// One `gem` line: its name, its requirements ("~> 7.1.0", ">= 1.1, < 2") and whether it names a group of its own.
// Undefined for a git, path or github source, which rubygems.org does not serve.
function parseGemLine(line) {
  const m = /^\s*gem\s*\(?\s*["']([^"']+)["']\s*(.*)$/.exec(line.split(/\s#/)[0] ?? '')
  if (!m) return undefined
  const rest = m[2]
  if (/\b(git|path|github|gitlab|bitbucket)\s*:|:(git|path|github)\s*=>/.test(rest)) return undefined
  const requirements = [...rest.matchAll(/,\s*["']([~><=!]*\s*[0-9][^"']*)["']/g)].map(r => r[1].trim())
  return { name: m[1], spec: requirements.join(', '), isDev: /\bgroups?\s*:\s*\[?[^\n]*:(development|test)\b/.test(rest) }
}

// A platform-specific lock entry keeps its version only: nokogiri (1.16.0-x86_64-linux) is 1.16.0.
function lockVersion(text) {
  return text.replace(/-(x86|x64|arm|aarch|java|universal|mingw|mswin|darwin|linux|musl)\S*$/, '')
}

// Every gem Gemfile.lock installs from rubygems.org: the specs of its GEM section (a GIT or PATH section's gems are not
// rubygems.org's).
function lockedGems(lock) {
  const locked = new Map()
  let section = ''
  let inSpecs = false
  for (const line of lock.split(/\r?\n/)) {
    if (/^\S/.test(line)) {
      section = line.trim()
      inSpecs = false
    }
    if (/^ {2}specs:\s*$/.test(line)) {
      inSpecs = section === 'GEM'
      continue
    }
    // Four spaces: a gem; six: what that gem depends on.
    const spec = inSpecs ? /^ {4}([^\s(]+) \(([^)]+)\)\s*$/.exec(line) : null
    if (spec && !locked.has(spec[1])) locked.set(spec[1], lockVersion(spec[2]))
  }
  return locked
}

function parseGemfile(files) {
  const text = files[MANIFEST]
  if (text === undefined) return []
  const locked = lockedGems(files[LOCK] ?? '')
  const deps = []
  // The groups each open `group ... do` block names, innermost last.
  const blocks = []
  for (const line of text.split(/\r?\n/)) {
    const opened = /^\s*group\b(.*)\bdo\s*(\|.*\|)?\s*$/.exec(line)
    if (opened) {
      blocks.push(DEV_GROUPS.test(opened[1]))
      continue
    }
    if (/^\s*(platforms?|source|install_if)\b.*\bdo\s*(\|.*\|)?\s*$/.test(line)) {
      blocks.push(blocks[blocks.length - 1] ?? false)
      continue
    }
    if (/^\s*end\s*$/.test(line)) {
      blocks.pop()
      continue
    }
    const gem = parseGemLine(line)
    if (!gem || deps.some(d => d.name === gem.name)) continue
    const isDev = gem.isDev || blocks.some(Boolean)
    deps.push({ name: gem.name, spec: gem.spec, isDev, installed: locked.get(gem.name) })
  }
  return deps
}

/** @type {import('../adapter.cjs').Adapter} */
const RUBYGEMS = {
  id: 'rubygems',
  label: 'RubyGems',
  manifests: [MANIFEST],
  lockfiles: [LOCK],
  parse: parseGemfile,
  treeOf: files => [...lockedGems(files[LOCK] ?? '')].map(([name, version]) => ({ name, version })),
}

module.exports = { RUBYGEMS, parseGemLine, lockVersion, lockedGems, parseGemfile }
