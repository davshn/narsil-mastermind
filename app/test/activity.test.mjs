// Claude's actions in the chat: taken from the map's events, each session's own, and grouped between messages.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { activityHead, createActivity, withActivity } from '../renderer/activity.js'

let seq = 0
const ev = (kind, fields) => ({ seq: ++seq, sessionId: 'local_a1', kind, at: seq * 10, ...fields })

test("a session's tool calls are kept with how each ended; its messages, model steps and hooks are not actions", () => {
  const activity = createActivity()
  activity.take([
    ev('begin', { id: 'm1', station: 'you', label: 'Mensaje nuevo', from: 'inbound', status: 'ok' }),
    ev('begin', { id: 's1', station: 'model', label: 'Opus piensa', from: 'core' }),
    ev('begin', { id: 'h1', station: 'hooks', label: 'Revisa antes de Bash', status: 'ok' }),
    ev('begin', { id: 't1', station: 'files', label: 'Edita app.js', from: 'core', tool: 'Edit' }),
    ev('begin', { id: 't2', station: 'terminal', label: 'Ejecuta npm test', from: 'core', tool: 'Bash' }),
    ev('begin', { id: 't3', station: 'files', label: 'Lee x.md', from: 'agents', agentId: 'agent-1', tool: 'Read' }),
    ev('begin', { id: 't4', station: 'network', label: 'Busca en la web', from: 'core', tool: 'WebSearch' }),
    ev('finish', { id: 't1', status: 'ok' }),
    ev('finish', { id: 't2', status: 'err' }),
    ev('finish', { id: 't4', status: 'block' }),
    { ...ev('begin', { id: 'o1', station: 'files', label: 'Otra', tool: 'Read' }), sessionId: 'local_b2' },
  ])
  assert.deepEqual(
    activity.of('local_a1').map(a => [a.label, a.status, a.isAgent]),
    [
      ['Edita app.js', 'ok', false],
      ['Ejecuta npm test', 'err', false],
      ['Lee x.md', 'run', true],
      ['Busca en la web', 'block', false],
    ],
  )
  assert.deepEqual(activity.of('local_b2').map(a => a.label), ['Otra'])
  assert.deepEqual(activity.of('local_zz'), [])
})

test("an event seen before is not taken twice; a turn's end, an agent's end, a background task and a reset close or clear", () => {
  const activity = createActivity()
  const begun = [
    ev('begin', { id: 'a', station: 'terminal', label: 'Ejecuta build', from: 'core', tool: 'Bash' }),
    ev('begin', { id: 'b', station: 'terminal', label: 'Servidor', from: 'core', tool: 'Bash' }),
    ev('begin', { id: 'c', station: 'files', label: 'Lee y', from: 'agents', agentId: 'agent-2', tool: 'Read' }),
  ]
  activity.take(begun)
  activity.take(begun)
  activity.take([ev('background', { id: 'b', task: 'task-1' }), ev('turn-end', {}), ev('agent-done', { agentId: 'agent-2' })])
  assert.deepEqual(activity.of('local_a1').map(a => a.status), ['ok', 'run', 'ok'])
  activity.take([ev('settle', { task: 'task-1', status: 'err' })])
  assert.deepEqual(activity.of('local_a1').map(a => a.status), ['ok', 'err', 'ok'])
  activity.take([ev('reset', {})])
  assert.deepEqual(activity.of('local_a1'), [])
})

test('each session keeps its newest actions only, and a restarted hub starts the count over', () => {
  const activity = createActivity({ max: 3 })
  activity.take([1, 2, 3, 4].map(n => ev('begin', { id: `n${n}`, station: 'files', label: `L${n}`, tool: 'Read' })))
  assert.deepEqual(activity.of('local_a1').map(a => a.label), ['L2', 'L3', 'L4'])
  activity.restart()
  assert.deepEqual(activity.of('local_a1'), [])
  activity.take([{ seq: 1, sessionId: 'local_a1', kind: 'begin', at: 1, id: 'r1', station: 'files', label: 'Again', tool: 'Read' }])
  assert.deepEqual(activity.of('local_a1').map(a => a.label), ['Again'])
})

test('the actions between two messages make one row, in order; a message at the same moment goes first', () => {
  const chat = [
    { from: 'you', text: 'Revisa', at: 100 },
    { from: 'claude', text: 'Listo', at: 400 },
    { from: 'you', text: 'Gracias', at: 500 },
  ]
  const actions = [
    { id: 'x', label: 'Antes', status: 'ok', at: 50 },
    { id: 'a', label: 'Lee', status: 'ok', at: 100 },
    { id: 'b', label: 'Edita', status: 'ok', at: 200 },
    { id: 'c', label: 'Prueba', status: 'run', at: 600 },
  ]
  assert.deepEqual(
    withActivity(chat, actions).map(item => (item.message ? item.message.text : item.actions.map(a => a.label))),
    ['Revisa', ['Lee', 'Edita'], 'Listo', 'Gracias', ['Prueba']],
  )
  assert.deepEqual(withActivity([], actions.slice(0, 2)).map(item => item.actions.map(a => a.label)), [['Antes', 'Lee']])
})

test("a row names how many actions it holds and the last one, with how it ended", () => {
  assert.equal(activityHead([{ label: 'Lee', status: 'ok' }]), '1 acción · ✓ Lee')
  assert.equal(activityHead([{ label: 'Lee', status: 'ok' }, { label: 'Ejecuta npm test', status: 'run' }]), '2 acciones · … Ejecuta npm test')
  assert.equal(activityHead([{ label: 'Edita', status: 'err' }]), '1 acción · ✗ Edita')
  assert.equal(activityHead([{ label: 'Bash', status: 'block' }]), '1 acción · ⊘ Bash')
})
