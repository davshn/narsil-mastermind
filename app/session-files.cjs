// The window's Archivos: the files a session wrote or sent you, as its mod reports them to the hub. The page names
// a session and one of the paths this listed for it, never any other path: each action takes the path again from the
// hub's list. A file is used only when it is on this computer (a drive path: never a share, a device or a stream),
// is a file that is there, and neither its name nor its folders say it holds a secret. Opening a file in its own app is only for
// documents and pictures, never a script or a program, which Windows would run.
'use strict'

const fs = require('node:fs/promises')
const path = require('node:path')

const { isLocalFolder } = require('./local-folder.cjs')
const { isSecretName } = require('./find-file.cjs')

const SESSION_ID = /^local_[A-Za-z0-9-]{1,64}$/
// Windows opens these as devices in any folder, with any extension and spaces before it.
const DEVICE = /^(?:con|prn|aux|nul|conin\$|conout\$|com[\d¹²³]|lpt[\d¹²³])\s*(?:\..*)?$/i
// Hidden folders that hold keys; any other folder is refused only when its name says it holds a secret.
const KEY_FOLDERS = new Set(['.ssh', '.aws', '.azure', '.gnupg', '.kube', '.docker', '.password-store'])
const TEXT_MAX = 1024 * 1024
const IMAGE_MAX = 10 * 1024 * 1024

const MARKDOWN = new Set(['.md', '.markdown'])
const TEXTS = new Set([
  '.txt', '.log', '.json', '.jsonc', '.csv', '.tsv', '.xml', '.yml', '.yaml', '.toml', '.ini', '.html', '.htm', '.css',
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.py', '.go', '.rs', '.kt', '.kts', '.java', '.cs', '.c', '.h', '.cpp',
  '.sh', '.ps1', '.psm1', '.bat', '.cmd', '.sql', '.mermaid', '.mmd', '.diff', '.patch',
])
const IMAGES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' }
// What may open in its own app: documents and pictures that run nothing. A page or an SVG would run its script in the
// browser, so they are seen in the window only.
const OPENABLE = new Set([
  '.md', '.markdown', '.txt', '.log', '.json', '.csv', '.tsv', '.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp',
  '.docx', '.xlsx', '.pptx', '.odt', '.ods', '.odp', '.rtf',
])

const extOf = name => path.extname(String(name)).toLowerCase()

/** How the window shows a file: markdown, text, image, or other (no preview). */
function kindOf(name) {
  const ext = extOf(name)
  if (MARKDOWN.has(ext)) return 'markdown'
  if (TEXTS.has(ext)) return 'text'
  if (Object.hasOwn(IMAGES, ext)) return 'image'
  return 'other'
}

/** Whether a file may open in its own app. */
const canOpen = name => OPENABLE.has(extOf(name))

/** A path the window may look at: a file path on this computer, without a stream, a device or a secret's name. */
function isUsablePath(file, platform) {
  if (!isLocalFolder(file, platform)) return false
  if (platform === 'win32' && file.indexOf(':', 2) !== -1) return false
  const name = path.basename(file)
  if (!name || DEVICE.test(name) || isSecretName(name)) return false
  const folders = path.dirname(file).split(/[\\/]/).slice(1).filter(Boolean)
  return !folders.some(folder => KEY_FOLDERS.has(folder.toLowerCase()) || (!folder.startsWith('.') && isSecretName(folder)))
}

/**
 * `sessions` reads the hub's sessions, `shell` is Electron's (showItemInFolder, openPath), and `saveDialog` asks where
 * to save a copy of a file by its name, answering a path or undefined when cancelled.
 */
function createSessionFiles({ sessions, shell, saveDialog, platform = process.platform }) {
  async function reported(sessionId) {
    if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return []
    const all = await sessions().catch(() => null)
    const session = Array.isArray(all) ? all.find(s => s?.sessionId === sessionId) : undefined
    return Array.isArray(session?.files) ? session.files.filter(f => f && typeof f.path === 'string' && isUsablePath(f.path, platform)) : []
  }

  async function fileStat(file) {
    const stat = await fs.stat(file).catch(() => undefined)
    return stat?.isFile() ? stat : undefined
  }

  // The path the page named, only when the session's list holds it as written and it is a file that is there.
  async function listed(sessionId, file) {
    if (typeof file !== 'string') return undefined
    const found = (await reported(sessionId)).find(f => f.path === file)
    if (!found) return undefined
    const stat = await fileStat(found.path)
    return stat ? { ...found, size: stat.size } : undefined
  }

  async function list(sessionId) {
    const shown = []
    for (const file of await reported(sessionId)) {
      const stat = await fileStat(file.path)
      if (!stat) continue
      const name = path.basename(file.path)
      shown.push({ path: file.path, name, folder: path.dirname(file.path), at: file.at, via: file.via, size: stat.size, kind: kindOf(name), canOpen: canOpen(name) })
    }
    return shown
  }

  async function preview(sessionId, file) {
    const found = await listed(sessionId, file)
    if (!found) return null
    const kind = kindOf(found.path)
    if (kind === 'image') {
      if (found.size > IMAGE_MAX) return { kind: 'other', tooBig: true }
      const bytes = await fs.readFile(found.path).catch(() => undefined)
      return bytes ? { kind, src: `data:${IMAGES[extOf(found.path)]};base64,${bytes.toString('base64')}` } : null
    }
    if (kind === 'markdown' || kind === 'text') {
      const handle = await fs.open(found.path, 'r').catch(() => undefined)
      if (!handle) return null
      try {
        const buffer = Buffer.alloc(Math.min(found.size, TEXT_MAX))
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
        const text = buffer.subarray(0, bytesRead).toString('utf8')
        return found.size > TEXT_MAX ? { kind, text, isCut: true } : { kind, text }
      } finally {
        await handle.close()
      }
    }
    return { kind: 'other' }
  }

  async function reveal(sessionId, file) {
    const found = await listed(sessionId, file)
    if (!found) return false
    shell.showItemInFolder(found.path)
    return true
  }

  async function open(sessionId, file) {
    const found = await listed(sessionId, file)
    if (!found || !canOpen(found.path)) return false
    return (await shell.openPath(found.path)) === ''
  }

  async function save(sessionId, file) {
    const found = await listed(sessionId, file)
    if (!found) return false
    const target = await saveDialog(path.basename(found.path))
    if (typeof target !== 'string' || !target) return false
    return fs.copyFile(found.path, target).then(
      () => true,
      () => false,
    )
  }

  return { list, preview, reveal, open, save }
}

module.exports = { createSessionFiles, kindOf, canOpen }
