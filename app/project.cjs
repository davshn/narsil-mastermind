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
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }
const STATUSES = new Set(['open', 'chosen', 'discarded'])

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const textOf = (value, max = TEXT_MAX) => (typeof value === 'string' ? value.slice(0, max) : '')
const textsOf = value => (Array.isArray(value) ? value.filter(v => typeof v === 'string').slice(0, LIST_MAX).map(v => textOf(v)) : [])
const listOf = (value, shape) => (Array.isArray(value) ? value.flatMap(item => (isObject(item) ? shape(item) : [])).slice(0, LIST_MAX) : [])

/** The fields the panels draw, each checked; `concept.src` is filled in by the reader. */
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
    concept: isObject(raw.concept) ? { prompt: textOf(raw.concept.prompt), src: null } : null,
  }
}

const isInside = (dir, file) => file.startsWith(dir + path.sep)

/** `fs` is the subset of node:fs/promises the reader uses (stat, readFile, realpath), for tests. */
function createProjectReader({ fs = fsp } = {}) {
  // The last picture read, kept while its file is unchanged: the page asks every second.
  let cached = { key: '', src: null }

  async function conceptSrc(cwd, file) {
    if (typeof file !== 'string') return null
    try {
      const dir = path.resolve(cwd, 'docs', 'project')
      const wanted = path.resolve(cwd, file)
      const type = IMAGE_TYPES[path.extname(wanted).toLowerCase()]
      if (!type || !isInside(dir, wanted)) return null
      // A link inside the folder may lead out of it: what counts is where it really is.
      const [realDir, real] = await Promise.all([fs.realpath(dir), fs.realpath(wanted)])
      if (!isInside(realDir, real)) return null
      const info = await fs.stat(real)
      if (!info.isFile() || info.size > IMAGE_MAX) return null
      const key = `${real}|${info.mtimeMs}|${info.size}`
      if (cached.key !== key) cached = { key, src: `data:${type};base64,${(await fs.readFile(real)).toString('base64')}` }
      return cached.src
    } catch {
      return null
    }
  }

  /**
   * `{ project }` for the folder `cwd` (project null when it holds none), or null when the record cannot be read
   * now (being written, too large, a folder that is not absolute): the page keeps what it showed.
   */
  async function read(cwd) {
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return null
    const file = path.join(cwd, 'docs', 'project', 'project.json')
    let raw
    try {
      const info = await fs.stat(file)
      if (info.size > RECORD_MAX) return null
      raw = JSON.parse(await fs.readFile(file, 'utf8'))
    } catch (error) {
      return error?.code === 'ENOENT' ? { project: null } : null
    }
    if (!isObject(raw) || raw.version !== 1) return { project: null }
    const project = shapeProject(raw)
    if (project.concept) project.concept.src = await conceptSrc(cwd, raw.concept.file)
    return { project }
  }

  return { read }
}

module.exports = { createProjectReader, IMAGE_MAX, RECORD_MAX }
