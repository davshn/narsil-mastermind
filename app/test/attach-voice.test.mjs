// Attaching by voice: which dictations ask for a screenshot or a file, and what the window says and attaches.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { attachAskFrom, createAttachVoice } from '../renderer/attach-voice.js'

test('a screenshot is asked with a verb and «pantallazo», «captura» or «screenshot», of what follows «de»', () => {
  assert.deepEqual(attachAskFrom('Narsil, agrega un pantallazo de Chrome.'), { screenshot: 'chrome' })
  assert.deepEqual(attachAskFrom('toma una captura de pantalla'), { screenshot: '' })
  assert.deepEqual(attachAskFrom('sácame un screenshot de la pantalla 2'), { screenshot: 'la pantalla 2' })
  assert.deepEqual(attachAskFrom('Adjunta un pantallazo de la ventana de Visual Studio'), { screenshot: 'la ventana de visual studio' })
  assert.deepEqual(attachAskFrom('toma una captura de Spotify'), { screenshot: 'spotify' })
  assert.deepEqual(attachAskFrom('haz un pantallazo'), { screenshot: '' })
  assert.deepEqual(attachAskFrom('Oye, agrega un pantallazo de Chrome, por favor.'), { screenshot: 'chrome' })
})

test('a file is asked by «archivo», «documento», «imagen», «foto» or «pdf» and its name, and where it is', () => {
  assert.deepEqual(attachAskFrom('agrega el archivo informe que está en Descargas'), { file: 'informe', place: 'descargas' })
  assert.deepEqual(attachAskFrom('Añade la imagen logo final del escritorio'), { file: 'logo final', place: 'escritorio' })
  assert.deepEqual(attachAskFrom('agrega el pdf factura de mis documentos'), { file: 'factura', place: 'documentos' })
  assert.deepEqual(attachAskFrom('adjunta el archivo login del repositorio'), { file: 'login', place: 'repositorio' })
  assert.deepEqual(attachAskFrom('adjúntame el archivo presupuesto'), { file: 'presupuesto' })
  assert.deepEqual(attachAskFrom('agrega el archivo main.js que está en Descargas, por favor'), { file: 'main js', place: 'descargas' })
})

test('a request to Claude that only looks alike stays a message', () => {
  for (const said of [
    'agrega el archivo README al repositorio',
    'agrega el archivo config del repositorio',
    'agrega un archivo de pruebas',
    'agrega una captura de errores al logger',
    'revisa el pantallazo que te mandé',
    'el pantallazo de Chrome se ve raro',
    'agrega un pantallazo de la pantalla de login al componente',
    'agrega un pantallazo de error en el readme',
    'agrega una imagen de fondo en el escritorio',
  ]) {
    assert.equal(attachAskFrom(said), undefined, said)
  }
})

function harness({ room = 10, shot, find } = {}) {
  const clock = { at: 1000, room }
  const said = []
  const attached = []
  const asked = []
  const voice = createAttachVoice({
    speak: text => said.push(text),
    capture: {
      screenshot: async target => (asked.push(['screenshot', target]), shot ?? { file: { path: 'C:\\a\\p.png', name: 'pantallazo Spotify.png', size: 1 }, of: 'Spotify' }),
      screenshotOf: async id => (asked.push(['screenshotOf', id]), { file: { path: `C:\\a\\${id}.png`, name: `${id}.png`, size: 1 }, of: id }),
    },
    files: {
      find: async query => (asked.push(['find', query]), find ?? { none: true }),
      found: async id => (asked.push(['found', id]), { file: { path: `C:\\a\\${id}`, name: `${id}.pdf`, size: 1 } }),
    },
    attach: file => attached.push(file),
    room: () => clock.room,
    repo: () => 'E:\\Proyectos\\anduril',
    now: () => clock.at,
  })
  const settle = () => new Promise(resolve => setTimeout(resolve, 0))
  return { voice, said, attached, asked, settle, clock }
}

test('a screenshot is taken, attached and said; the message goes with your next one', async () => {
  const { voice, said, attached, asked, settle } = harness()

  assert.equal(voice.dictation('agrega un pantallazo de Spotify'), true)
  await settle()

  assert.deepEqual(asked, [['screenshot', 'spotify']])
  assert.deepEqual(attached.map(file => file.name), ['pantallazo Spotify.png'])
  assert.deepEqual(said, ['Adjunté el pantallazo de Spotify. Va con tu próximo mensaje.'])
  assert.equal(voice.dictation('dile que revise el botón'), false)
})

test('a file is looked for in the folder said and the repository shown, and attached', async () => {
  const { voice, said, asked, settle } = harness({ find: { file: { path: 'C:\\a\\Informe.pdf', name: 'Informe.pdf', size: 1 } } })

  voice.dictation('adjunta el archivo informe')
  await settle()

  assert.deepEqual(asked, [['find', { name: 'informe', repo: 'E:\\Proyectos\\anduril' }]])
  assert.deepEqual(said, ['Adjunté Informe.pdf. Va con tu próximo mensaje.'])
})

test('several fits are read numbered, and «la dos» attaches that one', async () => {
  const choices = [
    { id: 'f1', name: 'informe.pdf', where: 'descargas' },
    { id: 'f2', name: 'informe viejo.pdf', where: 'documentos' },
  ]
  const { voice, said, attached, asked, settle } = harness({ find: { choices } })

  voice.dictation('agrega el archivo informe de descargas')
  await settle()
  assert.deepEqual(said, ['Hay dos archivos con ese nombre. Uno: informe.pdf, en descargas. Dos: informe viejo.pdf, en documentos. ¿Cuál? Dicta su número.'])

  assert.equal(voice.dictation('la dos'), true)
  await settle()
  assert.deepEqual(asked.at(-1), ['found', 'f2'])
  assert.equal(attached.length, 1)
})

test('two windows of one app are offered, and the number picks which is taken', async () => {
  const shot = { choices: [{ id: 'window:1:0', name: 'Gmail - Google Chrome' }, { id: 'window:2:0', name: 'GitHub - Google Chrome' }] }
  const { voice, said, asked, settle } = harness({ shot })

  voice.dictation('agrega un pantallazo de chrome')
  await settle()
  assert.equal(said[0], 'Hay dos ventanas con ese nombre. Uno: Gmail - Google Chrome. Dos: GitHub - Google Chrome. ¿Cuál? Dicta su número.')
  voice.dictation('uno')
  await settle()
  assert.deepEqual(asked.at(-1), ['screenshotOf', 'window:1:0'])
})

test('what is not found, too many, a minimized window or a full message is said', async () => {
  const cases = [
    [{ shot: { none: 'zelda' } }, 'agrega un pantallazo de zelda', 'No encuentro la ventana zelda.'],
    [{ shot: { none: 'la pantalla 3' } }, 'agrega un pantallazo de la pantalla 3', 'No hay pantalla 3.'],
    [{ shot: { error: 'minimized', of: 'Spotify' } }, 'agrega un pantallazo de spotify', 'Spotify está minimizada: ábrela y pídemelo de nuevo.'],
    [{ shot: { error: 'no-capture' } }, 'agrega un pantallazo', 'No pude tomar el pantallazo.'],
    [{ find: { none: true } }, 'agrega el archivo informe de descargas', 'No encontré informe en descargas.'],
    [{ find: { none: true } }, 'adjunta el archivo informe', 'No encontré informe en tus carpetas ni en el repositorio.'],
    [{ find: { tooMany: 9 } }, 'adjunta la foto playa', 'Hay 9 con ese nombre: dime más de él.'],
    [{ find: { error: 'too-big' } }, 'adjunta el archivo video', 'No se adjuntó «video»: pesa más de 30 MB.'],
    [{ room: 0 }, 'agrega un pantallazo', 'Ya van 10 archivos en este mensaje.'],
  ]
  for (const [options, dictated, expected] of cases) {
    const { voice, said, settle } = harness(options)
    voice.dictation(dictated)
    await settle()
    assert.deepEqual(said, [expected], dictated)
  }
})

const TWO = { choices: [{ id: 'f1', name: 'a.pdf', where: 'descargas' }, { id: 'f2', name: 'b.pdf', where: 'descargas' }] }

test('a number picks for a minute after the choices are read; later it is just a message', async () => {
  const { voice, asked, settle, clock } = harness({ find: TWO })

  voice.dictation('agrega el archivo informe de descargas')
  await settle()
  clock.at += 59_000
  assert.equal(voice.dictation('la dos'), true)
  await settle()
  assert.deepEqual(asked.at(-1), ['found', 'f2'])

  voice.dictation('agrega el archivo informe de descargas')
  await settle()
  clock.at += 61_000
  assert.equal(voice.dictation('la dos'), false)
})

test('a full message takes nothing more: not the pick of a choice, nor what arrives once it filled', async () => {
  const picking = harness({ find: TWO })
  picking.voice.dictation('agrega el archivo informe de descargas')
  await picking.settle()
  picking.clock.room = 0
  assert.equal(picking.voice.dictation('la dos'), true)
  await picking.settle()
  assert.deepEqual(picking.asked.map(([name]) => name), ['find'])
  assert.equal(picking.said.at(-1), 'Ya van 10 archivos en este mensaje.')

  const arriving = harness()
  arriving.voice.dictation('agrega un pantallazo de spotify')
  arriving.clock.room = 0
  await arriving.settle()
  assert.deepEqual(arriving.attached, [])
  assert.deepEqual(arriving.said, ['Ya van 10 archivos en este mensaje.'])
})
