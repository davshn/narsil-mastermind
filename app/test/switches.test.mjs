// The top bar's Remote Control and Auto-fix switches: what they show, and what the window asks Claude to do.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { PENDING_MS, SWITCHES, switchPrompt, switchView } from '../renderer/switches.js'

test('Remote Control is asked of this session through the app tool, on or off', () => {
  const on = switchPrompt('remote', true)
  assert.match(on, /^Activa el control remoto de esta sesión/)
  assert.match(on, /mcp__ccd_session_mgmt__set_remote_control/)
  assert.match(on, /session_id "self"/)
  assert.match(on, /enabled true/)
  const off = switchPrompt('remote', false)
  assert.match(off, /^Desactiva el control remoto/)
  assert.match(off, /enabled false/)
})

test("Auto-fix is asked for the session's pull request, both switches together", () => {
  const on = switchPrompt('autofix', true)
  assert.match(on, /^Activa el Auto-fix del pull request de esta sesión/)
  assert.match(on, /mcp__ccd_pr__get_status/)
  assert.match(on, /mcp__ccd_pr__set_monitor/)
  assert.match(on, /auto_fix true y address_comments true/)
  assert.match(switchPrompt('autofix', false), /auto_fix false y address_comments false/)
})

test('every prompt asks for that alone and for the result; anything else asks nothing', () => {
  for (const kind of Object.keys(SWITCHES)) {
    for (const isOn of [true, false]) assert.match(switchPrompt(kind, isOn), /Haz solo eso y dime cómo quedó\.$/)
  }
  assert.equal(switchPrompt('nope', true), undefined)
  assert.equal(switchPrompt('remote', 'yes'), undefined)
})

test('each switch shows what the app says for the chosen conversation, and offers the other', () => {
  const read = { remote: true, autoFix: false, pr: 78 }
  assert.deepEqual(switchView('remote', read, undefined, 0), {
    isOn: true,
    isDisabled: false,
    isBusy: false,
    title: 'Control remoto activado. Pulsa para desactivarlo.',
  })
  assert.deepEqual(switchView('autofix', read, undefined, 0), {
    isOn: false,
    isDisabled: false,
    isBusy: false,
    title: 'Auto-fix desactivado en el pull request #78. Pulsa para activarlo.',
  })
})

test('with no conversation, an unknown state, or no open pull request, the switch is off and says why', () => {
  for (const kind of Object.keys(SWITCHES)) {
    assert.deepEqual(switchView(kind, undefined, undefined, 0), { isOn: false, isDisabled: true, isBusy: false, title: 'Elige una conversación.' })
    const unknown = switchView(kind, null, undefined, 0)
    assert.equal(unknown.isDisabled, true)
    assert.match(unknown.title, /^No se sabe/)
  }
  const noPr = switchView('autofix', { remote: true, autoFix: null }, undefined, 0)
  assert.deepEqual(noPr, { isOn: false, isDisabled: true, isBusy: false, title: 'Esta conversación no tiene un pull request abierto.' })
  assert.equal(switchView('remote', { remote: true, autoFix: null }, undefined, 0).isDisabled, false)
})

test('a change asked waits, showing the state wanted, until the app shows it or two minutes pass', () => {
  const pending = { isOn: true, at: 1000 }
  assert.deepEqual(switchView('remote', { remote: false, autoFix: null }, pending, 2000), {
    isOn: true,
    isDisabled: false,
    isBusy: true,
    title: 'Esperando a que Claude lo active…',
  })
  assert.equal(switchView('remote', { remote: true, autoFix: null }, pending, 2000).isBusy, false)
  const late = switchView('remote', { remote: false, autoFix: null }, pending, 1000 + PENDING_MS)
  assert.equal(late.isBusy, false)
  assert.equal(late.isOn, false)
  assert.match(switchView('autofix', { remote: false, autoFix: true, pr: 1 }, { isOn: false, at: 0 }, 5).title, /desactive/)
})
