import type { EngineInterface } from 'claude-code'
import { hmacSha256, sha256Hex } from './hmac'

// The hub (hub/server.mjs) is one process per computer, shared by every
// session: its port is fixed and its token lives in the store.
export const HUB_PORT = 47290
export const HUB = `http://127.0.0.1:${HUB_PORT}`
const TOKEN_KEY = 'hubToken'
// How long a start may take before the session gives up until its next beat.
const START_WAIT_MS = 5000

export type HubReply = { ok: boolean; status: number; text: string }

// The token every session sends. The first session claims it with ifVersion 0,
// so two starting at once end with the same one, not one each.
export async function hubToken($: EngineInterface): Promise<string> {
  const saved = await $.store.get(TOKEN_KEY)
  if (typeof saved === 'string' && saved) return saved
  const claim = await $.store.set(TOKEN_KEY, crypto.randomUUID(), { ifVersion: 0 })
  const token = await $.store.get(TOKEN_KEY)
  if (!claim.isSet && (typeof token !== 'string' || !token)) throw new Error('no hub token')
  return String(token)
}

const hex = (bytes: Uint8Array) => [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')

// One request to the hub. Never rejects: a hub that is down or slow answers { ok: false, status: 0 }.
// The token never goes to the port, which any local program may have taken: the request is signed with it, and
// only an answer that carries the proof made with it counts. Anything else answers as a hub that is down.
export async function hubFetch(
  $: EngineInterface,
  path: string,
  init: { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; timeoutMs?: number } = {},
): Promise<HubReply> {
  try {
    const token = await hubToken($)
    const method = init.method ?? 'GET'
    const body = init.body === undefined ? '' : JSON.stringify(init.body)
    const nonce = hex(crypto.getRandomValues(new Uint8Array(16)))
    const headers: Record<string, string> = { 'x-mastermind-nonce': nonce, 'x-mastermind-sign': hmacSha256(token, `request\n${nonce}\n${method}\n${path}\n${body}`) }
    if (init.body !== undefined) headers['content-type'] = 'application/json'
    const reply = await $.http.fetch(`${HUB}${path}`, {
      method,
      headers,
      ...(init.body === undefined ? {} : { body }),
      timeoutMs: init.timeoutMs ?? 5000,
    })
    const proof = Object.entries(reply.headers ?? {}).find(([name]) => name.toLowerCase() === 'x-mastermind-proof')?.[1]
    if (proof !== hmacSha256(token, `response\n${nonce}\n${reply.status}\n${reply.text}`)) return { ok: false, status: 0, text: '' }
    return { ok: reply.ok, status: reply.status, text: reply.text }
  } catch {
    return { ok: false, status: 0, text: '' }
  }
}

export async function isHubUp($: EngineInterface): Promise<boolean> {
  const { ok, text } = await hubFetch($, '/health', { timeoutMs: 2000 })
  return ok && text.includes('narsil-mastermind-hub')
}

// How often a session compares the hub's code with the hub files of its own plugin folder.
export const CODE_CHECK_MS = 60_000
// The code version this session last told a hub to quit for.
let quitFor: string | undefined
const folderKey = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
/** How a hub names the folder it runs from on /health, without giving its path (hub/registry.mjs makes it the same way). */
export const folderHash = (path: string) => sha256Hex(folderKey(path)).slice(0, 16)

// The hash a hub running this plugin folder's files gives on /health (hub/server.mjs makes it the same way).
async function hubCodeVersion($: EngineInterface): Promise<string | undefined> {
  try {
    const read = async (name: string) => String(await $.fs.read(`${$.plugin.root}/hub/${name}`)).replace(/\r\n/g, '\n')
    const text = `${await read('server.mjs')}\n\0\n${await read('registry.mjs')}`
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 16)
  } catch {
    return undefined
  }
}

// Tells a hub running older code from this plugin folder to quit, so the next report starts the new code; a hub
// from before /health said its code counts as older. A hub of another folder (a worktree tried with --plugin-dir),
// which it names by hash, or by path when it is from before the hash, is left alone, so two folders never take turns. True when it was told to quit.
export async function restartStaleHub($: EngineInterface): Promise<boolean> {
  const version = await hubCodeVersion($)
  // Once per version: a hub that still differs after its restart is not restarted again by this session.
  if (version === undefined || version === quitFor) return false
  let health: { name?: unknown; version?: unknown; folder?: unknown; root?: unknown }
  try {
    const reply = await hubFetch($, '/health', { timeoutMs: 2000 })
    if (!reply.ok) return false
    health = JSON.parse(reply.text)
  } catch {
    return false
  }
  if (health?.name !== 'narsil-mastermind-hub') return false
  if (typeof health.folder === 'string') {
    if (health.folder !== folderHash($.plugin.root)) return false
  } else if (typeof health.root === 'string' && folderKey(health.root) !== folderKey($.plugin.root)) return false
  if (version === health.version) return false
  // Not while a permission or a question waits on you: the hub keeps them, and they would go to the usual prompt.
  const asks = await hubFetch($, '/asks', { timeoutMs: 2000 })
  let pending: unknown
  try {
    pending = JSON.parse(asks.text)
  } catch {
    return false
  }
  if (!asks.ok || !Array.isArray(pending) || pending.length > 0) return false
  const isTold = (await hubFetch($, '/quit', { method: 'POST', timeoutMs: 2000 })).ok
  if (isTold) quitFor = version
  return isTold
}

// Starts the hub behind PowerShell's Start-Process, so it outlives this session
// (a child of $.process.spawn dies with the mod). Windows only.
async function startHub($: EngineInterface): Promise<void> {
  const root = $.plugin.root.replace(/\//g, '\\')
  const script = [
    '$node = (Get-Command node -ErrorAction SilentlyContinue).Source',
    'if (-not $node) { $node = "$env:ProgramFiles\\nodejs\\node.exe" }',
    'if (-not (Test-Path $node)) { exit 3 }',
    "Start-Process -WindowStyle Hidden -FilePath $node -ArgumentList ('\"' + $env:MASTERMIND_SERVER + '\"')",
  ].join('; ')
  await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
    env: { MASTERMIND_TOKEN: await hubToken($), MASTERMIND_PORT: String(HUB_PORT), MASTERMIND_SERVER: `${root}\\hub\\server.mjs` },
    timeoutMs: 15_000,
  })
}

// Up already, or started and up within START_WAIT_MS.
export async function ensureHub($: EngineInterface): Promise<boolean> {
  if (await isHubUp($)) return true
  if ((await $.env.get('OS')) !== 'Windows_NT') return false
  await startHub($).catch(() => undefined)
  for (let waited = 0; waited <= START_WAIT_MS; waited += 250) {
    if (await isHubUp($)) return true
    await $.clock.sleep(250).catch(() => undefined)
  }
  return false
}
