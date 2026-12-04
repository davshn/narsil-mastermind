import type { EngineInterface } from 'claude-code'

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

// One request to the hub with the token. Never rejects: a hub that is down or
// slow answers { ok: false, status: 0 }.
export async function hubFetch(
  $: EngineInterface,
  path: string,
  init: { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; timeoutMs?: number } = {},
): Promise<HubReply> {
  try {
    const headers: Record<string, string> = { 'x-mastermind-token': await hubToken($) }
    if (init.body !== undefined) headers['content-type'] = 'application/json'
    const reply = await $.http.fetch(`${HUB}${path}`, {
      method: init.method ?? 'GET',
      headers,
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      timeoutMs: init.timeoutMs ?? 5000,
    })
    return { ok: reply.ok, status: reply.status, text: reply.text }
  } catch {
    return { ok: false, status: 0, text: '' }
  }
}

export async function isHubUp($: EngineInterface): Promise<boolean> {
  try {
    const { ok, text } = await $.http.fetch(`${HUB}/health`, { timeoutMs: 2000 })
    return ok && text.includes('narsil-mastermind-hub')
  } catch {
    return false
  }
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
