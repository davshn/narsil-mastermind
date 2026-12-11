// The project record of a session's folder, as the page may see it: read from
// docs/project/project.json by the main process (the page never names a path),
// cut to the record's own fields, with the concept image as a data URL taken
// from docs/project/ only. Ported from narsil-idea's dashboard server.
'use strict'

const fsp = require('node:fs/promises')
const path = require('node:path')

const RECORD_MAX = 1_000_000
const IMAGE_MAX = 10 * 1024 * 1024
const TEXT_MAX = 2000
const NAME_MAX = 200
const LIST_MAX = 200
const PICTURE_MAX = 100
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }
const STATUSES = new Set(['open', 'chosen', 'discarded'])

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const textOf = (value, max = TEXT_MAX) => (typeof value === 'string' ? value.slice(0, max) : '')
const textsOf = value => (Array.isArray(value) ? value.filter(v => typeof v === 'string').slice(0, LIST_MAX).map(v => textOf(v)) : [])
const listOf = (value, shape) => (Array.isArray(value) ? value.flatMap(item => (isObject(item) ? shape(item) : [])).slice(0, LIST_MAX) : [])

/** The fields the panels draw, each checked; the concept's picture is filled in by the reader. */
function shapeProject(raw) {
  const sent = new Set(Array.isArray(raw.sentToAnduril) ? raw.sentToAnduril.filter(v => typeof v === 'string') : [])
  const brief = isObject(raw.brief)
    ? { problem: textOf(raw.brief.problem), goal: textOf(raw.brief.goal), audience: textOf(raw.brief.audience), constraints: textsOf(raw.brief.constraints) }
    : null
  return {
    name: textOf(raw.name, NAME_MAX),
    updatedAt: textOf(raw.updatedAt, 40),
    brief,
    plan: textsOf(raw.plan),
    ideas: listOf(raw.ideas, idea =>
      typeof idea.text === 'string' && STATUSES.has(idea.status)
        ? [{ text: textOf(idea.text), status: idea.status, isSent: typeof idea.id === 'string' && sent.has(idea.id) }]
        : [],
    ),
    nextSteps: textsOf(raw.nextSteps),
    files: listOf(raw.files, file => (typeof file.path === 'string' ? [{ path: textOf(file.path), note: textOf(file.note) }] : [])),
    concept: isObject(raw.concept) ? { prompt: textOf(raw.concept.prompt), picture: null, src: null } : null,
  }
}

const isInside = (dir, file) => file.startsWith(dir + path.sep)

// A folder on this machine: on Windows a drive path, never a network share (whose
// server would be sent the user's credentials) nor a path without its drive.
function isLocalFolder(cwd, platform) {
  if (typeof cwd !== 'string' || cwd.includes('\0')) return false
  return platform === 'win32' ? /^[A-Za-z]:[\\/]/.test(cwd) : path.isAbsolute(cwd)
}

/**
 * `fs` is the subset of node:fs/promises the reader uses (stat, readFile, realpath), and `platform` the
 * system's, both for tests.
 */
function createProjectReader({ fs = fsp, platform = process.platform } = {}) {
  // The last picture read, kept while its file is unchanged: the page asks every second.
  let cached = { key: '', src: null }

  // The picture, `{ picture, src }`: picture names this version of the file; src is left out when the page
  // already holds that version (`known`), so megabytes do not cross over every second.
  async function conceptImage(realDir, cwd, file, known) {
    const none = { picture: null, src: null }
    if (typeof file !== 'string') return none
    try {
      const wanted = path.resolve(cwd, file)
      const extension = path.extname(wanted).toLowerCase()
      const type = IMAGE_TYPES[extension]
      if (!type || !isInside(path.resolve(cwd, 'docs', 'project'), wanted)) return none
      // A link inside the folder may lead out of it: what counts is where it really is.
      const real = await fs.realpath(wanted)
      if (!isInside(realDir, real)) return none
      const info = await fs.stat(real)
      if (!info.isFile() || info.size > IMAGE_MAX) return none
      const picture = `${extension.slice(1)}:${info.mtimeMs}:${info.size}`
      if (picture === known) return { picture, src: undefined }
      const key = `${real}|${picture}`
      if (cached.key !== key) cached = { key, src: `data:${type};base64,${(await fs.readFile(real)).toString('base64')}` }
      return { picture, src: cached.src }
    } catch {
      return none
    }
  }

  /**
   * `{ project }` for the folder `cwd` (project null when it holds none of its own), or null when the record
   * cannot be read now (being written, too large, a folder that is not local): the page keeps what it showed.
   * `known` is the picture the page already holds.
   */
  async function read(cwd, known) {
    if (!isLocalFolder(cwd, platform)) return null
    const dir = path.join(cwd, 'docs', 'project')
    const file = path.join(dir, 'project.json')
    let raw
    let realDir
    try {
      // docs/project and its record are read only where they really are inside the folder.
      const [realCwd, realFolder, realFile] = await Promise.all([fs.realpath(cwd), fs.realpath(dir), fs.realpath(file)])
      if (!isInside(realCwd, realFolder) || !isInside(realFolder, realFile)) return { project: null }
      realDir = realFolder
      const info = await fs.stat(realFile)
      if (info.size > RECORD_MAX) return null
      raw = JSON.parse(await fs.readFile(realFile, 'utf8'))
    } catch (error) {
      return error?.code === 'ENOENT' ? { project: null } : null
    }
    if (!isObject(raw) || raw.version !== 1 || typeof raw.closedAt === 'string') return { project: null }
    const project = shapeProject(raw)
    if (project.concept) {
      const knownPicture = typeof known === 'string' && known.length <= PICTURE_MAX ? known : undefined
      Object.assign(project.concept, await conceptImage(realDir, cwd, raw.concept.file, knownPicture))
    }
    return { project }
  }

  return { read }
}

module.exports = { createProjectReader, IMAGE_MAX, RECORD_MAX, PICTURE_MAX }
