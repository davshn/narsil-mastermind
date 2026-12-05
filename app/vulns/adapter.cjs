// The contract every ecosystem's adapter keeps, and the helpers that find which manifests a project has. A port of the
// part of narsil-check's adapter.ts the audit needs. An adapter is pure: audit.cjs reads the files it names.
'use strict'

/**
 * The files an adapter read, by path: whichever of its manifests and lockfiles exist.
 * @typedef {Record<string, string>} Files
 * One declared dependency: its name, the range or version the manifest writes, whether it is a development one, and the
 * version installed when a lockfile records it. `display` is how it is named when that is not the name.
 * @typedef {{ name: string, spec: string, isDev: boolean, installed?: string, display?: string, source?: string, isExact?: boolean }} Dep
 * @typedef {object} Adapter
 * @property {string} id the ecosystem, as OSV_ECOSYSTEM keys it
 * @property {string} label how it is named for a person
 * @property {string[]} manifests the files whose presence says the project uses it, at the root
 * @property {string[]} [globs] manifests that may be anywhere in the tree, found among the tracked files
 * @property {string[]} lockfiles the lockfiles it reads for installed versions
 * @property {(files: Files) => Dep[]} parse the declared dependencies
 * @property {(files: Files) => { name: string, version: string }[]} [treeOf] every package the lockfile installs
 */

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// A glob as a regex: "**/" any directories (none included), "*" within one.
/** @param {string} glob */
function globRegex(glob) {
  const body = glob
    .split('**/')
    .map(part => part.split('*').map(escapeRegex).join('[^/]*'))
    .join('(?:.*/)?')
  return new RegExp(`^${body}$`)
}

// The manifests among the files present: the root ones and the globbed ones.
/** @param {Adapter} adapter @param {string[]} present */
function manifestsOf(adapter, present) {
  const globs = (adapter.globs ?? []).map(globRegex)
  return present.filter(p => adapter.manifests.includes(p) || globs.some(g => g.test(p)))
}

// The first manifest the project has: whether it uses the ecosystem at all.
/** @param {Adapter} adapter @param {string[]} present */
function manifestOf(adapter, present) {
  return manifestsOf(adapter, present)[0]
}

module.exports = { escapeRegex, globRegex, manifestsOf, manifestOf }
