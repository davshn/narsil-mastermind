import { expect } from 'claude-code/testing'
import { test } from './test-kit'

import { attachmentsDir, isAttachment } from './attachments'

const DIR = 'C:\\Users\\me\\AppData\\Local\\narsil-mastermind\\attachments'

test("the attachments folder is the window's: the state folder set, else the one under LOCALAPPDATA", () => {
  expect(attachmentsDir({ localAppData: 'C:\\Users\\me\\AppData\\Local' })).toBe(DIR)
  expect(attachmentsDir({ localAppData: 'C:\\Users\\me\\AppData\\Local\\' })).toBe(DIR)
  expect(attachmentsDir({ stateDir: 'D:\\state', localAppData: 'C:\\Users\\me\\AppData\\Local' })).toBe('D:\\state\\attachments')
  expect(attachmentsDir({})).toBe(undefined)
  expect(attachmentsDir({ localAppData: 'relative\\folder' })).toBe(undefined)
})

test('a file the window attached is one directly in that folder, however the path is spelled', () => {
  expect(isAttachment(`${DIR}\\20261207-163305-a1b2c3-shot.png`, DIR)).toBe(true)
  expect(isAttachment('c:/users/ME/appdata/local/narsil-mastermind/attachments/20261207-163305-a1b2c3-informe.pdf', DIR)).toBe(true)
})

test('nothing outside the folder, below it, or reached by a trick counts as attached', () => {
  for (const path of [
    `${DIR}`,
    `${DIR}\\`,
    `${DIR}\\..\\hub.json`,
    `${DIR}\\sub\\file.png`,
    `${DIR}\\.hidden`,
    `${DIR}\\shot.png:secret`,
    `${DIR}-evil\\shot.png`,
    `\\\\?\\${DIR}\\shot.png`,
    '\\\\server\\share\\shot.png',
    'C:\\Users\\me\\AppData\\Local\\narsil-mastermind\\hub.json',
    'attachments\\shot.png',
    `${DIR}\\shot .png`,
    `${DIR}\\CON`,
    `${DIR}\\nul.txt`,
    `${DIR}\\COM1`,
    `${DIR}\\lpt9.log`,
    `${DIR}\\aux`,
    42,
    undefined,
  ]) {
    expect(isAttachment(path, DIR)).toBe(false)
  }
})
