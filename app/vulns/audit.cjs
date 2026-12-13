// The vulnerability audit of a project folder, as narsil-check runs it: find the ecosystems the folder uses, list every
// package its lockfiles install (the declared ones where there is no lockfile), ask OSV.dev about all of them in
// batches, read each advisory once and give back the packages that have known vulnerabilities, worst first.
// Nothing is touched but through the four things createAudit is given, so tests run without a network or a disk.
'use strict'

const { execFile } = require('node:child_process')
const { readFile: readFileAsync } = require('node:fs/promises')
const { join, posix } = require('node:path')

const { globRegex, manifestOf } = require('./adapter.cjs')
const { ADAPTERS } = require('./ecosystems/index.cjs')
const { BATCH_SIZE, OSV_BATCH, OSV_ECOSYSTEM, OSV_VULN, SEVERITIES, batchBody, batchIds, mergeVulns, vulnOf, worstOf } = require('./osv.cjs')
const { baseOf, show } = require('./semver.cjs')

// Folders never audited as a project of their own: installed packages, vendored code and test data.
const SKIPPED_DIR = /(^|\/)(node_modules|vendor|fixtures|__fixtures__|testdata|\.git)(\/|$)/

// How many advisories are read at once.
const OSV_CONCURRENCY = 8
// How long OSV has to answer one request.
const REQUEST_MS = 30 * 1000

// Runs `fn` over `items` with at most `limit` at once, keeping their order.
async function pool(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

/**
 * What the audit reads and asks, so a test can stand in for each.
 * @typedef {object} AuditDeps
 * @property {typeof fetch} fetch a WHATWG fetch
 * @property {(absPath: string) => Promise<string | undefined>} readFile a file's text, undefined when it is missing
 * @property {(cwd: string) => Promise<string[]>} listFiles the repository-relative paths git tracks or would track
 * @property {{ get: (key: string) => any, set: (key: string, value: any) => any }} cache OSV's advisories, kept between audits
 */

/**
 * @typedef {import('./osv.cjs').Finding} Finding
 * @typedef {{ state: 'done', findings: Finding[], checked: number, at: number } | { state: 'error', message: string }} AuditResult
 */

/** @param {AuditDeps} deps */
function createAudit({ fetch, readFile, listFiles, cache }) {
  // The ecosystems a folder uses, each with the files its adapter reads. `withGlobs`: also the manifests anywhere
  // in the tree, read once, from the repository's root.
  async function detected(cwd, withGlobs = true) {
    const read = new Map()
    const text = async path => {
      if (!read.has(path)) read.set(path, await readFile(join(cwd, path)))
      return read.get(path)
    }
    let tracked
    const found = []
    for (const adapter of ADAPTERS) {
      const present = []
      for (const file of [...adapter.manifests, ...adapter.lockfiles]) if ((await text(file)) !== undefined) present.push(file)
      // Manifests anywhere in the tree: the files git tracks or would track, so build output is left out.
      const globs = (adapter.globs ?? []).map(globRegex)
      if (withGlobs && globs.length > 0) {
        tracked ??= await listFiles(cwd).catch(() => [])
        for (const path of tracked) if (path && !present.includes(path) && globs.some(g => g.test(path))) present.push(path)
      }
      if (!manifestOf(adapter, present)) continue
      const files = {}
      for (const path of present) {
        const content = await text(path)
        if (content !== undefined) files[path] = content
      }
      found.push({ adapter, files })
    }
    return found
  }

  // The folders audited: the root, and every folder below it holding an ecosystem's own manifest (app/package.json,
  // a workspace), as git lists them. narsil-check reads the root only.
  async function projectFolders(cwd) {
    const names = new Set(ADAPTERS.flatMap(adapter => adapter.manifests))
    const tracked = await listFiles(cwd).catch(() => [])
    const below = new Set()
    for (const path of tracked) {
      const dir = posix.dirname(path)
      if (dir !== '.' && names.has(posix.basename(path)) && !SKIPPED_DIR.test(dir)) below.add(dir)
    }
    return [{ dir: cwd, withGlobs: true }, ...[...below].sort().map(dir => ({ dir: join(cwd, dir), withGlobs: false }))]
  }

  // What the audit asks about: every package each lockfile installs where the adapter reads one, the declared ones
  // elsewhere; a package installed in two folders once, direct if it is direct in either.
  async function auditedPackages(cwd) {
    const byKey = new Map()
    for (const { dir, withGlobs } of await projectFolders(cwd)) {
      for (const p of await folderPackages(dir, withGlobs)) {
        const key = `${p.ecosystem}|${p.name}|${p.version}`
        const seen = byKey.get(key)
        byKey.set(key, seen ? { ...seen, isDirect: seen.isDirect || p.isDirect } : p)
      }
    }
    return [...byKey.values()]
  }

  async function folderPackages(cwd, withGlobs) {
    const packages = []
    for (const { adapter, files } of await detected(cwd, withGlobs)) {
      if (!OSV_ECOSYSTEM[adapter.id]) continue
      let listed
      try {
        const declared = adapter.parse(files)
        const direct = new Map(declared.map(d => [d.name, d]))
        const tree = adapter.treeOf?.(files) ?? []
        listed =
          tree.length > 0
            ? tree.map(p => ({ name: p.name, version: p.version, isDirect: direct.has(p.name) }))
            : declared.flatMap(d => {
                const base = baseOf(d.spec)
                const version = d.installed ?? (base ? show(base) : undefined)
                return version ? [{ name: d.name, version, isDirect: true }] : []
              })
        for (const p of listed) {
          const display = direct.get(p.name)?.display
          packages.push({ ...p, ecosystem: adapter.id, ...(display ? { display } : {}) })
        }
      } catch {
        // A manifest that cannot be read leaves out its ecosystem, not the others.
      }
    }
    return packages
  }

  const request = (url, init = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_MS) })

  // One advisory's record, from the cache while OSV says it has not changed.
  async function advisoryOf(id, modified) {
    const key = `osv:${id}`
    const cached = await cache.get(key)
    if (cached && cached.modified === modified) return cached.advisory
    let advisory
    try {
      const res = await request(`${OSV_VULN}${encodeURIComponent(id)}`, { headers: { accept: 'application/json' } })
      if (!res.ok) return undefined
      advisory = JSON.parse(await res.text())
    } catch {
      return undefined
    }
    // Only what the audit reads: the full record can hold pages of details.
    const kept = {
      id: advisory.id,
      aliases: advisory.aliases,
      summary: advisory.summary,
      details: typeof advisory.details === 'string' ? advisory.details.split('\n')[0] : undefined,
      database_specific: advisory.database_specific,
      severity: advisory.severity,
      affected: advisory.affected,
    }
    await cache.set(key, { modified, advisory: kept })
    return kept
  }

  /** @param {string} cwd @returns {Promise<AuditResult>} */
  async function audit(cwd) {
    try {
      const packages = await auditedPackages(cwd)
      if (packages.length === 0) return { state: 'done', findings: [], checked: 0, at: Date.now() }
      const ids = []
      for (let i = 0; i < packages.length; i += BATCH_SIZE) {
        const res = await request(OSV_BATCH, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: batchBody(packages.slice(i, i + BATCH_SIZE)) })
        if (!res.ok) throw new Error(`OSV responded ${res.status}`)
        ids.push(...batchIds(await res.text()))
      }
      const findings = []
      await pool(
        packages.map((p, i) => ({ p, list: ids[i] ?? [] })).filter(x => x.list.length > 0),
        OSV_CONCURRENCY,
        async ({ p, list }) => {
          const vulns = []
          for (const { id, modified } of list) {
            const advisory = await advisoryOf(id, modified)
            if (advisory) vulns.push(vulnOf(advisory, p))
          }
          const merged = mergeVulns(vulns)
          if (merged.length > 0) findings.push({ name: p.name, ecosystem: p.ecosystem, version: p.version, isDirect: p.isDirect, vulns: merged, ...(p.display ? { display: p.display } : {}) })
        },
      )
      findings.sort((a, b) => SEVERITIES.indexOf(worstOf(a.vulns)) - SEVERITIES.indexOf(worstOf(b.vulns)) || Number(b.isDirect) - Number(a.isDirect) || a.name.localeCompare(b.name))
      return { state: 'done', findings, checked: packages.length, at: Date.now() }
    } catch (err) {
      return { state: 'error', message: err instanceof Error ? err.message : String(err) }
    }
  }

  return { audit }
}

// The real things for the window: Node's fetch, the disk, `git ls-files` and an in-memory advisory cache.
/** @returns {AuditDeps} */
function nodeAuditDeps() {
  return {
    fetch: globalThis.fetch,
    readFile: async path => {
      try {
        return await readFileAsync(path, 'utf8')
      } catch {
        // Missing, a folder or unreadable: the adapter does without it.
        return undefined
      }
    },
    // -z keeps a path with spaces or accents as it is. The folder is whatever a session reported, so git runs no file
    // monitor the repository's own configuration names (core.fsmonitor is a program) and writes nothing there.
    listFiles: cwd =>
      new Promise(resolve => {
        const args = ['-c', 'core.fsmonitor=false', 'ls-files', '--cached', '--others', '--exclude-standard', '-z']
        const options = { cwd, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, maxBuffer: 64 * 1024 * 1024, timeout: 2 * 60 * 1000, windowsHide: true }
        execFile('git', args, options, (err, stdout) => {
          resolve(err ? [] : String(stdout).split('\0').filter(Boolean))
        })
      }),
    cache: new Map(),
  }
}

module.exports = { createAudit, nodeAuditDeps }
