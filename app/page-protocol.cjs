// The window's page under a scheme of its own. Loaded from file:, the page's `script-src 'self'` took any script on
// the disk; under this scheme 'self' is only what is served here: the page's own folder and xterm, by file type.
'use strict'

const { readFile } = require('node:fs/promises')
const path = require('node:path')

const PAGE_SCHEME = 'mastermind'
const PAGE_HOST = 'app'
const PAGE_URL = `${PAGE_SCHEME}://${PAGE_HOST}/renderer/index.html`
// Under the app folder: the page with its modules and art, and the terminal's library.
const ROOTS = ['renderer', path.join('node_modules', '@xterm')]
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}

/** The file an address of the scheme names, with its type: undefined for anything outside what the page is made of. */
function pageFile(url, appDir) {
  let parsed
  let relative
  try {
    parsed = new URL(url)
    relative = decodeURIComponent(parsed.pathname)
  } catch {
    return undefined
  }
  if (parsed.protocol !== `${PAGE_SCHEME}:` || parsed.host !== PAGE_HOST) return undefined
  // No way out by a backslash, a drive, a stream or a NUL: the path is plain folders and a file name.
  if (/[\\:\0]/.test(relative)) return undefined
  const file = path.resolve(appDir, `.${relative}`)
  const type = TYPES[path.extname(file).toLowerCase()]
  const isServed = ROOTS.some(root => file.startsWith(path.join(appDir, root) + path.sep))
  return type && isServed ? { file, type } : undefined
}

/** The answer to a request of the scheme, for Electron's protocol.handle. */
async function pageResponse(request, appDir) {
  const page = request.method === 'GET' ? pageFile(request.url, appDir) : undefined
  if (!page) return new Response(null, { status: 404 })
  try {
    return new Response(await readFile(page.file), {
      headers: { 'content-type': page.type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    })
  } catch {
    return new Response(null, { status: 404 })
  }
}

module.exports = { PAGE_SCHEME, PAGE_URL, pageFile, pageResponse }
