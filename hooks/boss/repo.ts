// What Warnings needs of a session's repository: its pull request's checks and
// how far its branch is behind the default branch. Read-only: gh asks GitHub,
// git ls-remote asks the remote, and nothing is fetched or changed.

/** The open pull request of the session's branch, and how its checks stand. */
export type Ci = { pr: number; failing: string[]; pending: number }

/** The session's branch and how many commits of the default branch it lacks; null when it lacks some, how many unknown. */
export type Branch = { name: string; base: string; behind: number | null }

/** An open pull request of the session's repository, as the window lists it. */
export type OpenPr = { number: number; title: string; url: string; isDraft: boolean }

export type Run = (argv: readonly string[]) => Promise<{ exitCode: number; stdout: string }>

const FAILED = new Set(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'ERROR'])
const WAITING = new Set(['PENDING', 'EXPECTED', 'QUEUED', 'IN_PROGRESS', 'WAITING', 'REQUESTED'])
const NAMES_KEPT = 10

/** Reads `gh pr view --json number,state,statusCheckRollup`: an open pull request's failing and pending checks. */
export function parseCi(stdout: string): Ci | undefined {
  let view: unknown
  try {
    view = JSON.parse(stdout)
  } catch {
    return undefined
  }
  if (!view || typeof view !== 'object') return undefined
  const { number, state, statusCheckRollup } = view as { number?: unknown; state?: unknown; statusCheckRollup?: unknown }
  if (!Number.isInteger(number) || state !== 'OPEN') return undefined
  const failing: string[] = []
  let pending = 0
  for (const check of Array.isArray(statusCheckRollup) ? statusCheckRollup : []) {
    if (!check || typeof check !== 'object') continue
    const { name, context, status, conclusion, state: checkState } = check as Record<string, unknown>
    const label = typeof name === 'string' && name ? name : typeof context === 'string' ? context : 'check'
    // A check run has a status and, once completed, a conclusion; a status context only a state.
    const outcome = typeof conclusion === 'string' && conclusion ? conclusion : typeof checkState === 'string' ? checkState : ''
    if (FAILED.has(outcome)) failing.push(label)
    else if ((typeof status === 'string' && status !== 'COMPLETED') || WAITING.has(outcome)) pending++
  }
  return { pr: number as number, failing: [...new Set(failing)].slice(0, NAMES_KEPT), pending }
}

/** Reads `git ls-remote --symref origin HEAD`: the default branch's name and commit. */
export function parseRemoteHead(stdout: string): { base: string; sha: string } | undefined {
  const base = /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(stdout)?.[1]
  const sha = /^([0-9a-f]{40,64})\tHEAD$/m.exec(stdout)?.[1]
  return base && sha ? { base, sha } : undefined
}

const ok = async (run: Run, argv: readonly string[]) => {
  const ran = await run(argv)
  return ran.exitCode === 0 ? ran.stdout.trim() : undefined
}

export async function readCi(run: Run): Promise<Ci | undefined> {
  const stdout = await ok(run, ['gh', 'pr', 'view', '--json', 'number,state,statusCheckRollup'])
  return stdout === undefined ? undefined : parseCi(stdout)
}

const PRS_KEPT = 10

/** Reads `gh pr list --json number,title,url,isDraft`: the open pull requests with a web address; undefined when it is no list. */
export function parsePrs(stdout: string): OpenPr[] | undefined {
  let list: unknown
  try {
    list = JSON.parse(stdout)
  } catch {
    return undefined
  }
  if (!Array.isArray(list)) return undefined
  const prs: OpenPr[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const { number, title, url, isDraft } = item as Record<string, unknown>
    if (!Number.isInteger(number) || typeof url !== 'string' || !/^https:\/\/\S+$/.test(url)) continue
    prs.push({ number: number as number, title: typeof title === 'string' ? title.slice(0, 200) : '', url: url.slice(0, 500), isDraft: isDraft === true })
  }
  return prs.slice(0, PRS_KEPT)
}

export async function readPrs(run: Run): Promise<OpenPr[] | undefined> {
  const stdout = await ok(run, ['gh', 'pr', 'list', '--state', 'open', '--json', 'number,title,url,isDraft', '--limit', String(PRS_KEPT)])
  return stdout === undefined ? undefined : parsePrs(stdout)
}

export async function readBranch(run: Run): Promise<Branch | undefined> {
  const name = await ok(run, ['git', 'rev-parse', '--abbrev-ref', 'HEAD'])
  if (!name) return undefined
  const remote = await ok(run, ['git', 'ls-remote', '--symref', 'origin', 'HEAD'])
  const head = remote === undefined ? undefined : parseRemoteHead(remote)
  if (!head) return undefined
  // A commit this clone has never fetched is one the branch lacks: behind, by how much unknown.
  const count = await ok(run, ['git', 'rev-list', '--count', `HEAD..${head.sha}`])
  const behind = count !== undefined && /^\d+$/.test(count) ? Number(count) : null
  return { name: name === 'HEAD' ? 'detached' : name, base: head.base, behind }
}
