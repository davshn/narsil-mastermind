// The files the window attaches to a message (app/attachments.cjs) are copies in one folder, and the message
// names them by path. Claude may Read a file there without asking: one directly in the folder, whose name is
// only letters, digits, dots, dashes and underscores, as the window writes them. Anything else is asked as usual.

// The window's own names: no separators, no leading dot, no stream after a colon.
const NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/
const DRIVE_PATH = /^[A-Za-z]:\\/
// Windows opens these as devices in any folder: a Read of one could hang.
const DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i

const plain = (path: string) => path.replace(/\//g, '\\').replace(/\\+$/, '')

/** The attachments folder: under the hub's state folder when one is set, else under LOCALAPPDATA. */
export function attachmentsDir(env: { stateDir?: string; localAppData?: string }): string | undefined {
  const state = env.stateDir ? plain(env.stateDir) : env.localAppData ? `${plain(env.localAppData)}\\narsil-mastermind` : undefined
  return state && DRIVE_PATH.test(state) ? `${state}\\attachments` : undefined
}

/** Whether a path names a file the window attached: directly in the folder, by a name it writes. */
export function isAttachment(filePath: unknown, dir: string): boolean {
  if (typeof filePath !== 'string') return false
  const path = plain(filePath)
  const folder = `${plain(dir)}\\`
  if (!DRIVE_PATH.test(path) || path.length <= folder.length) return false
  if (path.slice(0, folder.length).toLowerCase() !== folder.toLowerCase()) return false
  const name = path.slice(folder.length)
  return NAME.test(name) && !DEVICE.test(name)
}
