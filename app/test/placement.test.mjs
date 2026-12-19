import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import placement from '../placement.cjs'

const { parseCenter, displayFor, placeWindow, findClaudeCenter, bringClaudeForward, pressEnterInClaude, readScreen, saveScreen, savedDisplay } = placement

// Two screens side by side, the right one at 150 %: physical pixels are 1.5 DIPs there.
const LEFT = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }
const RIGHT = { id: 2, workArea: { x: 1920, y: 0, width: 2560, height: 1400 } }
const screen = {
  cursor: { x: 100, y: 100 },
  getCursorScreenPoint() {
    return this.cursor
  },
  screenToDipPoint: point => (point.x >= 1920 ? { x: 1920 + (point.x - 1920) / 1.5, y: point.y / 1.5 } : point),
  getDisplayNearestPoint: point => (point.x >= 1920 ? RIGHT : LEFT),
  getAllDisplays: () => [LEFT, RIGHT],
}

test("the locator's answer is the centre of Claude's window, or nothing", () => {
  assert.deepEqual(parseCenter('7200,1388\r\n'), { x: 7200, y: 1388 })
  assert.deepEqual(parseCenter('-500,300'), { x: -500, y: 300 })
  assert.equal(parseCenter(''), undefined)
  assert.equal(parseCenter('Claude'), undefined)
  // A minimized window sits at -32000.
  assert.equal(parseCenter('-32000,-32000'), undefined)
})

test("the window goes to the screen Claude is on, else the one under the mouse", () => {
  assert.equal(displayFor(screen, { x: 4000, y: 700 }), RIGHT)
  assert.equal(displayFor(screen, { x: 800, y: 500 }), LEFT)
  screen.cursor = { x: 2500, y: 300 }
  assert.equal(displayFor(screen, undefined), RIGHT)
  screen.cursor = { x: 100, y: 100 }
  assert.equal(displayFor(screen, undefined), LEFT)
})

function fakeWindow() {
  const calls = []
  return {
    calls,
    setBounds: bounds => calls.push(['setBounds', bounds]),
    maximize: () => calls.push(['maximize']),
    show: () => calls.push(['show']),
  }
}

test('the window opens maximized on that screen, and only then shows', async () => {
  const window = fakeWindow()
  await placeWindow(window, { screen, findCenter: async () => ({ x: 4000, y: 700 }) })
  assert.deepEqual(window.calls, [['setBounds', RIGHT.workArea], ['maximize'], ['show']])
})

test('a locator that fails or is slow leaves the window on the screen under the mouse', async () => {
  const failed = fakeWindow()
  await placeWindow(failed, { screen, findCenter: async () => { throw new Error('no powershell') } })
  assert.deepEqual(failed.calls, [['setBounds', LEFT.workArea], ['maximize'], ['show']])

  const slow = fakeWindow()
  await placeWindow(slow, { screen, findCenter: () => new Promise(() => {}), waitMs: 20 })
  assert.deepEqual(slow.calls, [['setBounds', LEFT.workArea], ['maximize'], ['show']])
})

test('the locator runs claude-screen.ps1 hidden and reads its answer', async () => {
  const runs = []
  const execFile = (file, args, options, done) => {
    runs.push({ file, args, options })
    done(null, '640,360\r\n', '')
  }
  assert.deepEqual(await findClaudeCenter({ execFile }), { x: 640, y: 360 })
  assert.equal(runs[0].file, 'powershell.exe')
  assert.ok(runs[0].args.at(-1).endsWith('claude-screen.ps1'))
  assert.equal(runs[0].options.windowsHide, true)
  const broken = (file, args, options, done) => done(new Error('exit 1'), '', '')
  assert.equal(await findClaudeCenter({ execFile: broken }), undefined)
})

test('bringing Claude forward runs its script hidden, and says whether it ran', async () => {
  const runs = []
  const execFile = ok => (file, args, options, done) => {
    runs.push({ file, script: args.at(-1), hidden: options.windowsHide })
    done(ok ? null : new Error('no Claude'))
  }
  assert.equal(await bringClaudeForward({ execFile: execFile(true) }), true)
  assert.equal(await bringClaudeForward({ execFile: execFile(false) }), false)
  assert.equal(runs[0].file, 'powershell.exe')
  assert.match(runs[0].script, /claude-front.ps1$/)
  assert.equal(runs[0].hidden, true)
})

test("pressing Enter in Claude runs its script hidden: sent, not in front (nothing pressed), or failed", async () => {
  const runs = []
  const execFile = code => (file, args, options, done) => {
    runs.push({ file, script: args.at(-1), hidden: options.windowsHide })
    done(code === 0 ? null : Object.assign(new Error('exit'), { code }))
  }
  assert.equal(await pressEnterInClaude({ execFile: execFile(0) }), 'sent')
  assert.equal(await pressEnterInClaude({ execFile: execFile(2) }), 'not-front')
  assert.equal(await pressEnterInClaude({ execFile: execFile(1) }), false)
  assert.equal(runs[0].file, 'powershell.exe')
  assert.match(runs[0].script, /claude-send.ps1$/)
  assert.equal(runs[0].hidden, true)
})

test("the send script presses Enter only after it has seen Claude's own main window in front", () => {
  const script = readFileSync(new URL('../claude-send.ps1', import.meta.url), 'utf8')
  assert.match(script, /^[\x09\x0a\x0d\x20-\x7e]*$/, 'the script is ASCII')

  const lines = script.split(/\r?\n/)
  const press = lines.findIndex(line => line.includes('SendKeys'))
  assert.notEqual(press, -1)
  assert.equal(lines.filter(line => line.includes('SendKeys')).length, 1)

  const before = lines.slice(0, press).filter(line => /\bexit 2\b/.test(line) && !line.trimStart().startsWith('#'))
  const guards = [/\$ownerName -ne 'claude'/, /\$front -ne \$window/, /\$owner -ne \$claude\.Id/, /MainWindowTitle -notlike 'Claude\*'/]
  for (const guard of guards) assert.equal(before.some(line => guard.test(line)), true, String(guard))
  assert.equal(lines.slice(press).some(line => /\bexit 2\b/.test(line)), false)
})

test('the screen kept is found among those connected by its id, else by its work area; one gone is none', () => {
  assert.equal(savedDisplay([LEFT, RIGHT], { id: 2, workArea: RIGHT.workArea }), RIGHT)
  assert.equal(savedDisplay([LEFT, { ...RIGHT, id: 9 }], { id: 2, workArea: RIGHT.workArea }).id, 9)
  assert.equal(savedDisplay([LEFT], { id: 2, workArea: RIGHT.workArea }), undefined)
  assert.equal(savedDisplay([LEFT, RIGHT], undefined), undefined)
})

test('the window opens on the screen it was last on while it is connected, without asking where Claude is', async () => {
  let asked = 0
  const window = fakeWindow()
  await placeWindow(window, { screen, saved: { id: 2, workArea: RIGHT.workArea }, findCenter: async () => (asked++, { x: 100, y: 100 }) })
  assert.deepEqual(window.calls, [['setBounds', RIGHT.workArea], ['maximize'], ['show']])
  assert.equal(asked, 0)
  const gone = fakeWindow()
  await placeWindow(gone, { screen, saved: { id: 7, workArea: { x: 9000, y: 0, width: 100, height: 100 } }, findCenter: async () => ({ x: 4000, y: 700 }) })
  assert.deepEqual(gone.calls, [['setBounds', RIGHT.workArea], ['maximize'], ['show']])
})

test('the screen is kept in the app folder across restarts; a missing or broken file is none', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mastermind-screen-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  assert.equal(readScreen(dir), undefined)
  assert.equal(saveScreen(dir, RIGHT), true)
  assert.deepEqual(readScreen(dir), { id: 2, workArea: RIGHT.workArea })
  writeFileSync(path.join(dir, 'window-screen.json'), '{"id":')
  assert.equal(readScreen(dir), undefined)
  writeFileSync(path.join(dir, 'window-screen.json'), JSON.stringify({ id: 'x', workArea: {} }))
  assert.equal(readScreen(dir), undefined)
})
