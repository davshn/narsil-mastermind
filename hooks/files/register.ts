// The files the session wrote or sent you, for the window's Archivos: each Write, Edit, MultiEdit and NotebookEdit
// that succeeds, and each file SendUserFile sends. Only paths and times leave the session, never a file's contents.
// They live in $.state, so they outlive a reload, and go to the hub with the session's report.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { FilesSession, SessionFile } from '../../types'

export const FILES_MAX = 100
export const PATH_MAX = 1000

// The tools that write a file, and the field of their input that names it.
const WRITERS: Record<string, string> = { Write: 'file_path', Edit: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' }
const SEND_TOOL = 'SendUserFile'

// Change the tag when FilesSession's fields change: it declines what an earlier version stored.
const files = atom({ plugin: 'narsil-mastermind', key: 'files' } as const, { files: [] } as FilesSession, { shape: 'files-1' })

// The list as last stored, so a report reads it without waiting on the state.
let shown: FilesSession = { files: [] }

const isAbsolute = (path: string) => /^[A-Za-z]:[\\/]/.test(path) || /^[\\/]/.test(path)
const sameFile = (path: string) => path.replace(/\//g, '\\').toLowerCase()

function absolute(path: unknown, cwd: string): string | undefined {
  if (typeof path !== 'string') return undefined
  const trimmed = path.trim()
  if (!trimmed || trimmed.length > PATH_MAX || trimmed.includes('\0')) return undefined
  if (isAbsolute(trimmed)) return trimmed
  return cwd ? `${cwd.replace(/[\\/]+$/, '')}\\${trimmed.replace(/^\.[\\/]/, '')}` : undefined
}

/** The paths one finished call wrote or sent, and how. */
function filesOf(e: Record<string, unknown>, cwd: string): { paths: string[]; via: SessionFile['via'] } | undefined {
  const field = WRITERS[String(e.tool)]
  if (field) {
    const path = absolute(e[field], cwd)
    return path ? { paths: [path], via: 'written' } : undefined
  }
  if (e.tool === SEND_TOOL && Array.isArray(e.files)) {
    const paths = e.files.map(file => absolute(file, cwd)).filter((path): path is string => path !== undefined)
    return paths.length > 0 ? { paths, via: 'sent' } : undefined
  }
  return undefined
}

/** The newest first, each file once, the newest FILES_MAX kept. */
export function added(list: SessionFile[], paths: string[], via: SessionFile['via'], at: number): SessionFile[] {
  const keys = new Set<string>()
  const fresh: SessionFile[] = []
  for (const path of paths) {
    if (keys.has(sameFile(path))) continue
    keys.add(sameFile(path))
    fresh.push({ path, at, via })
  }
  return [...fresh, ...list.filter(file => !keys.has(sameFile(file.path)))].slice(0, FILES_MAX)
}

/** The field the session's report carries for Archivos, left out when empty. */
export function fileFields(): Record<string, unknown> {
  return shown.files.length > 0 ? { files: shown.files } : {}
}

/** Reads the list stored before a reload. */
export async function startFiles($: EngineInterface): Promise<void> {
  shown = await read($, files)
}

/** Follows a call that succeeded; says whether the list changed, for the caller to report it. */
export async function followFile($: EngineInterface, e: Record<string, unknown>, cwd: string): Promise<boolean> {
  const found = filesOf(e, cwd)
  if (!found) return false
  // The time first: the list is read and replaced with no wait between, so two calls at once each keep the other's file.
  const at = await $.clock.now()
  shown = { files: added(shown.files, found.paths, found.via, at) }
  await update($, files, () => shown)
  return true
}
