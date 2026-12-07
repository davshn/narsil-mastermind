// A screenshot asked by voice («agrega un pantallazo de Chrome», «… de la pantalla 2»): Electron's
// desktopCapturer lists the screens and the open windows, the one said is picked by its name or its number, and
// its picture is saved as an attachment. A window is found by its title, as Windows shows it in Alt+Tab.
'use strict'

// The most windows read as numbered for a choice: «la seis» is the last number an answer takes.
const CHOICES_MAX = 6
// The largest picture taken, in pixels: a 4K screen, and for a window less, since every open window is drawn at
// that size to take one.
const SHOT_MAX = { width: 3840, height: 2400 }
const WINDOW_MAX = { width: 1920, height: 1200 }
const OWN_WINDOW = 'Narsil Mastermind'
const NUMBERS = { 1: 1, uno: 1, una: 1, primera: 1, 2: 2, dos: 2, segunda: 2, 3: 3, tres: 3, tercera: 3, 4: 4, cuatro: 4, cuarta: 4 }
// Words before a window's name that are not part of it: «la ventana de Chrome», «la app de Spotify».
const LEADING = new Set(['la', 'el', 'de', 'del', 'ventana', 'app', 'aplicacion', 'programa'])
const WHOLE_SCREEN = /^(?:(?:toda )?(?:la )?pantalla(?: completa| entera)?|todo|escritorio)$/

const plain = text =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
const compact = text => plain(text).replace(/ /g, '')

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** Whether a word said is a word of the name: its start («goo» for google), or a letter off once long enough. */
const fits = (said, word) => word.startsWith(said) || (said.length >= 5 && distance(said, word) <= 1)

/** The screen numbered as said: «pantalla 2», «la segunda pantalla»; 0 when it names none. */
function screenNumber(target) {
  const asked = /^(?:la )?pantalla (\w+)$/.exec(target) ?? /^(?:la )?(\w+) pantalla$/.exec(target)
  return asked ? (NUMBERS[asked[1]] ?? 0) : 0
}

/**
 * What a screenshot asked for picks among the sources ({ id, name }, screens' ids start with «screen:»):
 * { source } for one, { choices } for several, { tooMany: n } past six, { none: name } for nothing.
 * Nothing said, or the whole screen, is the first screen.
 */
function screenshotChoice(target, sources) {
  const screens = sources.filter(source => source.id.startsWith('screen:'))
  const words = plain(target).split(' ').filter(Boolean)
  while (words.length > 0 && LEADING.has(words[0])) words.shift()
  const said = words.join(' ')
  const asked = plain(target).replace(/^(?:la |el )/, '')
  if (said === '' || WHOLE_SCREEN.test(asked)) return screens[0] ? { source: screens[0] } : { none: 'la pantalla' }
  const number = screenNumber(asked)
  if (number > 0) return screens[number - 1] ? { source: screens[number - 1] } : { none: `la pantalla ${number}` }
  const windows = sources.filter(source => !source.id.startsWith('screen:') && (source.name !== OWN_WINDOW || said.includes('mastermind')))
  const byWhole = windows.filter(source => compact(source.name).includes(compact(said)))
  const named = byWhole.length > 0 ? byWhole : windows.filter(source => words.every(w => plain(source.name).split(' ').some(word => fits(w, word))))
  if (named.length === 0) return { none: said }
  if (named.length === 1) return { source: named[0] }
  if (named.length > CHOICES_MAX) return { tooMany: named.length }
  return { choices: named }
}

function createCapture({ desktopCapturer, screen, attachments }) {
  // The windows offered last: screenshotOf takes only one of them.
  let offered = new Set()

  const list = async () =>
    (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } })).map(({ id, name }) => ({ id, name }))

  function shotSize(max) {
    const sizes = screen.getAllDisplays().map(display => ({
      width: Math.round(display.bounds.width * display.scaleFactor),
      height: Math.round(display.bounds.height * display.scaleFactor),
    }))
    return {
      width: Math.min(max.width, Math.max(...sizes.map(size => size.width), 1)),
      height: Math.min(max.height, Math.max(...sizes.map(size => size.height), 1)),
    }
  }

  /** Takes the source's picture now and attaches it: { file, of } or { error }. */
  async function shoot(source) {
    const kind = source.id.startsWith('screen:') ? 'screen' : 'window'
    const taken = (await desktopCapturer.getSources({ types: [kind], thumbnailSize: shotSize(kind === 'screen' ? SHOT_MAX : WINDOW_MAX) })).find(each => each.id === source.id)
    if (!taken) return { error: 'gone', of: source.name }
    // Windows gives a minimized window no picture.
    if (taken.thumbnail.isEmpty()) return { error: 'minimized', of: source.name }
    const of = kind === 'screen' ? 'la pantalla' : source.name
    const label = kind === 'screen' ? 'pantallazo' : `pantallazo ${source.name}`
    const file = await attachments.addImage(new Uint8Array(taken.thumbnail.toPNG()), 'image/png', label)
    return file.error ? { error: file.error, of } : { file, of }
  }

  return {
    /** A screenshot of what was said: { file, of }, { choices: [{ id, name }] }, { tooMany }, { none } or { error }. */
    async screenshot(target) {
      try {
        const picked = screenshotChoice(target, await list())
        offered = new Set(picked.choices?.map(({ id }) => id))
        if (picked.source) return shoot(picked.source)
        if (picked.choices) return { choices: picked.choices.map(({ id, name }) => ({ id, name })) }
        return picked
      } catch {
        return { error: 'no-capture' }
      }
    },
    /** A screenshot of one of the choices offered, by its id. */
    async screenshotOf(id) {
      try {
        if (!offered.has(id)) return { error: 'gone' }
        const source = (await list()).find(each => each.id === id)
        return source ? shoot(source) : { error: 'gone' }
      } catch {
        return { error: 'no-capture' }
      }
    },
  }
}

module.exports = { createCapture, screenshotChoice }
