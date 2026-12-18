import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

import pageProtocol from '../page-protocol.cjs'

const { PAGE_SCHEME, PAGE_URL, pageFile, pageResponse } = pageProtocol
const APP = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '')

// An app folder of the test's own: a page, its xterm, MediaPipe and its model, and files beside them the page has no
// business with.
function appDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mastermind-page-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const folders = ['renderer/narsil', 'node_modules/@xterm/xterm/lib', 'node_modules/@mediapipe/tasks-vision/wasm', 'node_modules/@mediapipe/other', 'node_modules/other', 'voice', 'assets/models']
  for (const folder of folders) mkdirSync(join(dir, folder), { recursive: true })
  writeFileSync(join(dir, 'renderer/index.html'), '<!doctype html>')
  writeFileSync(join(dir, 'renderer/app.js'), 'export {}')
  writeFileSync(join(dir, 'renderer/narsil/hola.webp'), 'webp')
  writeFileSync(join(dir, 'renderer/notes.txt'), 'notes')
  writeFileSync(join(dir, 'node_modules/@xterm/xterm/lib/xterm.mjs'), 'export {}')
  writeFileSync(join(dir, 'node_modules/@mediapipe/tasks-vision/vision_bundle.mjs'), 'export {}')
  writeFileSync(join(dir, 'node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js'), 'loader()')
  writeFileSync(join(dir, 'node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm'), 'wasm')
  writeFileSync(join(dir, 'node_modules/@mediapipe/other/index.js'), 'secret()')
  writeFileSync(join(dir, 'assets/models/gesture_recognizer.task'), 'model')
  writeFileSync(join(dir, 'assets/models/blaze_face_short_range.tflite'), 'faces')
  writeFileSync(join(dir, 'renderer/stray.tflite'), 'faces')
  writeFileSync(join(dir, 'assets/narsil-icon.png'), 'png')
  writeFileSync(join(dir, 'assets/models/notes.wasm'), 'wasm')
  writeFileSync(join(dir, 'renderer/stray.task'), 'model')
  writeFileSync(join(dir, 'node_modules/other/index.js'), 'secret()')
  writeFileSync(join(dir, 'main.cjs'), 'secret()')
  writeFileSync(join(dir, 'voice/key.js'), 'secret()')
  return dir
}

test("the window's page is at the scheme's own address", () => {
  assert.equal(PAGE_URL, `${PAGE_SCHEME}://app/renderer/index.html`)
  assert.equal(pageFile(PAGE_URL, APP)?.file, join(APP, 'renderer', 'index.html'))
})

test('the scheme serves the page, its modules, its art, xterm and MediaPipe with its models, each as its type', async t => {
  const dir = appDir(t)
  const served = [
    ['renderer/index.html', 'text/html; charset=utf-8', '<!doctype html>'],
    ['renderer/app.js', 'text/javascript; charset=utf-8', 'export {}'],
    ['renderer/narsil/hola.webp', 'image/webp', 'webp'],
    ['node_modules/@xterm/xterm/lib/xterm.mjs', 'text/javascript; charset=utf-8', 'export {}'],
    ['node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', 'text/javascript; charset=utf-8', 'export {}'],
    ['node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js', 'text/javascript; charset=utf-8', 'loader()'],
    ['node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm', 'application/wasm', 'wasm'],
    ['assets/models/gesture_recognizer.task', 'application/octet-stream', 'model'],
    ['assets/models/blaze_face_short_range.tflite', 'application/octet-stream', 'faces'],
    ['renderer/app.js?v=2#top', 'text/javascript; charset=utf-8', 'export {}'],
  ]
  for (const [path, type, text] of served) {
    const response = await pageResponse(new Request(`${PAGE_SCHEME}://app/${path}`), dir)
    assert.equal(response.status, 200, path)
    assert.equal(response.headers.get('content-type'), type, path)
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff', path)
    assert.equal(await response.text(), text, path)
  }
})

test('nothing else on the disk is served: not the main process, another package, another type or a way out', async t => {
  const dir = appDir(t)
  const refused = [
    'main.cjs',
    'voice/key.js',
    'node_modules/other/index.js',
    'node_modules/@mediapipe/other/index.js',
    'assets/narsil-icon.png',
    'assets/models/notes.wasm',
    'renderer/stray.task',
    'renderer/stray.tflite',
    'renderer/notes.txt',
    'renderer/',
    'renderer',
    '',
    'renderer/../main.cjs',
    'renderer/%2e%2e/main.cjs',
    'renderer/..%2fmain.cjs',
    'renderer/..%5cmain.cjs',
    'renderer\\..\\main.cjs',
    'renderer/%2e%2e%2f%2e%2e%2fmain.cjs',
    'renderer/app.js%00.html',
    'renderer/app.js:stream',
    'renderer/C:/Windows/win.ini',
    'node_modules/@xterm/../other/index.js',
    'node_modules/@xterm%2f..%2fother/index.js',
    'renderer/%zz',
  ]
  for (const path of refused) {
    const url = `${PAGE_SCHEME}://app/${path}`
    assert.equal(pageFile(url, dir), undefined, path)
    assert.equal((await pageResponse(new Request(url), dir)).status, 404, path)
  }
  assert.equal((await pageResponse(new Request(`${PAGE_SCHEME}://app/renderer/missing.js`), dir)).status, 404)
  for (const url of [`${PAGE_SCHEME}://other/renderer/index.html`, `${PAGE_SCHEME}://app:80/renderer/index.html`, 'file:///renderer/index.html', 'https://app/renderer/index.html', 'not a url']) {
    assert.equal(pageFile(url, dir), undefined, url)
  }
})

test('only a GET is answered', async t => {
  const dir = appDir(t)
  for (const method of ['POST', 'PUT', 'DELETE']) {
    assert.equal((await pageResponse(new Request(PAGE_URL, { method }), dir)).status, 404, method)
  }
})
