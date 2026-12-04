import { test } from 'node:test'
import assert from 'node:assert/strict'

import { ALLOW, ASK_WAIT_MS } from '../renderer/asks.js'
import { CONFIRM_GRACE_MS, SUMMARY_MAX, answerFrom, approvalNote, createApprover, permissionSpeech, questionSpeech } from '../renderer/approve.js'

const tick = () => new Promise(resolve => setImmediate(resolve))

const permission = (id = 'p1', more = {}) => ({ id, sessionId: 's1', kind: 'permission', tool: 'Bash', summary: 'npm test', openedAt: 0, ...more })
const QUESTION = { question: '¿Sigo con el paso 9?', header: 'Paso', multiSelect: false, options: [{ label: 'Sí, push y PR (Recomendado)' }, { label: 'Todavía no' }] }
const question = (id = 'q1', more = {}) => ({ id, sessionId: 's1', kind: 'question', questions: [QUESTION], openedAt: 0, ...more })

// The approver with a voice the test ends by hand, a hub that takes every reply unless told not to, and a clock.
function setup({ isTaken = true } = {}) {
  let clock = 0
  const spoken = []
  const replies = []
  const steps = []
  const approver = createApprover({
    speak: text => {
      const reading = { text }
      reading.result = new Promise(resolve => (reading.end = resolve))
      spoken.push(reading)
      return reading.result
    },
    reply: async (id, answer) => {
      replies.push([id, answer])
      return isTaken
    },
    nameOf: () => 'mastermind',
    now: () => clock,
    onStep: (id, step, detail) => steps.push([id, step, detail]),
  })
  const at = ms => (clock = ms)
  const heard = (confidence = 'High') => approver.confirm({ type: 'confirm', confidence })
  return { approver, spoken, replies, steps, at, heard }
}

// Reads the last thing spoken to its end, as the speaker would after playing it.
async function ends(context, result = 'done') {
  context.spoken.at(-1).end(result)
  await tick()
}

test('a permission is read as who asks, for what, and what it does; never with the two words', () => {
  const { text, isWhole } = permissionSpeech('mastermind', permission())
  assert.equal(text, 'mastermind pide permiso para Bash: npm test. ¿Lo apruebas?')
  assert.equal(isWhole, true)
  assert.equal(permissionSpeech('m', permission('p', { summary: '' })).text, 'm pide permiso para Bash. ¿Lo apruebas?')
  const long = permissionSpeech('m', permission('p', { summary: 'x'.repeat(SUMMARY_MAX + 1) }))
  assert.equal(long.isWhole, false)
  assert.equal(long.text.includes('xxx'), false)
  for (const said of [text, long.text, questionSpeech('m', QUESTION)]) assert.doesNotMatch(said, /confirmo|narsil/i)
})

test('a question is read with its numbered options', () => {
  assert.equal(questionSpeech('mastermind', QUESTION), 'mastermind pregunta: ¿Sigo con el paso 9? Uno: Sí, push y PR (Recomendado). Dos: Todavía no. Dicta tu respuesta.')
  assert.match(questionSpeech('m', { ...QUESTION, multiSelect: true }), /Puedes elegir varias\. Dicta tu respuesta\.$/)
})

test('a dictated answer is matched to options by number or by label; anything else is written', () => {
  const single = QUESTION
  const multi = { ...QUESTION, multiSelect: true, options: [{ label: 'Hub' }, { label: 'Ventana' }, { label: 'Mod' }] }
  assert.deepEqual(answerFrom(single, 'La dos.'), { chosen: ['Todavía no'], other: '' })
  assert.deepEqual(answerFrom(single, 'Segunda opción'), { chosen: ['Todavía no'], other: '' })
  assert.deepEqual(answerFrom(single, '1'), { chosen: ['Sí, push y PR (Recomendado)'], other: '' })
  assert.deepEqual(answerFrom(single, 'sí, push y PR'), { chosen: ['Sí, push y PR (Recomendado)'], other: '' })
  assert.deepEqual(answerFrom(single, 'todavia no'), { chosen: ['Todavía no'], other: '' })
  assert.deepEqual(answerFrom(single, 'uno y dos'), { chosen: [], other: 'uno y dos' })
  assert.deepEqual(answerFrom(single, 'la tres'), { chosen: [], other: 'la tres' })
  assert.deepEqual(answerFrom(single, 'Mejor mañana, sin prisa.'), { chosen: [], other: 'Mejor mañana, sin prisa.' })
  assert.deepEqual(answerFrom(multi, 'la uno y la tres'), { chosen: ['Hub', 'Mod'], other: '' })
  assert.deepEqual(answerFrom(multi, 'ventana y mod'), { chosen: ['Ventana', 'Mod'], other: '' })
})

test('Confirmo approves the permission just read, once, after its reading and with a sure recognizer', async () => {
  const context = setup()
  const { approver, spoken, replies, steps, at, heard } = context
  approver.asks([permission()])
  assert.equal(spoken[0].text, 'mastermind pide permiso para Bash: npm test. ¿Lo apruebas?')
  assert.deepEqual(steps.at(-1), ['p1', 'reading', undefined])
  // Loose fragments: "Confirmo" while it reads (the window's own voice, or someone in the room).
  at(2_000)
  assert.equal(heard(), false)
  at(5_000)
  await ends(context)
  assert.deepEqual(steps.at(-1), ['p1', 'confirm', undefined])
  // Too soon after the reading, as an echo of it would be.
  at(5_000 + CONFIRM_GRACE_MS - 1)
  assert.equal(heard(), false)
  at(7_000)
  // The recognizer was not sure: background talk landing on the word.
  assert.equal(heard('Low'), false)
  assert.equal(heard('Rejected'), false)
  assert.equal(approver.confirm({ type: 'confirm' }), false)
  assert.deepEqual(replies, [])
  assert.equal(heard('High'), true)
  await tick()
  assert.deepEqual(replies, [['p1', ALLOW]])
  assert.equal(spoken.at(-1).text, 'Aprobado.')
  assert.deepEqual(steps.at(-1), ['p1', 'sent', undefined])
  // A second "Confirmo" approves nothing more.
  assert.equal(heard(), false)
  await tick()
  assert.equal(replies.length, 1)
})

test('Medium is sure enough', async () => {
  const context = setup()
  context.approver.asks([permission()])
  await ends(context)
  context.at(3_000)
  assert.equal(context.heard('Medium'), true)
})

test('loose fragments approve nothing: no ask, an ask that ended, an ask answered on its card', async () => {
  const context = setup()
  const { approver, replies, at, heard } = context
  assert.equal(heard(), false)
  approver.asks([permission()])
  await ends(context)
  // The session stopped waiting: Claude Code shows its own prompt now.
  at(ASK_WAIT_MS)
  assert.equal(heard(), false)

  const clicked = setup()
  clicked.approver.asks([permission()])
  await ends(clicked)
  clicked.approver.asks([])
  clicked.at(3_000)
  assert.equal(clicked.heard(), false)
  assert.deepEqual(clicked.steps.at(-1), ['p1', undefined, undefined])
  await tick()
  assert.deepEqual([...replies, ...clicked.replies], [])
})

test('what is not read whole is not approved by voice: muted, failed, stopped, or too long', async () => {
  for (const result of ['muted', 'failed', 'stopped']) {
    const context = setup()
    context.approver.asks([permission()])
    await ends(context, result)
    assert.deepEqual(context.steps.at(-1), ['p1', 'card', result])
    context.at(3_000)
    assert.equal(context.heard(), false)
  }
  const long = setup()
  long.approver.asks([permission('p1', { summary: 'y'.repeat(SUMMARY_MAX + 1) })])
  assert.equal(long.spoken[0].text, 'mastermind pide permiso para Bash. Es largo para leerlo: míralo en su tarjeta.')
  await ends(long)
  assert.deepEqual(long.steps.at(-1), ['p1', 'card', 'long'])
  long.at(3_000)
  assert.equal(long.heard(), false)
})

test('an ask with too little time left is left to its card, unread', () => {
  const context = setup()
  context.at(ASK_WAIT_MS - 7_000)
  context.approver.asks([permission(), question('q1', { openedAt: 5_000 })])
  assert.deepEqual(context.spoken, [])
  assert.deepEqual(context.steps, [['p1', 'card', 'time'], ['q1', 'card', 'time']])
})

test('asks are read one at a time, oldest first, the next once the first is done', async () => {
  const context = setup()
  const { approver, spoken, at, heard } = context
  const older = permission('p1', { openedAt: 0 })
  const newer = permission('p2', { openedAt: 500, tool: 'Edit', summary: 'README.md' })
  approver.asks([newer, older])
  assert.deepEqual(spoken.map(s => s.text), ['mastermind pide permiso para Bash: npm test. ¿Lo apruebas?'])
  await ends(context)
  approver.asks([newer, older])
  assert.equal(spoken.length, 1)
  at(3_000)
  heard()
  await tick()
  approver.asks([newer])
  assert.equal(spoken.at(-1).text, 'mastermind pide permiso para Edit: README.md. ¿Lo apruebas?')
})

test('a refused reply leaves it to the card and says so', async () => {
  const context = setup({ isTaken: false })
  context.approver.asks([permission()])
  await ends(context)
  context.at(3_000)
  context.heard()
  await tick()
  assert.equal(context.spoken.at(-1).text, 'No se pudo enviar.')
  assert.deepEqual(context.steps.at(-1), ['p1', 'card', 'refused'])
})

test('a question: read, answered by dictation, read back, and sent with Confirmo', async () => {
  const context = setup()
  const { approver, spoken, replies, steps, at, heard } = context
  assert.equal(approver.dictation('la dos'), false)
  approver.asks([question()])
  assert.match(spoken[0].text, /^mastermind pregunta: ¿Sigo con el paso 9\?/)
  // Confirmo before any answer sends nothing.
  await ends(context)
  assert.deepEqual(steps.at(-1), ['q1', 'answer', undefined])
  at(3_000)
  assert.equal(heard(), false)
  assert.equal(approver.dictation('La dos.'), true)
  assert.equal(spoken.at(-1).text, 'Respondo: Todavía no. ¿Lo envío?')
  at(5_000)
  await ends(context)
  assert.deepEqual(steps.at(-1), ['q1', 'confirm', 'Todavía no'])
  // Changed mind: a new dictation replaces the answer, read back again.
  assert.equal(approver.dictation('Mejor la primera'), true)
  assert.equal(spoken.at(-1).text, 'Respondo: Mejor la primera. ¿Lo envío?')
  at(6_000)
  await ends(context)
  at(8_000)
  assert.equal(heard(), true)
  await tick()
  assert.deepEqual(replies, [['q1', { answers: { '¿Sigo con el paso 9?': 'Mejor la primera' } }]])
  assert.equal(spoken.at(-1).text, 'Enviado.')
  assert.equal(approver.dictation('otra'), false)
})

test('a dictation that cut the question short still answers it', async () => {
  const context = setup()
  context.approver.asks([question()])
  await ends(context, 'stopped')
  assert.deepEqual(context.steps.at(-1), ['q1', 'answer', undefined])
  assert.equal(context.approver.dictation('uno'), true)
  assert.equal(context.spoken.at(-1).text, 'Respondo: Sí, push y PR (Recomendado). ¿Lo envío?')
})

test('an ask with several questions is announced and left to its card', async () => {
  const context = setup()
  context.approver.asks([question('q1', { questions: [QUESTION, { ...QUESTION, question: '¿Y después?' }] })])
  assert.equal(context.spoken[0].text, 'mastermind tiene 2 preguntas: respóndelas en su tarjeta.')
  await ends(context)
  assert.deepEqual(context.steps.at(-1), ['q1', 'card', 'several'])
  assert.equal(context.approver.dictation('uno'), false)
})

test('the card says what the voice is doing', () => {
  assert.equal(approvalNote('reading'), 'Leyendo en voz alta…')
  assert.equal(approvalNote('confirm'), 'Di «Confirmo» para aprobarlo.')
  assert.equal(approvalNote('confirm', 'Todavía no'), 'Respondo: Todavía no. Di «Confirmo» para enviarlo.')
  assert.equal(approvalNote('answer'), 'Di «Narsil» y dicta tu respuesta.')
  assert.equal(approvalNote('sending'), 'Enviando…')
  assert.equal(approvalNote('sent'), undefined)
  assert.equal(approvalNote('card', 'muted'), 'La voz está silenciada: respóndelo aquí.')
  assert.equal(approvalNote('card', 'long'), 'Es largo para leerlo: respóndelo aquí.')
  assert.equal(approvalNote('card', 'time'), 'Sin tiempo para leerlo: respóndelo aquí.')
  assert.equal(approvalNote('card', 'several'), 'Por voz va una pregunta a la vez: respóndelas aquí.')
  assert.equal(approvalNote('card', 'failed'), 'No se pudo leer en voz alta: respóndelo aquí.')
  assert.equal(approvalNote(undefined), undefined)
})
