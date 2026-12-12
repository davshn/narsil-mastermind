// The top bar's Remote Control and Auto-fix: what the window asks the chosen conversation's Claude to do.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { SWITCHES, switchPrompt } from '../renderer/switches.js'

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
