// The folder a session reports is whatever its mod sent the hub. Before the window reads it, runs git or opens a shell
// in it, it must be a folder on this machine: Windows would send the user's credentials to the server of a share.
'use strict'

const fs = require('node:fs')
const path = require('node:path')

/** A folder on this machine: on Windows a drive path, never a network share nor a path without its drive. */
function isLocalFolder(cwd, platform = process.platform) {
  if (typeof cwd !== 'string' || cwd.includes('\0')) return false
  return platform === 'win32' ? /^[A-Za-z]:[\\/]/.test(cwd) : path.isAbsolute(cwd)
}

/** A local folder that is there. The disk is asked only about a local path. */
function isLocalDirectory(folder, { platform = process.platform, statSync = fs.statSync } = {}) {
  if (!isLocalFolder(folder, platform)) return false
  try {
    return statSync(folder).isDirectory()
  } catch {
    return false
  }
}

module.exports = { isLocalFolder, isLocalDirectory }
