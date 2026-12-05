// GitHub Actions: each `uses:` of a workflow with a whole version, pinned to a tag (@v6.1.0) or to a commit with its
// version in a comment (@b843ebf... # v6.1.0). A moving tag (@v6) or a branch says nothing to check. A port of
// narsil-check's actions.ts.
'use strict'

const GLOBS = ['.github/workflows/*.yml', '.github/workflows/*.yaml', '.github/actions/*/action.yml', '.github/actions/*/action.yaml']

const COMMIT = /^[0-9a-f]{40}$/i

// One `uses:` line: its lead, owner/repo, a sub-action's path, the ref, a closing quote and a trailing comment.
const USES = /^([ \t]*(?:-[ \t]+)?uses:[ \t]*["']?)([\w.-]+\/[\w.-]+)(\/[^@\s"']*)?@([^\s"'#]+)(["']?)([ \t]*#[^\r\n]*)?/gm

function versionIn(ref, comment = '') {
  if (COMMIT.test(ref)) return /^[ \t]*#[ \t]*(?:tag[=:][ \t]*)?v?(\d+\.\d+(?:\.\d+)*)\b/.exec(comment)?.[1]
  return /^v?(\d+\.\d+\.\d+)$/.exec(ref)?.[1]
}

// One row per action: the first version found.
function parseWorkflows(files) {
  const deps = []
  for (const [path, text] of Object.entries(files)) {
    for (const m of text.matchAll(USES)) {
      const name = m[2]
      const version = versionIn(m[4], m[6])
      if (version && !deps.some(d => d.name === name)) deps.push({ name, spec: version, isDev: false, installed: version, source: `file:${path}` })
    }
  }
  return deps
}

/** @type {import('../adapter.cjs').Adapter} */
const ACTIONS = {
  id: 'actions',
  label: 'GitHub Actions',
  manifests: [],
  globs: GLOBS,
  lockfiles: [],
  parse: parseWorkflows,
}

module.exports = { ACTIONS, parseWorkflows }
