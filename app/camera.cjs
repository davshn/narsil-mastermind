// The camera of the window's gesture test mode, as the main process sees it: who may open it, and how much CPU the
// window spends meanwhile.
'use strict'

const { PAGE_URL } = require('./page-protocol.cjs')

/**
 * The answer to a permission the window's session is asked for. The camera goes to the window's own page alone,
 * for video only: no microphone, no other page. Every other permission keeps Electron's answer: granted.
 */
function allowsPermission(permission, details) {
  if (permission !== 'media') return true
  const types = details?.mediaTypes
  return details?.requestingUrl === PAGE_URL && Array.isArray(types) && types.length > 0 && types.every(type => type === 'video')
}

/**
 * The window's CPU as a share of the whole computer: Electron gives each process's use of one core, so their sum is
 * spread over `cores`. Null when it cannot be told.
 */
function cpuPercent(metrics, cores) {
  if (!Array.isArray(metrics) || !(cores > 0)) return null
  const used = metrics.reduce((sum, process) => sum + (Number.isFinite(process?.cpu?.percentCPUUsage) ? process.cpu.percentCPUUsage : 0), 0)
  return used / cores
}

module.exports = { allowsPermission, cpuPercent }
