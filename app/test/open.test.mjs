// Opening a new conversation by voice: «abre una conversación en anduril (para …)» names a repository, and the
// window follows the session that appears there.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { callFrom, callRefusedFor, marksCallFrom, newSessionIn, openFrom, prFrom, sendsDraftFrom } from '../renderer/open.js'

const repo = name => ({ name, path: `E:\\Proyectos\\${name}` })
const REPOS = [repo('anduril'), repo('narsil-pet'), repo('narsil-check'), repo('narsil-mastermind'), repo('portfolio-v3')]

test('«abre una conversación en X» names a repository as Gemini may write it', () => {
  assert.deepEqual(openFrom('Abre una conversación en Anduril.', REPOS), { repo: REPOS[0] })
  assert.deepEqual(openFrom('abre una nueva conversación en narsil pet', REPOS), { repo: REPOS[1] })
  assert.deepEqual(openFrom('Crea una conversación nueva en el repositorio narcil check', REPOS), { repo: REPOS[2] })
  assert.deepEqual(openFrom('Narsil, abre una conversación en master mind', REPOS), { repo: REPOS[3] })
  assert.deepEqual(openFrom('ábreme una conversación en portfolio', REPOS), { repo: REPOS[4] })
  assert.deepEqual(openFrom('abrir conversación en andurill', REPOS), { repo: REPOS[0] })
})

test('«para …» after the name is the new conversation\'s task, as said', () => {
  assert.deepEqual(openFrom('Abre una conversación en Anduril para arreglar el login de Gmail.', REPOS), {
    repo: REPOS[0],
    task: 'arreglar el login de Gmail.',
  })
})

test('a name that fits no repository, or several, is said back', () => {
  assert.deepEqual(openFrom('abre una conversación en zelda', REPOS), { unknown: 'zelda' })
  assert.deepEqual(openFrom('abre una conversación en narsil', REPOS), { unknown: 'narsil' })
})

test('anything else is a message', () => {
  assert.equal(openFrom('abre el archivo de configuración', REPOS), undefined)
  assert.equal(openFrom('ve a la conversación pet', REPOS), undefined)
  assert.equal(openFrom('¿puedes abrir una conversación?', REPOS), undefined)
})

test('the session followed is a new one in that folder, or a worktree of it', () => {
  const awaiting = { path: 'E:\\Proyectos\\anduril', known: new Set(['old']) }
  const s = (sessionId, cwd) => ({ sessionId, cwd, status: 'idle' })
  assert.equal(newSessionIn([s('old', 'E:\\Proyectos\\anduril'), s('x', 'E:\\Proyectos\\anduril-two')], awaiting), undefined)
  assert.equal(newSessionIn([s('old', 'E:\\Proyectos\\anduril'), s('new', 'e:/proyectos/Anduril')], awaiting)?.sessionId, 'new')
  assert.equal(newSessionIn([s('wt', 'E:\\Proyectos\\anduril\\.claude\\worktrees\\login')], awaiting)?.sessionId, 'wt')
})

test('«confirmo» or «envíala» dictated, alone or after Narsil, sends the draft; anything longer is a message', () => {
  for (const text of ['Confirmo.', 'Narsil, confirmo', 'Narcil confirmo', 'Envíala', 'sí, envíala', 'Mándala.']) assert.equal(sendsDraftFrom(text), true, text)
  for (const text of ['confirmo que funciona', 'envía el archivo', 'abre una conversación en anduril', '', undefined]) assert.equal(sendsDraftFrom(text), false, String(text))
})

test('prFrom reads the number of the pull request a dictation asks to open', () => {
  const asks = {
    'Abre el PR 59.': 59,
    'Narsil, abre el PR #59': 59,
    'ábreme el pull request número 7': 7,
    'Muestra el pe erre 120': 120,
    'Abre la PR 3': 3,
  }
  for (const [text, number] of Object.entries(asks)) assert.equal(prFrom(text), number, text)
  for (const text of ['abre el PR', 'abre el archivo 59', 'el PR 59 tiene un error', 'abre una conversación en anduril', '', undefined]) assert.equal(prFrom(text), undefined, String(text))
})

test('«llama a Claude» and «abre la llamada» ask for a voice call with Claude, as Gemini may write them', () => {
  for (const text of ['Llama a Claude.', 'Narsil, llama a Claude', 'llámame a claude', 'Narsil, llámame.', 'Abre la llamada', 'abre una llamada con Claude', 'inicia la llamada con claude', 'Empieza una llamada.']) {
    assert.equal(callFrom(text), true, text)
  }
})

test('a message that only mentions a call or Claude is still a message', () => {
  for (const text of ['llama a Claude para que revise el login', 'la llamada de ayer falló', 'abre la llamada de la API en el código', 'habla con Claude', 'claude', '', undefined]) {
    assert.equal(callFrom(text), false, String(text))
  }
})

test('«el botón de llamada está aquí» marks the call button under the mouse; anything else is a message', () => {
  for (const text of ['El botón de llamada está aquí.', 'Narsil, el botón de la llamada está aquí', 'botón de llamada aquí', 'Marca el botón de llamada.']) {
    assert.equal(marksCallFrom(text), true, text)
  }
  for (const text of ['el botón de llamada no funciona', 'marca el botón', 'aquí', '', undefined]) {
    assert.equal(marksCallFrom(text), false, String(text))
  }
})

test('no call opens in a conversation waiting on a permission or a question, so no click can land on its card', () => {
  assert.equal(callRefusedFor({ status: 'waiting' }), 'waiting')
  assert.equal(callRefusedFor(undefined), 'none')
  for (const status of ['idle', 'done', 'working', 'error']) assert.equal(callRefusedFor({ status }), undefined, status)
})
