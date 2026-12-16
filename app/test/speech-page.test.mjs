import { test } from 'node:test'
import assert from 'node:assert/strict'

import { SPOKEN_WAIT_MS, briefText, createReader, createSpeaker, pieces, reportSpeech, spokenText } from '../renderer/speech.js'

const tick = () => new Promise(resolve => setImmediate(resolve))

test('an answer is read whole, without code blocks, tables, paths or link addresses', () => {
  const answer = [
    '## Listo',
    '',
    'Cambié **dos** archivos y la prueba `npm test` pasa.',
    '',
    '```js',
    'const secret = 1',
    '```',
    '',
    '| Archivo | Cambio |',
    '| --- | --- |',
    '| a.js | b |',
    '',
    '- Ver [el PR](https://github.com/x/y/pull/7) y https://example.com/z.',
    '- El archivo E:\\Proyectos\\narsil-mastermind\\app\\voice\\speech.cjs cambió, y `src/a/b/c/d/e/f/very/long/path/file.ts` también.',
    '1. Último _punto_.',
  ].join('\n')
  assert.equal(spokenText(answer), 'Listo. Cambié dos archivos y la prueba npm test pasa. Ver el PR y. El archivo cambió, y también. Último punto.')
  assert.equal(spokenText('```\nonly code\n```'), '')
  assert.equal(spokenText(''), '')
})

test('a report is read as who and how it is, then the decision, then the summary', () => {
  const report = [
    'STATUS: needs-decision',
    'DECISION: ¿Hago push y abro el PR? (Sí / Todavía no)',
    'SUMMARY: El paso 7 está listo. Las pruebas pasan.',
    'DETAILS: mucho detalle que no se lee',
    'IDEAS: none',
    'NEXT: push',
  ].join('\n')
  assert.equal(reportSpeech(report, 'pet'), 'pet necesita una decisión. ¿Hago push y abro el PR? (Sí / Todavía no). El paso 7 está listo. Las pruebas pasan.')
  assert.equal(reportSpeech('Intro.\n\nSTATUS: done\nDECISION: none\nSUMMARY: Terminado, PR #8.', 'boss'), 'boss terminó. Terminado, PR #8.')
  assert.equal(reportSpeech('STATUS: blocked\nDECISION: ninguna\nSUMMARY: Falta acceso a `gh`.', 'x'), 'x está bloqueada. Falta acceso a gh.')
  assert.equal(reportSpeech('STATUS: plan\nSUMMARY: Propongo esto.', 'x'), 'x propone un plan. Propongo esto.')
  assert.equal(reportSpeech('STATUS: working\nSUMMARY: Sigo.', 'x'), 'x sigue trabajando. Sigo.')
  assert.equal(reportSpeech('Una respuesta normal.', 'x'), undefined)
  assert.equal(reportSpeech('Texto con STATUS: done en medio.', 'x'), undefined)
})

test('long readings are split at sentence ends, each piece short enough to ask for', () => {
  assert.deepEqual(pieces('Hola. ¿Qué tal? Bien!', 12), ['Hola.', '¿Qué tal?', 'Bien!'])
  assert.deepEqual(pieces('Uno dos. Tres cuatro.', 100), ['Uno dos. Tres cuatro.'])
  const long = 'palabra '.repeat(50).trim()
  const split = pieces(long, 60)
  assert.ok(split.every(piece => piece.length <= 60))
  assert.equal(split.join(' '), long)
  assert.deepEqual(pieces('   ', 10), [])
})

test('by default a piece is at most 300 characters, so Fish Audio reads each in seconds', () => {
  const answer = 'Esta es una frase de prueba para una respuesta larga de la sesión. '.repeat(15).trim()
  const split = pieces(answer)
  assert.ok(split.length >= 4, `${split.length} pieces`)
  assert.ok(split.every(piece => piece.length <= 300), JSON.stringify(split.map(piece => piece.length)))
  assert.equal(split.join(' '), answer)
})

test('the reader says only answers that arrive while a session is shown, reports as reports', () => {
  const reader = createReader()
  const old = [{ from: 'you', text: 'hola', at: 1 }, { from: 'claude', text: 'Respuesta vieja.', at: 2 }]
  assert.deepEqual(reader.chat('local_a', 'pet', old), [])
  const newer = [...old, { from: 'you', text: 'otra', at: 3 }, { from: 'claude', text: 'Nueva **respuesta**.', at: 4 }]
  assert.deepEqual(reader.chat('local_a', 'pet', newer), ['Nueva respuesta.'])
  assert.deepEqual(reader.chat('local_a', 'pet', newer), [])
  const report = [...newer, { from: 'claude', text: 'STATUS: done\nDECISION: none\nSUMMARY: Listo.', at: 5 }]
  assert.deepEqual(reader.chat('local_a', 'pet', report), ['pet terminó. Listo.'])
  // Another session: what it already had is not read.
  assert.deepEqual(reader.chat('local_b', 'boss', [{ from: 'claude', text: 'De antes.', at: 9 }]), [])
  assert.deepEqual(reader.chat('local_b', 'boss', [{ from: 'claude', text: 'De antes.', at: 9 }, { from: 'claude', text: '```\nx\n```', at: 10 }]), [])
})

test('switching to a session, its last answer is read: a report as a report, nothing when it has none', () => {
  const reader = createReader()
  const chat = [{ from: 'claude', text: 'Primera.', at: 1 }, { from: 'claude', text: 'La **última** respuesta.', at: 2 }, { from: 'you', text: 'gracias', at: 3 }]
  assert.equal(reader.last('local_a', 'pet', chat), 'La última respuesta.')
  assert.equal(reader.last('local_b', 'pet', [{ from: 'claude', text: 'STATUS: done\nDECISION: none\nSUMMARY: Listo.', at: 1 }]), 'pet terminó. Listo.')
  assert.equal(reader.last('local_c', 'pet', [{ from: 'you', text: 'hola', at: 1 }]), undefined)
  assert.equal(reader.last('local_d', 'pet', [{ from: 'claude', text: '```\nx\n```', at: 1 }]), undefined)
  assert.equal(reader.last('local_e', 'pet', []), undefined)
})

test('switching back to a session whose last answer was read says nothing until a new one arrives', () => {
  const reader = createReader()
  const chat = [{ from: 'claude', text: 'La respuesta.', at: 2 }]
  assert.equal(reader.last('local_a', 'pet', chat), 'La respuesta.')
  assert.equal(reader.last('local_b', 'boss', [{ from: 'claude', text: 'Otra.', at: 2 }]), 'Otra.')
  assert.equal(reader.last('local_a', 'pet', chat), null)
  assert.equal(reader.last('local_a', 'pet', [...chat, { from: 'you', text: 'sigue', at: 3 }]), null)
  assert.equal(reader.last('local_a', 'pet', [...chat, { from: 'claude', text: 'Una nueva.', at: 4 }]), 'Una nueva.')
})

test('an answer read as it arrived is not read again on switching back', () => {
  const reader = createReader()
  const old = [{ from: 'claude', text: 'De antes.', at: 1 }]
  assert.deepEqual(reader.chat('local_a', 'pet', old), [])
  const newer = [...old, { from: 'claude', text: 'Recién llegada.', at: 2 }]
  assert.deepEqual(reader.chat('local_a', 'pet', newer), ['Recién llegada.'])
  assert.deepEqual(reader.chat('local_b', 'boss', []), [])
  assert.deepEqual(reader.chat('local_a', 'pet', newer), [])
  assert.equal(reader.last('local_a', 'pet', newer), null)
})

test('no path or file name is read, however short, while a slash between words is kept', () => {
  assert.equal(spokenText('Cambié `hooks/speak.ts` y speech.js, también README.md (Sí / No).'), 'Cambié y, también (Sí / No).')
  assert.equal(spokenText('Probé la v1.2 y pasa.'), 'Probé la v1.2 y pasa.')
})

test('without a summary, only the first two sentences are read, without titles', () => {
  const answer = '## Resultado\n\nPrimera frase. Segunda frase. Tercera frase.\n\n- Un punto más.'
  assert.equal(briefText(answer), 'Primera frase. Segunda frase.')
  assert.equal(briefText('# Solo un título'), '')
})

test('the reader never reads entries a session rebuilt, which are already old', () => {
  const reader = createReader()
  assert.deepEqual(reader.chat('local_a', 'pet', [{ from: 'claude', text: 'Vieja.', at: 1 }], 0), [])
  const seeded = [
    { from: 'you', text: 'hola', at: 5, seeded: true },
    { from: 'claude', text: 'Respuesta vieja.', at: 6, seeded: true },
  ]
  assert.deepEqual(reader.chat('local_a', 'pet', seeded, 0), [])
  assert.deepEqual(reader.chat('local_a', 'pet', [...seeded, { from: 'claude', text: 'Nueva.', at: 7 }], 0), ['Nueva.'])
})

test('an answer being summarized is read by its summary once it comes, or briefly once the wait is over, in order', () => {
  const reader = createReader()
  assert.deepEqual(reader.chat('local_a', 'pet', [], 0), [])
  const long = 'Primera frase. Segunda frase. Tercera frase.'
  const waiting = [{ from: 'claude', text: long, at: 1, summarizing: true }]
  assert.deepEqual(reader.chat('local_a', 'pet', waiting, 1000), [])
  const report = { from: 'claude', text: 'STATUS: done\nDECISION: none\nSUMMARY: Listo.', at: 2 }
  assert.deepEqual(reader.chat('local_a', 'pet', [...waiting, report], 2000), [])
  const summarized = [{ from: 'claude', text: long, at: 1, spoken: 'En resumen, todo bien.' }, report]
  assert.deepEqual(reader.chat('local_a', 'pet', summarized, 3000), ['En resumen, todo bien.', 'pet terminó. Listo.'])
  assert.deepEqual(reader.chat('local_a', 'pet', summarized, 4000), [])

  const late = [...summarized, { from: 'claude', text: long, at: 3, summarizing: true }]
  assert.deepEqual(reader.chat('local_a', 'pet', late, 5000), [])
  assert.deepEqual(reader.chat('local_a', 'pet', late, 5000 + SPOKEN_WAIT_MS), ['Primera frase. Segunda frase.'])
})

test('switching to a session, its last answer is read by its summary when it has one', () => {
  const reader = createReader()
  const chat = [{ from: 'claude', text: 'Primera. Segunda. Tercera.', at: 1, seeded: true, spoken: 'Un resumen.' }]
  assert.equal(reader.last('local_a', 'pet', chat), 'Un resumen.')
  assert.equal(reader.last('local_b', 'pet', [{ from: 'claude', text: '# Título\n\nPrimera. Segunda. Tercera.', at: 1 }]), 'Primera. Segunda.')
})

test('the reader says a warning once, when it appears, not those there at the start', () => {
  const reader = createReader()
  assert.deepEqual(reader.warnings(['Falta el plan.']), [])
  assert.deepEqual(reader.warnings(['Falta el plan.', 'pet espera una decisión.']), ['pet espera una decisión.'])
  assert.deepEqual(reader.warnings(['pet espera una decisión.']), [])
  assert.deepEqual(reader.warnings([]), [])
  assert.deepEqual(reader.warnings(['pet espera una decisión.']), ['pet espera una decisión.'])
})

// A speaker with a fake Gemini and a fake player the test finishes by hand.
function speakerSetup({ fail, pieceMax = 12 } = {}) {
  const asked = []
  const played = []
  const states = []
  const errors = []
  const pieces = []
  const speaker = createSpeaker({
    say: async text => {
      asked.push(text)
      if (fail?.(text)) return fail(text)
      return { audio: `audio:${text}` }
    },
    play: audio => {
      const playing = { audio, stopped: false }
      playing.done = new Promise(resolve => (playing.finish = resolve))
      playing.stop = () => {
        playing.stopped = true
        playing.finish()
      }
      played.push(playing)
      return playing
    },
    onState: state => states.push(state),
    onError: error => errors.push(error),
    onPiece: text => pieces.push(text),
    pieceMax,
  })
  return { speaker, asked, played, states, errors, pieces }
}

test('the speaker reads in order, fetching the next piece while one plays', async () => {
  const { speaker, asked, played, states } = speakerSetup()
  speaker.add('Hola. ¿Qué tal?')
  speaker.add('Adiós.')
  await tick()
  assert.deepEqual(played.map(p => p.audio), ['audio:Hola.'])
  assert.deepEqual(asked, ['Hola.', '¿Qué tal?'])
  assert.deepEqual(states, ['speaking'])
  played[0].finish()
  await tick()
  assert.deepEqual(played.map(p => p.audio), ['audio:Hola.', 'audio:¿Qué tal?'])
  assert.deepEqual(asked, ['Hola.', '¿Qué tal?', 'Adiós.'])
  played[1].finish()
  await tick()
  played[2].finish()
  await tick()
  assert.deepEqual(played.map(p => p.audio), ['audio:Hola.', 'audio:¿Qué tal?', 'audio:Adiós.'])
  assert.deepEqual(states, ['speaking', 'idle'])
})

test('stop silences it now and drops what was waiting; muted, nothing is fetched', async () => {
  const { speaker, asked, played, states } = speakerSetup()
  speaker.add('Uno. Dos. Tres.')
  await tick()
  speaker.stop()
  assert.equal(played[0].stopped, true)
  await tick()
  assert.equal(played.length, 1)
  assert.equal(states.at(-1), 'idle')
  speaker.setMuted(true)
  speaker.add('Nada de esto.')
  await tick()
  assert.equal(asked.length, 2)
  speaker.setMuted(false)
  speaker.add('Esto sí.')
  await tick()
  assert.equal(played.at(-1).audio, 'audio:Esto sí.')
})

test('muting while it reads stops it', async () => {
  const { speaker, played } = speakerSetup()
  speaker.add('Uno.')
  await tick()
  speaker.setMuted(true)
  assert.equal(played[0].stopped, true)
  assert.equal(speaker.isMuted(), true)
})

test('a piece Gemini fails is skipped; without a key it stops and says so once', async () => {
  const skip = speakerSetup({ pieceMax: 6, fail: text => (text === 'Mal.' ? { error: 'http', message: '500: boom' } : undefined) })
  skip.speaker.add('Bien. Mal. Bien2.')
  await tick()
  skip.played[0].finish()
  await tick()
  await tick()
  assert.deepEqual(skip.played.map(p => p.audio), ['audio:Bien.', 'audio:Bien2.'])
  assert.deepEqual(skip.errors, [{ error: 'http', message: '500: boom' }])

  const nokey = speakerSetup({ fail: () => ({ error: 'no-key' }) })
  nokey.speaker.add('Uno. Dos.')
  nokey.speaker.add('Tres.')
  await tick()
  await tick()
  assert.equal(nokey.played.length, 0)
  assert.deepEqual(nokey.errors, [{ error: 'no-key' }])
  assert.equal(nokey.states.at(-1), 'idle')
})

test('first reads ahead of the queue, cutting the piece playing, and says when it ends', async () => {
  const { speaker, played } = speakerSetup()
  speaker.add('Uno. Dos. Tres.')
  await tick()
  const reading = speaker.first('Permiso.')
  assert.equal(played[0].stopped, true)
  await tick()
  await tick()
  assert.equal(played.at(-1).audio, 'audio:Permiso.')
  let result
  void reading.then(r => (result = r))
  await tick()
  assert.equal(result, undefined)
  played.at(-1).finish()
  await tick()
  assert.equal(result, 'done')
  await tick()
  await tick()
  assert.equal(played.at(-1).audio, 'audio:Tres.')
})

test('a long first ends after its last piece; two firsts keep their order', async () => {
  const { speaker, played } = speakerSetup({ pieceMax: 6 })
  const one = speaker.first('Uno. Dos.')
  const two = speaker.first('Tres.')
  const results = []
  void one.then(r => results.push(['one', r]))
  void two.then(r => results.push(['two', r]))
  for (let i = 0; i < 3; i++) {
    await tick()
    await tick()
    played.at(-1).finish()
  }
  await tick()
  assert.deepEqual(played.map(p => p.audio), ['audio:Uno.', 'audio:Dos.', 'audio:Tres.'])
  assert.deepEqual(results, [['one', 'done'], ['two', 'done']])
})

test('first says failed when Gemini fails, stopped when stopped, muted when muted', async () => {
  const failing = speakerSetup({ fail: () => ({ error: 'http' }) })
  assert.equal(await failing.speaker.first('Mal.'), 'failed')
  const nokey = speakerSetup({ fail: () => ({ error: 'no-key' }) })
  assert.equal(await nokey.speaker.first('Mal.'), 'failed')

  const stopping = speakerSetup()
  const stopped = stopping.speaker.first('Uno.')
  await tick()
  await tick()
  stopping.speaker.stop()
  assert.equal(await stopped, 'stopped')
  const waiting = stopping.speaker.first('Dos.')
  stopping.speaker.stop()
  assert.equal(await waiting, 'stopped')

  const muting = speakerSetup()
  const muted = muting.speaker.first('Uno.')
  await tick()
  muting.speaker.setMuted(true)
  assert.equal(await muted, 'muted')
  assert.equal(await muting.speaker.first('Dos.'), 'muted')
  assert.equal(muting.asked.includes('Dos.'), false)
})

test('a dot inside a word, as in a file name or a version, does not end a sentence', () => {
  assert.deepEqual(pieces('Edita README.md ahora. Usa v1.2 luego.', 100), ['Edita README.md ahora. Usa v1.2 luego.'])
  assert.deepEqual(pieces('Abre README.md. Listo.', 12), ['Abre', 'README.md.', 'Listo.'])
})

test('held, the queue waits while first still reads; released, it goes on', async () => {
  const { speaker, played } = speakerSetup()
  speaker.hold(true)
  speaker.add('Uno.')
  await tick()
  assert.equal(played.length, 0)
  const reading = speaker.first('Permiso.')
  await tick()
  await tick()
  assert.deepEqual(played.map(p => p.audio), ['audio:Permiso.'])
  played[0].finish()
  assert.equal(await reading, 'done')
  await tick()
  await tick()
  assert.equal(played.length, 1)
  speaker.hold(false)
  await tick()
  await tick()
  assert.equal(played.at(-1).audio, 'audio:Uno.')
})

test('the speaker says which piece it plays as each starts, not as it is fetched', async () => {
  const { speaker, asked, played, pieces } = speakerSetup()
  speaker.add('Hola. ¿Qué tal?')
  await tick()
  assert.deepEqual(asked, ['Hola.', '¿Qué tal?'])
  assert.deepEqual(pieces, ['Hola.'])
  played[0].finish()
  await tick()
  assert.deepEqual(pieces, ['Hola.', '¿Qué tal?'])
})

test('a sentence that says Narsil is a piece of its own, so only it keeps the word from opening a dictation', () => {
  assert.deepEqual(pieces('narsil-mastermind necesita una decisión. ¿Apruebas el plan? Sí o no.'), [
    'narsil-mastermind necesita una decisión.',
    '¿Apruebas el plan? Sí o no.',
  ])
  assert.deepEqual(pieces('Listo. Le avisé a Narcil. Sigo.'), ['Listo.', 'Le avisé a Narcil.', 'Sigo.'])
  assert.deepEqual(pieces('Uno. Dos. Tres.'), ['Uno. Dos. Tres.'])
})
