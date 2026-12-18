import { expect } from 'claude-code/testing'
import { test } from './test-kit'

import { SPOKEN_MAX, speakPrompt, spokenOf, spokenSummary } from './speak'

// What the window reads aloud of an answer: a short summary asked of Haiku after a turn.

test('the summary is the reply on one line, without quotes', () => {
  expect(spokenOf('  Arreglé el login.\nLas pruebas pasan.  ')).toBe('Arreglé el login. Las pruebas pasan.')
  expect(spokenOf('«Listo, el PR está abierto.»')).toBe('Listo, el PR está abierto.')
})

test('NONE, an empty reply or one too long to read is no summary', () => {
  for (const text of ['NONE', 'none.', '', '  \n ', '""', 'x'.repeat(SPOKEN_MAX + 1)]) expect(spokenOf(text)).toBe(undefined)
  expect(spokenOf('x'.repeat(SPOKEN_MAX))).toBe('x'.repeat(SPOKEN_MAX))
})

test('Haiku reads the start and the end of a long answer', () => {
  const prompt = speakPrompt(`INICIO${'a'.repeat(9000)}FIN`)
  expect(prompt.startsWith('The assistant answered:\nINICIO')).toBe(true)
  expect(prompt.endsWith('FIN')).toBe(true)
  expect(prompt.length < 6200).toBe(true)
  expect(speakPrompt(' corto ')).toBe('The assistant answered:\ncorto')
})

test('the summary comes from one Haiku call; a failed one, or no answer, gives none', async () => {
  const asked: Record<string, unknown>[] = []
  let reply: unknown = { isAnswered: true, text: 'Arreglé el login.', usage: { input_tokens: 1, output_tokens: 1 }, model: 'haiku' }
  const complete = async (request: unknown) => {
    asked.push(request as Record<string, unknown>)
    return reply as never
  }
  expect(await spokenSummary(complete, '## Hecho\n\nCambié `hooks/login.ts`.')).toBe('Arreglé el login.')
  expect(asked.length).toBe(1)
  expect(asked[0]?.model).toBe('haiku')
  expect(asked[0]?.thinking).toBe(false)
  expect(String(asked[0]?.prompt)).toContain('hooks/login.ts')
  expect(String(asked[0]?.system)).toContain('aloud')

  reply = { isAnswered: false, reason: 'api-error', status: 500, error: 'x' }
  expect(await spokenSummary(complete, 'a')).toBe(undefined)
  expect(await spokenSummary(complete, '   ')).toBe(undefined)
  expect(asked.length).toBe(2)
})
