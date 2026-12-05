// Go modules: what go.mod requires. A port of narsil-check's golang.ts.
'use strict'

const MANIFEST = 'go.mod'
const SUM = 'go.sum'

// The direct requirements of go.mod: `require x v1.2.3` and `require ( ... )` blocks, leaving out what is only
// `// indirect` and what a `replace` directive points elsewhere.
function parseGoMod(files, withIndirect = false) {
  const text = files[MANIFEST]
  if (text === undefined) return []
  const replaced = new Set()
  const required = []
  let block
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (block && line === ')') {
      block = undefined
      continue
    }
    const opened = /^(require|replace)\s*\($/.exec(line)
    if (opened) {
      block = opened[1]
      continue
    }
    const single = /^(require|replace)\s+(.+)$/.exec(line)
    const kind = single ? single[1] : block
    const body = single ? single[2] : block ? line : ''
    if (!kind || !body || body.startsWith('//')) continue
    if (kind === 'replace') {
      replaced.add(body.split(/\s+/)[0])
      continue
    }
    if (!withIndirect && /\/\/\s*indirect\b/.test(body)) continue
    const [path, version] = body.replace(/\s*\/\/.*$/, '').split(/\s+/)
    if (path && version) required.push({ name: path, spec: version, isDev: false, installed: version.replace(/^v/, '') })
  }
  return required.filter(d => !replaced.has(d.name))
}

/** @type {import('../adapter.cjs').Adapter} */
const GO = {
  id: 'go',
  label: 'Go',
  manifests: [MANIFEST],
  lockfiles: [SUM],
  parse: files => parseGoMod(files),
  // Every module go.mod requires, the indirect ones too: what the build uses.
  treeOf: files => parseGoMod(files, true).map(d => ({ name: d.name, version: d.spec.replace(/^v/, '') })),
}

module.exports = { GO, parseGoMod }
