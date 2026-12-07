// What the window sends for the files attached to a message, and what it says when one could not be attached.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { ATTACHED_MAX, attachError, sizeLabel, withAttachments } from '../renderer/attachments.js'

const shot = { path: 'C:\\Users\\me\\AppData\\Local\\narsil-mastermind\\attachments\\20261207-163305-a1b2c3-shot.png', name: 'shot.png', size: 2048 }
const doc = { path: 'C:\\Users\\me\\AppData\\Local\\narsil-mastermind\\attachments\\20261207-163306-d4e5f6-informe.pdf', name: 'informe.pdf', size: 3_500_000 }

test('the message carries each attached file by its path, after what you wrote', () => {
  assert.equal(withAttachments('Mira esto', []), 'Mira esto')
  assert.equal(withAttachments('Mira esto', [shot]), `Mira esto\n\nAdjunto (ábrelo con Read):\n- ${shot.path}`)
  assert.equal(withAttachments('', [shot, doc]), `Adjuntos (ábrelos con Read):\n- ${shot.path}\n- ${doc.path}`)
})

test('a file that could not be attached says why, in words', () => {
  assert.equal(attachError('video.mp4', 'too-big'), 'No se adjuntó «video.mp4»: pesa más de 30 MB.')
  assert.equal(attachError('fotos', 'not-a-file'), 'No se adjuntó «fotos»: no es un archivo.')
  assert.equal(attachError('dibujo.svg', 'not-an-image'), 'No se adjuntó «dibujo.svg»: no es una imagen que se pueda pegar.')
  assert.equal(attachError('x', 'unreadable'), 'No se adjuntó «x»: no se pudo leer.')
  assert.equal(attachError('once.png', 'over-limit'), 'No se adjuntó «once.png»: ya van 10 archivos en este mensaje.')
  assert.equal(attachError('x', 'whatever'), 'No se adjuntó «x»: no se pudo copiar.')
})

test('a size reads in bytes, KB or MB', () => {
  assert.equal(sizeLabel(900), '900 B')
  assert.equal(sizeLabel(2048), '2 KB')
  assert.equal(sizeLabel(3_500_000), '3.3 MB')
  assert.equal(ATTACHED_MAX, 10)
})
