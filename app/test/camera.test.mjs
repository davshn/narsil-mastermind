// The camera in the main process: only the window's own page may open it, for video alone, and the camera's
// panel reads the window's CPU as a share of the whole computer.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import camera from '../camera.cjs'
import pageProtocol from '../page-protocol.cjs'

const { allowsPermission, cpuPercent } = camera
const { PAGE_URL } = pageProtocol

test('the page may open the camera, for video alone', () => {
  assert.equal(allowsPermission('media', { requestingUrl: PAGE_URL, mediaTypes: ['video'] }), true)
})

test('no microphone, no other page and no unnamed media get it', () => {
  const refused = [
    { requestingUrl: PAGE_URL, mediaTypes: ['audio'] },
    { requestingUrl: PAGE_URL, mediaTypes: ['video', 'audio'] },
    { requestingUrl: PAGE_URL, mediaTypes: [] },
    { requestingUrl: PAGE_URL },
    { requestingUrl: 'https://example.com/', mediaTypes: ['video'] },
    { requestingUrl: 'mastermind://app/renderer/other.html', mediaTypes: ['video'] },
    { mediaTypes: ['video'] },
    undefined,
  ]
  for (const details of refused) assert.equal(allowsPermission('media', details), false, JSON.stringify(details))
})

test('every other permission is answered as before: granted', () => {
  for (const permission of ['clipboard-sanitized-write', 'notifications', 'fullscreen']) {
    assert.equal(allowsPermission(permission, { requestingUrl: PAGE_URL }), true, permission)
  }
})

test("the window's CPU is the sum of its processes over the computer's cores", () => {
  const metrics = [{ cpu: { percentCPUUsage: 30 } }, { cpu: { percentCPUUsage: 10 } }, { cpu: {} }, {}]
  assert.equal(cpuPercent(metrics, 4), 10)
  assert.equal(cpuPercent([], 8), 0)
  assert.equal(cpuPercent(metrics, 0), null)
  assert.equal(cpuPercent(undefined, 4), null)
})
