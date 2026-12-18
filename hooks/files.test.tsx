import { expect } from 'claude-code/testing'
import { test } from './test-kit'
import { mock } from 'claude-code/testing'
import { asHub } from './hub-fake'
import type { TestBody } from 'claude-code/testing'

// The files a session wrote or sent you, which the window's Archivos lists: each Write, Edit, MultiEdit and
// NotebookEdit that succeeds, and each file SendUserFile sends. They go to the hub with the session's report.

type On = Parameters<TestBody>[1]
type $ = Parameters<TestBody>[0]

function engine(on: On, failing = new Set<string>(), stored?: unknown) {
  const reports: Array<Record<string, unknown>> = []
  // The list a session kept before a reload, as the engine hands it back.
  if (stored) on('state.get', (_, e) => (e.key === 'files' ? { value: { value: { shape: 'files-1', value: stored }, version: 1 } } : { value: undefined }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: 'E:\\Proyectos\\landing' }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('env.get', (_, e) => ({ value: e.name === 'CLAUDE_CODE_HOST_SESSION_ID' ? 'local_abc-123' : undefined }))
  on('store.get', () => ({ value: 'stored-token' }))
  on('store.set', () => ({ value: undefined }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__narsil-mastermind__${e.name}` } }))
  on('tool.call', (_, e) =>
    (String(e.tool).startsWith('mcp__narsil-mastermind__') ? undefined : failing.has(String(e.tool)) ? { result: 'failed', isError: true } : { result: {} }) as never,
  )
  asHub(on, () => 'stored-token')('http.fetch', (_, e) => {
    const path = e.url.replace('http://127.0.0.1:47290', '')
    if (path === '/health') return { value: { status: 200, ok: true, headers: {}, text: '{"name":"narsil-mastermind-hub","ok":true}' } }
    if (e.init?.method === 'POST' && path === '/sessions' && typeof e.init.body === 'string') reports.push(JSON.parse(e.init.body))
    if (path.endsWith('/choice')) return { value: { status: 200, ok: true, headers: {}, text: '{}' } }
    if (path.endsWith('/prompts')) return { value: { status: 200, ok: true, headers: {}, text: '[]' } }
    return { value: { status: 204, ok: true, headers: {}, text: '' } }
  })
  on('prompt.compose', () => ({ sections: [{ id: 'engine:base', text: 'You are Claude Code.', scope: 'shared' as const }] }))
  return { reports, last: () => reports[reports.length - 1] ?? {} }
}

async function started($: $, on: On, failing?: Set<string>, stored?: unknown) {
  const mod = engine(on, failing, stored)
  const clock = mock.clock(on, { now: 1_000_000 })
  await $.session.start({ cwd: 'E:\\Proyectos\\landing', surface: 'desktop', isInteractive: true })
  await clock.settle()
  return { mod, clock }
}

const call = ($: $, tool: string, input: Record<string, unknown>) => $.tool.call({ tool, ...input } as never)
const paths = (report: Record<string, unknown>) => ((report.files as Array<{ path: string }> | undefined) ?? []).map(f => f.path)

test('a file written or edited goes with the report, the newest first, with when and how', async ($, on) => {
  const { mod, clock } = await started($, on)

  await call($, 'Write', { file_path: 'E:\\Proyectos\\landing\\docs\\plan.md', content: '# Plan' })
  await clock.settle()
  await call($, 'Edit', { file_path: 'E:\\Proyectos\\landing\\src\\app.ts', old_string: 'a', new_string: 'b' })
  await clock.settle()

  const files = mod.last().files as Array<Record<string, unknown>>
  expect(files.map(f => f.path)).toEqual(['E:\\Proyectos\\landing\\src\\app.ts', 'E:\\Proyectos\\landing\\docs\\plan.md'])
  expect(files.every(f => f.via === 'written' && typeof f.at === 'number')).toBe(true)
})

test('MultiEdit and NotebookEdit count as written too', async ($, on) => {
  const { mod, clock } = await started($, on)

  await call($, 'MultiEdit', { file_path: 'E:\\Proyectos\\landing\\a.ts', edits: [] })
  await call($, 'NotebookEdit', { notebook_path: 'E:\\Proyectos\\landing\\b.ipynb', new_source: 'x' })
  await clock.settle()

  expect(paths(mod.last())).toEqual(['E:\\Proyectos\\landing\\b.ipynb', 'E:\\Proyectos\\landing\\a.ts'])
})

test('each file SendUserFile sends goes as sent, a relative one under the session folder', async ($, on) => {
  const { mod, clock } = await started($, on)

  await call($, 'SendUserFile', { files: ['report.html', 'C:\\Users\\me\\out\\chart.png'], status: 'normal' })
  await clock.settle()

  const files = mod.last().files as Array<Record<string, unknown>>
  expect(files.map(f => [f.path, f.via])).toEqual([
    ['E:\\Proyectos\\landing\\report.html', 'sent'],
    ['C:\\Users\\me\\out\\chart.png', 'sent'],
  ])
})

test('the same file again moves to the top once, whatever its letter case or slashes', async ($, on) => {
  const { mod, clock } = await started($, on)

  await call($, 'Write', { file_path: 'E:\\Proyectos\\landing\\a.md', content: '' })
  await call($, 'Write', { file_path: 'E:\\Proyectos\\landing\\b.md', content: '' })
  await call($, 'Edit', { file_path: 'e:/proyectos/landing/A.md', old_string: '', new_string: 'x' })
  await clock.settle()

  expect(paths(mod.last())).toEqual(['e:/proyectos/landing/A.md', 'E:\\Proyectos\\landing\\b.md'])
})

test('a call that fails, another tool, or a path that is no text leaves the list as it was', async ($, on) => {
  const { mod, clock } = await started($, on, new Set(['Write']))

  await call($, 'Write', { file_path: 'E:\\Proyectos\\landing\\a.md', content: '' })
  await call($, 'Read', { file_path: 'E:\\Proyectos\\landing\\b.md' })
  await call($, 'Edit', { file_path: 42, old_string: '', new_string: '' })
  await clock.settle()

  expect(mod.last().files).toBeUndefined()
})

test('the list keeps the newest 100', async ($, on) => {
  const { mod, clock } = await started($, on)

  for (let i = 0; i < 105; i++) await call($, 'Write', { file_path: `E:\\Proyectos\\landing\\f${i}.md`, content: '' })
  await clock.settle()

  const listed = paths(mod.last())
  expect(listed.length).toBe(100)
  expect(listed[0]).toBe('E:\\Proyectos\\landing\\f104.md')
  expect(listed[99]).toBe('E:\\Proyectos\\landing\\f5.md')
})

test('two files written at once both go with the report', async ($, on) => {
  const { mod, clock } = await started($, on)

  await Promise.all([
    call($, 'Write', { file_path: 'E:\\Proyectos\\landing\\a.md', content: '' }),
    call($, 'Write', { file_path: 'E:\\Proyectos\\landing\\b.md', content: '' }),
  ])
  await clock.settle()

  expect(paths(mod.last()).sort()).toEqual(['E:\\Proyectos\\landing\\a.md', 'E:\\Proyectos\\landing\\b.md'])
})

test("a subagent's file counts as the conversation's own", async ($, on) => {
  const { mod, clock } = await started($, on)

  await call($, 'Write', { file_path: 'E:\\Proyectos\\landing\\from-agent.md', content: '', agentId: 'agent-7' })
  await clock.settle()

  expect(paths(mod.last())).toEqual(['E:\\Proyectos\\landing\\from-agent.md'])
})

test('the list kept before a reload goes with the first report', async ($, on) => {
  const kept = { files: [{ path: 'E:\\Proyectos\\landing\\old.md', at: 5, via: 'sent' }] }
  const { mod } = await started($, on, undefined, kept)

  expect(mod.last().files).toEqual(kept.files)
})
