// A file asked by voice («agrega el archivo informe que está en Descargas», «adjunta el archivo login del
// repositorio»): its name is looked for in the folder said, or in Escritorio, Descargas, Documentos, Imágenes and
// the repository of the session shown. One found is attached; several are offered by number, the newest first.
// The page never hands a file's path: it picks among the ids this offered, and the repository it names is searched
// only when it is an open session's folder.
'use strict'

const fs = require('node:fs/promises')
const path = require('node:path')

// The most files read as numbered for a choice.
const CHOICES_MAX = 6
// How deep each folder is looked into, and how many entries at most, so a big folder never stalls the window.
const USER_DEPTH = 2
const REPO_DEPTH = 5
const ENTRIES_MAX = 20_000
// Folders never looked into: tools' output, dependencies and hidden ones.
const SKIPPED = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'target', 'bin', 'obj', 'vendor', '__pycache__'])
// Files never offered: hidden ones (.env and the like), keys and stores of them, and names that say they hold a
// key, a token, a password or a secret, so no dictation, nor a voice in a video, can hand one to Claude.
const SECRET =
  /^\.|\.env(?:\.|$)|\.(?:pem|key|p12|pfx|kdbx|ppk|jks|keystore|gpg|asc|tfvars|tfstate)$|^id_(?:rsa|dsa|ecdsa|ed25519)|^hub\.json$|credential|secret|password|passwd|token|api[-_ ]?key|(?:^|[-_. ])key(?:[-_. ]|$)/i
// Words in a name said that are not part of it: «el informe de ventas».
const FILLERS = new Set(['el', 'la', 'los', 'las', 'de', 'del', 'y', 'e', 'un', 'una', 'con', 'que', 'archivo'])

const plain = text =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** Whether a file's name is the one said: every word said starts a word of it, or is a letter off once long enough. */
function nameFits(said, fileName) {
  const words = plain(said).split(' ').filter(word => word && !FILLERS.has(word))
  if (words.length === 0) return false
  const own = plain(fileName).split(' ')
  if (own.join('').includes(words.join(''))) return true
  return words.every(word => own.some(part => part.startsWith(word) || (word.length >= 5 && distance(word, part) <= 1)))
}

async function walk(root, depth, found, budget) {
  let entries
  try {
    entries = await fs.readdir(root, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (budget.left-- <= 0) return
    const full = path.join(root, entry.name)
    if (entry.isFile()) {
      if (!SECRET.test(entry.name)) found.push(full)
    } else if (entry.isDirectory() && depth > 1 && !entry.name.startsWith('.') && !SKIPPED.has(entry.name.toLowerCase())) await walk(full, depth - 1, found, budget)
  }
}

/**
 * places: { descargas, escritorio, documentos, imagenes } as absolute folders; attachments copies a found file.
 * find answers { file } (one, attached), { choices: [{ id, name, where }] }, { tooMany: n }, { none: true } or { error }.
 */
function createFinder({ places, attachments, repos = async () => [], entries = ENTRIES_MAX }) {
  // The last choices offered, by id: the page answers with one of them, never with a path.
  let offered = new Map()

  // The repository named, only when it is a local folder an open session works in (repos(), the hub's sessions).
  async function sessionRepo(repo) {
    if (typeof repo !== 'string' || !path.isAbsolute(repo) || /^[\\/]{2}/.test(repo)) return false
    const own = path.resolve(repo).toLowerCase()
    const open = await repos().catch(() => [])
    return Array.isArray(open) && open.some(dir => typeof dir === 'string' && path.resolve(dir).toLowerCase() === own)
  }

  function rootsFor(place, repo, isRepo) {
    if (place === 'repositorio') return isRepo ? [{ dir: repo, depth: REPO_DEPTH }] : []
    if (place) return Object.hasOwn(places, place) ? [{ dir: places[place], depth: USER_DEPTH }] : []
    return [...Object.values(places).map(dir => ({ dir, depth: USER_DEPTH })), ...(isRepo ? [{ dir: repo, depth: REPO_DEPTH }] : [])]
  }

  async function find({ name, place, repo } = {}) {
    if (typeof name !== 'string' || plain(name) === '') return { none: true }
    const files = []
    const roots = rootsFor(place, repo, await sessionRepo(repo))
    // Each folder its own count, so a full Documentos never leaves the repository unsearched.
    for (const root of roots) await walk(root.dir, root.depth, files, { left: entries })
    const named = [...new Set(files)].filter(file => nameFits(name, path.basename(file)))
    if (named.length === 0) return { none: true }
    if (named.length > CHOICES_MAX) return { tooMany: named.length }
    const dated = await Promise.all(named.map(async file => ({ file, at: (await fs.stat(file).catch(() => ({ mtimeMs: 0 }))).mtimeMs })))
    dated.sort((a, b) => b.at - a.at)
    if (dated.length === 1) return attachments.addFile(dated[0].file).then(file => (file.error ? file : { file }))
    offered = new Map(dated.map(({ file }, i) => [`f${i + 1}`, file]))
    return {
      choices: dated.map(({ file }, i) => {
        const root = roots.find(each => file.startsWith(each.dir + path.sep))
        return { id: `f${i + 1}`, name: path.basename(file), where: root ? path.relative(root.dir, path.dirname(file)) || path.basename(root.dir) : path.dirname(file) }
      }),
    }
  }

  /** Attaches one of the choices offered last, by its id. */
  async function found(id) {
    const file = offered.get(id)
    if (!file) return { error: 'gone' }
    const added = await attachments.addFile(file)
    return added.error ? added : { file: added }
  }

  return { find, found }
}

/** Whether a file's name says it holds a key, a token, a password or a secret, or is hidden. */
const isSecretName = name => SECRET.test(String(name ?? ''))

module.exports = { createFinder, nameFits, isSecretName }
