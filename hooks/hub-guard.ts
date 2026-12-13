// A permission the window or the voice may answer is one the hub carries. A call that names the hub's own files or
// its port could hand a session what it needs to answer its own permissions, so Claude asks that one itself.
import { HUB_PORT } from './hub'

const HUB_ADDRESS = new RegExp(`(?:127\\.0\\.0\\.1|localhost|\\[::1\\]):${HUB_PORT}(?!\\d)`)
// Where Claude Code keeps each mod's store, the hub's token among them, as plain files.
const MOD_STORE = '.claude\\plugins\\store'

// One spelling for every path in the text: backslashes, single, lower case. JSON doubles each backslash.
const plain = (text: string) => text.replace(/\//g, '\\').replace(/\\{2,}/g, '\\').toLowerCase()

/** The hub's state folder (hub/server.mjs): the one set, else the one under LOCALAPPDATA. */
function stateDir(env: { stateDir?: string; localAppData?: string }): string | undefined {
  const dir = env.stateDir ? plain(env.stateDir) : env.localAppData ? `${plain(env.localAppData)}\\narsil-mastermind` : undefined
  return dir?.replace(/\\+$/, '') || undefined
}

/** Whether a tool's input names hub.json, the mods' store, a file in the hub's state folder, or the hub's port on this computer. */
export function touchesHub(input: unknown, env: { stateDir?: string; localAppData?: string }): boolean {
  let text: string
  try {
    text = plain(JSON.stringify(input) ?? '')
  } catch {
    return true
  }
  if (text.includes('hub.json') || text.includes(MOD_STORE) || HUB_ADDRESS.test(text)) return true
  const dir = stateDir(env)
  if (dir === undefined) return false
  // The window's attachments are the one part of that folder a session is meant to reach.
  const shared = `${dir}\\attachments\\`
  for (let at = text.indexOf(dir); at !== -1; at = text.indexOf(dir, at + dir.length)) {
    const rest = text.slice(at)
    if (!rest.startsWith(shared) || /^[^"]*\\\.\./.test(rest)) return true
  }
  return false
}
