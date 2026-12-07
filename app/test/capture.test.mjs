// A screenshot asked by voice: which screen or window it takes, and how it becomes an attachment.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import capture from '../capture.cjs'

const { createCapture, screenshotChoice } = capture

const SOURCES = [
  { id: 'screen:0:0', name: 'Screen 1' },
  { id: 'screen:1:0', name: 'Screen 2' },
  { id: 'window:101:0', name: 'Bandeja de entrada - Gmail - Google Chrome' },
  { id: 'window:102:0', name: 'Pull requests - GitHub - Google Chrome' },
  { id: 'window:103:0', name: 'Spotify Premium' },
  { id: 'window:104:0', name: 'Narsil Mastermind' },
  { id: 'window:105:0', name: 'Visual Studio Code' },
]

test('nothing said, the whole screen or a screen by its number takes that screen', () => {
  for (const said of ['', 'la pantalla', 'toda la pantalla', 'la pantalla completa', 'todo']) {
    assert.equal(screenshotChoice(said, SOURCES).source?.id, 'screen:0:0', said)
  }
  assert.equal(screenshotChoice('la pantalla 2', SOURCES).source?.id, 'screen:1:0')
  assert.equal(screenshotChoice('pantalla dos', SOURCES).source?.id, 'screen:1:0')
  assert.equal(screenshotChoice('la segunda pantalla', SOURCES).source?.id, 'screen:1:0')
  assert.deepEqual(screenshotChoice('la pantalla 3', SOURCES), { none: 'la pantalla 3' })
})

test('a window is found by its title, as said or a little off, past «la ventana de»', () => {
  assert.equal(screenshotChoice('Spotify', SOURCES).source?.id, 'window:103:0')
  assert.equal(screenshotChoice('la ventana de Visual Studio', SOURCES).source?.id, 'window:105:0')
  assert.equal(screenshotChoice('la app de spotifi', SOURCES).source?.id, 'window:103:0')
  assert.equal(screenshotChoice('gmail', SOURCES).source?.id, 'window:101:0')
})

test('a name that fits several windows offers them; none, says which name', () => {
  assert.deepEqual(screenshotChoice('Chrome', SOURCES).choices?.map(source => source.id), ['window:101:0', 'window:102:0'])
  assert.deepEqual(screenshotChoice('la ventana de Zelda', SOURCES), { none: 'zelda' })
  const many = Array.from({ length: 7 }, (_, i) => ({ id: `window:${i}:0`, name: `Notas ${i}` }))
  assert.deepEqual(screenshotChoice('notas', many), { tooMany: 7 })
})

test("the window's own window is left out unless it is named", () => {
  assert.deepEqual(screenshotChoice('narsil', SOURCES), { none: 'narsil' })
  assert.equal(screenshotChoice('mastermind', SOURCES).source?.id, 'window:104:0')
})

function fakes({ empty = false } = {}) {
  const asked = []
  const saved = []
  const thumbnail = { isEmpty: () => empty, toPNG: () => Buffer.from([137, 80, 78, 71]) }
  const desktopCapturer = {
    getSources: async options => {
      asked.push(options)
      return SOURCES.filter(source => options.types.some(type => source.id.startsWith(`${type}:`))).map(source => ({ ...source, thumbnail }))
    },
  }
  const screen = { getAllDisplays: () => [{ bounds: { width: 1920, height: 1080 }, scaleFactor: 1.5 }, { bounds: { width: 1280, height: 1024 }, scaleFactor: 1 }] }
  const attachments = {
    addImage: async (bytes, mediaType, label) => {
      saved.push({ bytes: [...bytes], mediaType, label })
      return { path: `C:\\attachments\\${label}.png`, name: `${label}.png`, size: bytes.length }
    },
  }
  return { asked, saved, capture: createCapture({ desktopCapturer, screen, attachments }) }
}

test("a window's picture is taken at the largest screen's size and attached, named after it", async () => {
  const { asked, saved, capture: shots } = fakes()

  const taken = await shots.screenshot('spotify')

  assert.deepEqual(taken, { file: { path: 'C:\\attachments\\pantallazo Spotify Premium.png', name: 'pantallazo Spotify Premium.png', size: 4 }, of: 'Spotify Premium' })
  assert.deepEqual(asked.at(-1), { types: ['window'], thumbnailSize: { width: 1920, height: 1200 } })
  assert.deepEqual(saved, [{ bytes: [137, 80, 78, 71], mediaType: 'image/png', label: 'pantallazo Spotify Premium' }])
})

test('several windows are offered by id, and only one of those is taken', async () => {
  const { asked, saved, capture: shots } = fakes()

  assert.deepEqual(await shots.screenshotOf('window:103:0'), { error: 'gone' })

  assert.deepEqual(await shots.screenshot('chrome'), {
    choices: [
      { id: 'window:101:0', name: 'Bandeja de entrada - Gmail - Google Chrome' },
      { id: 'window:102:0', name: 'Pull requests - GitHub - Google Chrome' },
    ],
  })
  assert.equal((await shots.screenshotOf('window:102:0')).of, 'Pull requests - GitHub - Google Chrome')
  assert.deepEqual(await shots.screenshotOf('window:999:0'), { error: 'gone' })
  assert.deepEqual(await shots.screenshot('la pantalla 2'), { file: { path: 'C:\\attachments\\pantallazo.png', name: 'pantallazo.png', size: 4 }, of: 'la pantalla' })
  assert.deepEqual(asked.at(-1), { types: ['screen'], thumbnailSize: { width: 2880, height: 1620 } })
  assert.equal(saved.length, 2)
})

test('a minimized window has no picture, and says so; a failing capturer says it could not capture', async () => {
  assert.deepEqual(await fakes({ empty: true }).capture.screenshot('spotify'), { error: 'minimized', of: 'Spotify Premium' })
  const broken = createCapture({ desktopCapturer: { getSources: async () => { throw new Error('no') } }, screen: { getAllDisplays: () => [] }, attachments: {} })
  assert.deepEqual(await broken.screenshot('spotify'), { error: 'no-capture' })
})
