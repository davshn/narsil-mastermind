// Files attached to a message from the window. Each is copied into Mastermind's own folder under a new, plain
// name, and the message carries its path: a mod cannot put the bytes in a prompt, so Claude opens the file with
// Read, and the mod lets it read that folder alone without asking. Files older than 7 days are pruned.
'use strict'

const fs = require('node:fs/promises')
const path = require('node:path')
const { randomBytes } = require('node:crypto')

const ATTACHMENT_MAX = 30 * 1024 * 1024
// At most this many files go with one message (the page's own limit too).
const ATTACHED_MAX = 10
const KEEP_MS = 7 * 24 * 60 * 60 * 1000
const NAME_MAX = 80
const FALLBACK_NAME = 'archivo'
const PASTED_NAME = 'imagen pegada'
// Only the images Claude reads; a pasted SVG is markup, not a picture.
const IMAGE_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' }

function attachmentsDir(stateDir) {
  return path.join(stateDir, 'attachments')
}

/** The file's own name, reduced to letters, digits, dots, dashes and underscores, at most 80 characters. */
function safeName(name) {
  const base = String(name).split(/[\\/]/).pop() ?? ''
  const rawExt = path.extname(base)
  const ext = /^\.[A-Za-z0-9]{1,15}$/.test(rawExt) ? rawExt : ''
  const stem = (ext ? base.slice(0, -ext.length) : base).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+/, '')
  return (stem || FALLBACK_NAME).slice(0, NAME_MAX - ext.length) + ext
}

/** 20261207-163305, in UTC: the names sort by when they were attached. */
function stamp(ms) {
  return new Date(ms).toISOString().replace(/\D/g, '').replace(/^(\d{8})(\d{6}).*$/, '$1-$2')
}

function createAttachments({ dir, now = Date.now, random = () => randomBytes(3).toString('hex'), max = ATTACHMENT_MAX }) {
  async function placeFor(name) {
    await fs.mkdir(dir, { recursive: true })
    await prune()
    return path.join(dir, `${stamp(now())}-${random()}-${safeName(name)}`)
  }

  /** Copies a file the window was handed (picked, dropped or pasted): { path, name, size }, or { error }. */
  async function addFile(source) {
    if (typeof source !== 'string' || !path.isAbsolute(source)) return { error: 'not-a-file' }
    let info
    try {
      info = await fs.stat(source)
    } catch {
      return { error: 'unreadable' }
    }
    if (!info.isFile()) return { error: 'not-a-file' }
    if (info.size > max) return { error: 'too-big' }
    const name = path.basename(source)
    const target = await placeFor(name)
    try {
      await fs.copyFile(source, target)
      // A copy keeps its original's date: dated now, it is pruned 7 days after it was attached.
      const attachedAt = new Date(now())
      await fs.utimes(target, attachedAt, attachedAt)
    } catch {
      return { error: 'unreadable' }
    }
    return { path: target, name, size: info.size }
  }

  /** Saves an image's bytes (pasted, or a screenshot named by its label): { path, name, size }, or { error }. */
  async function addImage(bytes, mediaType, label = PASTED_NAME) {
    const ext = IMAGE_TYPES[mediaType]
    if (!ext || !(bytes instanceof Uint8Array)) return { error: 'not-an-image' }
    if (bytes.length > max) return { error: 'too-big' }
    const name = `${String(label).slice(0, 60)}${ext}`
    try {
      const target = await placeFor(name)
      await fs.writeFile(target, bytes)
      const attachedAt = new Date(now())
      await fs.utimes(target, attachedAt, attachedAt)
      return { path: target, name, size: bytes.length }
    } catch {
      return { error: 'unreadable' }
    }
  }

  /** Removes the folder's files older than 7 days; how many it removed. */
  async function prune() {
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return 0
    }
    let removed = 0
    for (const entry of entries) {
      if (!entry.isFile()) continue
      const file = path.join(dir, entry.name)
      try {
        if ((await fs.stat(file)).mtimeMs < now() - KEEP_MS) {
          await fs.unlink(file)
          removed++
        }
      } catch {
        // A file in use or already gone stays for the next prune.
      }
    }
    return removed
  }

  return { addFile, addImage, prune }
}

module.exports = { ATTACHED_MAX, ATTACHMENT_MAX, attachmentsDir, createAttachments, safeName }
