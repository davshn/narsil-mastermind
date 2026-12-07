// Attaching by voice: «agrega un pantallazo de Chrome» or «… de la pantalla 2» takes that window or screen, and
// «agrega el archivo informe que está en Descargas» or «adjunta el archivo login» finds that file. Either becomes an
// attachment of your next message, as the clip's do. A name that fits several is read numbered, and «la dos»
// picks one. No DOM: app.js applies it.
import { NUMBERS, answerFrom, plain } from './approve.js'
import { ATTACHED_MAX, attachError } from './attachments.js'

// How long a numbered choice waits for its number, its reading of up to six included.
const CHOICE_MS = 60_000
const COUNTS = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis']

// A bare «captura» only after «toma», «saca» or «haz»: «agrega una captura de errores» asks Claude for code.
const SHOT = [
  /^(?:agrega|agregame|agregar|adjunta|adjuntame|adjuntar|anade|anademe|toma|tomame|saca|sacame|haz|hazme|manda|mandame) (?:un |una |el |la )?(?:pantallazo|captura de pantalla|screenshot|foto de (?:la )?pantalla)(?: (?:de|del) (.+))?$/,
  /^(?:toma|tomame|saca|sacame|haz|hazme) (?:un |una |la )?captura(?: (?:de|del) (.+))?$/,
]
// «adjunta» is only ever for this, so it may name no folder or the repository; «agrega», «añade» and «manda» are
// also how you ask Claude to add a file, so they need one of your folders.
const FILE = /^(agrega|agregame|adjunta|adjuntame|anade|anademe|manda|mandame) (?:el |la |un |una )?(?:archivo|documento|imagen|foto|pdf) (.+)$/
const WHERE = /^(.+?) (?:que (?:esta|tengo|hay) )?(?:en|de|del) (?:la carpeta (?:de )?|mis |mi |el |la )?(descargas|escritorio|documentos|imagenes|repositorio|repo|proyecto)$/
// A window's name holds no joining words: «un pantallazo de error en el readme» asks Claude for something.
const JOINED = /\b(?:al|en|para|que|con|sobre|donde|cuando)\b/
// A file's name starts with none: «una imagen de fondo en el escritorio» describes one to make.
const DESCRIBED = /^(?:de|del|para|con|en|sin|que)\b/
// Kind words around a request, left out: «oye, agrega … por favor».
const COURTESY = /^(?:oye|porfa|por favor) |(?: por favor| porfa| gracias)$/g
const PLACES = { descargas: 'descargas', escritorio: 'escritorio', documentos: 'documentos', imagenes: 'imagenes', repositorio: 'repositorio', repo: 'repositorio', proyecto: 'repositorio' }

/** What a dictation asks: { screenshot: target } or { file: name, place? }; undefined when it is a message. */
export function attachAskFrom(text) {
  const said = plain(String(text ?? ''))
    .replace(/^nar ?[sc]{1,2}i[sl]{0,2} /, '')
    .replace(COURTESY, '')
  const shot = SHOT.map(pattern => pattern.exec(said)).find(Boolean)
  if (shot) return JOINED.test(shot[1] ?? '') ? undefined : { screenshot: shot[1] ?? '' }
  const file = FILE.exec(said)
  if (!file) return undefined
  const isAttach = file[1].startsWith('adjunt')
  const where = WHERE.exec(file[2])
  const place = where ? PLACES[where[2]] : undefined
  if (!isAttach && (!place || place === 'repositorio')) return undefined
  const name = place ? where[1] : file[2]
  return DESCRIBED.test(name) ? undefined : place ? { file: name, place } : { file: name }
}

const REASONS = {
  minimized: of => `${of} está minimizada: ábrela y pídemelo de nuevo.`,
  gone: () => 'Eso ya no está: pídemelo de nuevo.',
  'no-capture': () => 'No pude tomar el pantallazo.',
}

/**
 * capture: { screenshot(target), screenshotOf(id) } and files: { find(query), found(id) } (the main process);
 * attach(file) adds a chip; room() says how many more files the message takes; repo() is the shown session's folder.
 */
export function createAttachVoice({ speak, capture, files, attach, room, repo, now = Date.now }) {
  // { kind, ids, question, until }: a numbered choice waiting for its number.
  let choice

  const full = () => speak(`Ya van ${ATTACHED_MAX} archivos en este mensaje.`)

  function done(result, kind, asked) {
    // Filled while it was taken (by the clip, or another ask): the copy is left out of the message.
    if (result?.file && room() <= 0) return full()
    if (result?.file) {
      attach(result.file)
      return speak(`Adjunté ${kind === 'shot' ? `el pantallazo de ${result.of}` : result.file.name}. Va con tu próximo mensaje.`)
    }
    if (result?.choices) {
      const labels = result.choices.map((option, i) => `${option.name} (${i + 1})`)
      choice = { kind, ids: result.choices.map(option => option.id), labels, question: { options: labels.map(label => ({ label })), multiSelect: false }, until: now() + CHOICE_MS }
      const read = result.choices.map((option, i) => `${NUMBERS[i]}: ${option.name}${option.where ? `, en ${option.where}` : ''}.`)
      return speak(`Hay ${COUNTS[result.choices.length]} ${kind === 'shot' ? 'ventanas' : 'archivos'} con ese nombre. ${read.join(' ')} ¿Cuál? Dicta su número.`)
    }
    if (result?.tooMany) return speak(`Hay ${result.tooMany} con ese nombre: dime más de él.`)
    if (result?.none !== undefined && kind === 'shot') {
      const screen = /^la (pantalla.*)$/.exec(String(result.none))
      return speak(screen ? `No hay ${screen[1]}.` : `No encuentro la ventana ${result.none}.`)
    }
    if (result?.none !== undefined) {
      const where = asked?.place ? (asked.place === 'repositorio' ? 'el repositorio' : asked.place) : 'tus carpetas ni en el repositorio'
      return speak(`No encontré ${asked?.file ?? 'ese archivo'} en ${where}.`)
    }
    const reason = REASONS[result?.error]
    if (reason) return speak(reason(result.of))
    return speak(attachError(result?.of ?? asked?.file ?? 'eso', result?.error))
  }

  const failed = () => ({ error: 'unreadable' })

  return {
    /** Whether the dictation was for attaching, then done (the work goes on, and says how it went). */
    dictation(text) {
      const waiting = choice
      choice = undefined
      if (waiting && now() <= waiting.until) {
        const picked = answerFrom(waiting.question, String(text ?? '')).chosen
        if (picked.length === 1) {
          if (room() <= 0) {
            full()
            return true
          }
          const id = waiting.ids[waiting.labels.indexOf(picked[0])]
          const taking = waiting.kind === 'shot' ? capture.screenshotOf(id) : files.found(id)
          void taking.catch(failed).then(result => done(result, waiting.kind))
          return true
        }
      }
      const asked = attachAskFrom(text)
      if (!asked) return false
      if (room() <= 0) {
        full()
        return true
      }
      if ('screenshot' in asked) {
        void capture.screenshot(asked.screenshot).catch(failed).then(result => done(result, 'shot', asked))
        return true
      }
      const query = { name: asked.file, ...(asked.place ? { place: asked.place } : {}), ...(repo() ? { repo: repo() } : {}) }
      void files.find(query).catch(failed).then(result => done(result, 'file', asked))
      return true
    },
  }
}
