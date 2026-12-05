import { test } from 'node:test'
import assert from 'node:assert/strict'

import { createSwitcher, switchFrom } from '../renderer/switch.js'
import { AUTO } from '../renderer/view.js'

const session = (sessionId, cwd, extra = {}) => ({ sessionId, cwd, title: '', status: 'idle', ...extra })
const PET = session('pet', 'E:\\Proyectos\\narsil-pet', { status: 'working' })
const CHECK = session('check', 'E:\\Proyectos\\narsil-check', { status: 'waiting' })
const MIND = session('mind', 'E:\\Proyectos\\narsil-mastermind')
const BOSS = session('boss', 'E:\\Proyectos\\narsil-mastermind', { role: 'orchestrator', title: 'Orquestadora' })
const SESSIONS = [PET, CHECK, MIND, BOSS]

test('«ve a la conversación» or «cambia a la conversación» and part of a session name shows that session', () => {
  assert.deepEqual(switchFrom('Ve a la conversación narsil-pet.', SESSIONS), { to: 'pet' })
  assert.deepEqual(switchFrom('cambia a la conversación pet', SESSIONS), { to: 'pet' })
  assert.deepEqual(switchFrom('Cámbiate a la conversación de Narsil Check', SESSIONS), { to: 'check' })
  assert.deepEqual(switchFrom('ve a conversación pet', SESSIONS), { to: 'pet' })
  // Gemini's other spellings of the name, and the words written apart.
  assert.deepEqual(switchFrom('ve a la conversación narcil pet', SESSIONS), { to: 'pet' })
  assert.deepEqual(switchFrom('Ve a la conversación master mind', SESSIONS), { choices: [MIND, BOSS] })
  assert.deepEqual(switchFrom('ve a la conversación orquestadora', SESSIONS), { to: 'boss' })
  // The tail of «Narsil» that opened the dictation.
  assert.deepEqual(switchFrom('Narsil, ve a la conversación pet', SESSIONS), { to: 'pet' })
})

test('without «conversación» it is a message, even when it names a session', () => {
  assert.equal(switchFrom('ve a pet', SESSIONS), undefined)
  assert.equal(switchFrom('Ve a narsil-pet.', SESSIONS), undefined)
  assert.equal(switchFrom('cambia a la orquestadora', SESSIONS), undefined)
  assert.equal(switchFrom('Cámbiate a la sesión de Narsil Check', SESSIONS), undefined)
})

test('a name that is a whole session name wins over the longer ones that hold it', () => {
  const NARSIL = session('narsil', 'E:\\Proyectos\\narsil')
  assert.deepEqual(switchFrom('ve a la conversación narsil', [PET, NARSIL, CHECK]), { to: 'narsil' })
  assert.deepEqual(switchFrom('ve a la conversación narsil', SESSIONS), { choices: [PET, CHECK, MIND, BOSS] })
})

test('a dictation that names no session is a message, even when it starts the same way', () => {
  assert.equal(switchFrom('cambia a la versión 2 el paquete', SESSIONS), undefined)
  assert.equal(switchFrom('ve a la conversación de ayer y resúmela', SESSIONS), undefined)
  assert.equal(switchFrom('revisa la conversación pet', SESSIONS), undefined)
  assert.equal(switchFrom('ve a la conversación', SESSIONS), undefined)
  // Too short to be a name.
  assert.equal(switchFrom('ve a la conversación p', SESSIONS), undefined)
  assert.equal(switchFrom('ve a la conversación pet', []), undefined)
})

test('«sigue la que más me necesita» goes back to following the hub', () => {
  assert.deepEqual(switchFrom('Sigue la que más me necesita.', SESSIONS), { to: AUTO })
  assert.deepEqual(switchFrom('vuelve a seguir la que más te necesita', SESSIONS), { to: AUTO })
  assert.deepEqual(switchFrom('Vuelve al automático', SESSIONS), { to: AUTO })
  assert.deepEqual(switchFrom('sigue la que más me necesita', []), { to: AUTO })
})

function setup() {
  let clock = 1_000
  const spoken = []
  const shown = []
  const switcher = createSwitcher({ speak: text => spoken.push(text), show: id => shown.push(id), now: () => clock })
  return { switcher, spoken, shown, at: ms => (clock += ms) }
}

test('the window shows the session named and says so, without «Narsil», which would wake the ear', () => {
  const { switcher, spoken, shown } = setup()
  assert.equal(switcher.dictation('ve a la conversación narsil-pet', SESSIONS, 'check'), true)
  assert.deepEqual(shown, ['pet'])
  assert.deepEqual(spoken, ['Ahora veo pet.'])
  assert.equal(switcher.dictation('ve a la conversación check', SESSIONS, 'check'), true)
  assert.deepEqual(shown, ['pet'])
  assert.equal(spoken.at(-1), 'Ya estás en check.')
  assert.equal(switcher.dictation('sigue la que más me necesita', SESSIONS, 'check'), true)
  assert.deepEqual(shown, ['pet', AUTO])
  assert.equal(spoken.at(-1), 'Sigo la que más te necesita.')
})

test('a message is left for the session shown', () => {
  const { switcher, spoken, shown } = setup()
  assert.equal(switcher.dictation('revisa el build', SESSIONS, 'pet'), false)
  assert.equal(switcher.dictation('cambia a la versión 2 el paquete', SESSIONS, 'pet'), false)
  assert.deepEqual([spoken, shown], [[], []])
})

test('a name that fits several reads them numbered, and «la dos» picks one', () => {
  const { switcher, spoken, shown } = setup()
  assert.equal(switcher.dictation('ve a la conversación mastermind', SESSIONS, 'pet'), true)
  assert.deepEqual(shown, [])
  assert.deepEqual(spoken, ['Hay dos con ese nombre. Uno: mastermind, en reposo. Dos: Orquestadora, en reposo. ¿Cuál? Dicta su número.'])
  assert.equal(switcher.dictation('la dos', SESSIONS, 'pet'), true)
  assert.deepEqual(shown, ['boss'])
  assert.equal(spoken.at(-1), 'Ahora veo Orquestadora.')
  // Answered: «la uno» is a message again.
  assert.equal(switcher.dictation('la uno', SESSIONS, 'pet'), false)
})

test('the choice waits half a minute; anything else drops it and is read as usual', () => {
  const { switcher, shown, at } = setup()
  switcher.dictation('ve a la conversación mastermind', SESSIONS, 'pet')
  at(31_000)
  assert.equal(switcher.dictation('la uno', SESSIONS, 'pet'), false)
  switcher.dictation('ve a la conversación mastermind', SESSIONS, 'pet')
  assert.equal(switcher.dictation('revisa el build', SESSIONS, 'pet'), false)
  assert.equal(switcher.dictation('la uno', SESSIONS, 'pet'), false)
  switcher.dictation('ve a la conversación mastermind', SESSIONS, 'pet')
  assert.equal(switcher.dictation('ve a la conversación pet', SESSIONS, 'check'), true)
  assert.deepEqual(shown, ['pet'])
  // A session that closed while you chose is not shown.
  switcher.dictation('ve a la conversación mastermind', SESSIONS, 'pet')
  assert.equal(switcher.dictation('la dos', [PET, MIND], 'pet'), true)
  assert.deepEqual(shown, ['pet'])
})

test('more sessions than can be read as numbered asks for more of the name', () => {
  const { switcher, spoken, shown } = setup()
  const many = Array.from({ length: 7 }, (_, i) => session(`s${i}`, `E:\\Proyectos\\narsil-${i}`))
  assert.equal(switcher.dictation('ve a la conversación narsil', many, 's0'), true)
  assert.deepEqual(shown, [])
  assert.deepEqual(spoken, ['Hay 7 con ese nombre: dime más de él.'])
  assert.equal(switcher.dictation('la uno', many, 's0'), false)
})
