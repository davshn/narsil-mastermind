import { expect } from 'claude-code/testing'
import { test } from './test-kit'

import { SUGGEST_MAX, guessNext, suggestPrompt, suggestionOf } from './suggest'

// The window's own guess at your next message, asked of Haiku after a turn.

test('the guess is its first line, without quotes', () => {
  expect(suggestionOf('  Sí, push y PR  ')).toBe('Sí, push y PR')
  expect(suggestionOf('"corre las pruebas"\nporque faltan')).toBe('corre las pruebas')
  expect(suggestionOf('«abre el PR»')).toBe('abre el PR')
})

test('NONE, an empty reply or one too long for the box is no guess', () => {
  for (const text of ['NONE', 'none.', '', '  \n ', '""', 'x'.repeat(SUGGEST_MAX + 1)]) expect(suggestionOf(text)).toBe(undefined)
  expect(suggestionOf('x'.repeat(SUGGEST_MAX))).toBe('x'.repeat(SUGGEST_MAX))
})

test('Haiku reads your message and the end of a long answer', () => {
  const prompt = suggestPrompt(' hazlo ', `${'a'.repeat(5000)}FIN`)
  expect(prompt.startsWith('The user said:\nhazlo\n\nThe assistant answered:\n')).toBe(true)
  expect(prompt.endsWith('FIN')).toBe(true)
  expect(prompt.length < 4200).toBe(true)
})

test('the guess comes from one Haiku call; a failed one, or nothing to go on, guesses nothing', async () => {
  const asked: Record<string, unknown>[] = []
  let reply: unknown = { isAnswered: true, text: 'Sí, hazlo', usage: { input_tokens: 1, output_tokens: 1 }, model: 'haiku' }
  const complete = async (request: unknown) => {
    asked.push(request as Record<string, unknown>)
    return reply as never
  }
  expect(await guessNext(complete, '¿lo arreglas?', '¿Apruebas el plan?')).toBe('Sí, hazlo')
  expect(asked.length).toBe(1)
  expect(asked[0]?.model).toBe('haiku')
  expect(String(asked[0]?.prompt)).toContain('¿Apruebas el plan?')

  reply = { isAnswered: false, reason: 'api-error', status: 500, error: 'x' }
  expect(await guessNext(complete, 'a', 'b')).toBe(undefined)
  expect(await guessNext(complete, '  ', 'b')).toBe(undefined)
  expect(await guessNext(complete, 'a', '')).toBe(undefined)
  expect(asked.length).toBe(2)
})
