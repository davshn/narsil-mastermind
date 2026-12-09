import { test } from 'node:test'
import assert from 'node:assert/strict'

import { createSwitcher, switchFrom } from '../renderer/switch.js'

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

// The sessions open when these were dictated, and what Gemini wrote for them.
const MASTERMIND = session('mastermind', 'E:\\Proyectos\\narsil-mastermind', { title: 'narsil-mastermind' })
const ROBOT = session('robot', 'E:\\Proyectos\\narsil-boss\\.claude\\worktrees\\narsil-pet-robot-components-fc2c74', { title: 'narsil-pet-robot-components-fc2c74' })
const ANDURIL = session('anduril', 'E:\\Proyectos\\anduril-bot\\.claude\\worktrees\\own-server-cloud-135c10', { title: 'own-server-cloud-135c10' })
const OPEN = [MASTERMIND, ROBOT, ANDURIL]

test('«cambiar la conversación de…» and «cambia de conversación a…» are asked as well', () => {
  assert.deepEqual(switchFrom('Cambiar la conversación de Narsil Mastermind.', OPEN), { to: 'mastermind' })
  assert.deepEqual(switchFrom('cambia de conversación a mastermind', OPEN), { to: 'mastermind' })
  assert.deepEqual(switchFrom('Cambiar a la conversación robot', OPEN), { to: 'robot' })
})

test('a name Gemini spelled its own way still finds its session', () => {
  assert.deepEqual(switchFrom('Cambia a la conversación de Narciss Mastermind.', OPEN), { to: 'mastermind' })
  assert.deepEqual(switchFrom('ve a la conversación robo', OPEN), { to: 'robot' })
  assert.deepEqual(switchFrom('ve a la conversación anduri', OPEN), { to: 'anduril' })
  // Each word said must fit one of the session's, so two words that fit two sessions are read as a choice.
  assert.deepEqual(switchFrom('Cambiar la conversación de robo de anduri.', OPEN), { choices: [ROBOT, ANDURIL] })
  assert.deepEqual(switchFrom('ve a la conversación robot de narsil', OPEN), { to: 'robot' })
})

test('a session in a worktree also answers to its repository', () => {
  assert.deepEqual(switchFrom('ve a la conversación anduril', OPEN), { to: 'anduril' })
  assert.deepEqual(switchFrom('ve a la conversación anduril bot', OPEN), { to: 'anduril' })
  assert.deepEqual(switchFrom('ve a la conversación own server', OPEN), { to: 'anduril' })
  const SIBLING = session('sibling', 'E:\\Proyectos\\anduril-bot-worktrees\\voice-attachments', { title: 'voice-attachments' })
  assert.deepEqual(switchFrom('ve a la conversación anduril', [PET, SIBLING]), { to: 'sibling' })
  assert.deepEqual(switchFrom('ve a la conversación voice attachments', [PET, SIBLING]), { to: 'sibling' })
})

test('two sessions of one repository are read with their worktree, so the number picks the right one', () => {
  const { switcher, spoken, shown } = setup()
  const MAIN = session('main', 'E:\\Proyectos\\anduril-bot', { title: 'anduril-bot' })
  const SIBLING = session('sibling', 'E:\\Proyectos\\anduril-bot-worktrees\\voice-attachments', { title: 'voice-attachments', status: 'working' })
  assert.equal(switcher.dictation('ve a la conversación anduril', [MAIN, SIBLING], 'pet'), true)
  assert.deepEqual(spoken, ['Hay dos con ese nombre. Uno: anduril-bot, en reposo. Dos: anduril-bot, voice-attachments, trabajando. ¿Cuál? Dicta su número.'])
  assert.equal(switcher.dictation('la dos', [MAIN, SIBLING], 'pet'), true)
  assert.deepEqual(shown, ['sibling'])
  assert.equal(spoken.at(-1), 'Ahora veo anduril-bot, voice-attachments.')
})

test('words that fit no session are a message, however close the command', () => {
  assert.equal(switchFrom('cambiar la conversación de tono', OPEN), undefined)
  assert.equal(switchFrom('ve a la conversación de la casa', OPEN), undefined)
  assert.equal(switchFrom('cambia de conversación a otra cosa', OPEN), undefined)
})

test('without «conversación» it is a message, even when it names a session', () => {
  assert.equal(switchFrom('Cambiar a Narsil Mastermind', OPEN), undefined)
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

test('there is no following the hub any more: «sigue la que más me necesita» is a message', () => {
  assert.equal(switchFrom('Sigue la que más me necesita.', SESSIONS), undefined)
  assert.equal(switchFrom('Vuelve al automático', SESSIONS), undefined)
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
  assert.equal(switcher.dictation('sigue la que más me necesita', SESSIONS, 'check'), false)
  assert.deepEqual(shown, ['pet'])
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
