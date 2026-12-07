// Scheduling a cloud task by voice: «programa una tarea en backend para …» names a repository and what to run when.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { scheduleFrom, scheduleOrder } from '../renderer/schedule.js'

const repo = name => ({ name, path: `E:\\Proyectos\\${name}` })
const REPOS = [repo('anduril'), repo('narsil-pet'), repo('narsil-check'), repo('narsil-mastermind'), repo('backendTemplate')]

test('«programa una tarea en X para …» names a repository and the task, as Gemini may write them', () => {
  assert.deepEqual(scheduleFrom('Programa una tarea en Anduril para revisar el correo cada día a las 8.', REPOS), {
    repo: REPOS[0],
    task: 'revisar el correo cada día a las 8.',
  })
  assert.deepEqual(scheduleFrom('prográmame una tarea en la nube en narsil pet para correr las pruebas cada lunes', REPOS), {
    repo: REPOS[1],
    task: 'correr las pruebas cada lunes',
  })
  assert.deepEqual(scheduleFrom('Crea una tarea programada en el repositorio narcil check para auditar dependencias los viernes', REPOS), {
    repo: REPOS[2],
    task: 'auditar dependencias los viernes',
  })
  assert.deepEqual(scheduleFrom('Narsil, programa una tarea en master mind para revisar los PR mañana a las 9', REPOS), {
    repo: REPOS[3],
    task: 'revisar los PR mañana a las 9',
  })
  assert.deepEqual(scheduleFrom('crea una tarea en la nube en backend template para actualizar paquetes cada mes', REPOS), {
    repo: REPOS[4],
    task: 'actualizar paquetes cada mes',
  })
})

test('a task with no «para …» names only the repository', () => {
  assert.deepEqual(scheduleFrom('programa una tarea en anduril', REPOS), { repo: REPOS[0] })
})

test('a name that fits no repository, or several, is said back', () => {
  assert.deepEqual(scheduleFrom('programa una tarea en zelda para algo', REPOS), { unknown: 'zelda' })
  assert.deepEqual(scheduleFrom('programa una tarea en narsil para algo', REPOS), { unknown: 'narsil' })
})

test('anything else is a message, «crea una tarea en anduril» among them: it is a to-do of Anduril', () => {
  assert.equal(scheduleFrom('crea una tarea en anduril para revisar el correo', REPOS), undefined)
  assert.equal(scheduleFrom('programa el envío del boletín', REPOS), undefined)
  assert.equal(scheduleFrom('abre una conversación en anduril', REPOS), undefined)
  assert.equal(scheduleFrom('¿puedes programar una tarea?', REPOS), undefined)
})

test('the order asks for one cloud task in that repository, and a question when what or when is unclear', () => {
  const order = scheduleOrder(REPOS[4], 'actualizar paquetes cada mes')
  for (const part of ['E:\\Proyectos\\backendTemplate', 'remote get-url origin', 'RemoteTrigger', '"create"', '"list"', 'actualizar paquetes cada mes', 'una sola pregunta', 'enlace']) {
    assert.ok(order.includes(part), part)
  }
})
