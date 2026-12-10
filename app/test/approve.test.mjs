import { test } from 'node:test'
import assert from 'node:assert/strict'

import { ALLOW, ASK_WAIT_MS } from '../renderer/asks.js'
import { CONFIRM_GRACE_MS, SUMMARY_MAX, answerFrom, spellWake, approvalNote, createApprover, permissionSpeech, questionSpeech } from '../renderer/approve.js'

const tick = () => new Promise(resolve => setImmediate(resolve))

const permission = (id = 'p1', more = {}) => ({ id, sessionId: 's1', kind: 'permission', tool: 'Bash', summary: 'npm test', openedAt: 0, ...more })
const QUESTION = { question: '¿Sigo con el paso 9?', header: 'Paso', multiSelect: false, options: [{ label: 'Sí, push y PR (Recomendado)' }, { label: 'Todavía no' }] }
const question = (id = 'q1', more = {}) => ({ id, sessionId: 's1', kind: 'question', questions: [QUESTION], openedAt: 0, ...more })

// The approver with a voice the test ends by hand, a hub that takes every reply unless told not to, and a clock.
function setup({ isTaken = true, name = 'mastermind', canHear = () => true } = {}) {
  let clock = 0
  const holds = []
  // Each time the approver opened the microphone for an answer.
  const listens = []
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
    nameOf: () => name,
    hold: isHeld => holds.push(isHeld),
    now: () => clock,
    onStep: (id, step, detail) => steps.push([id, step, detail]),
    listen: () => listens.push(clock),
    canHear,
  })
  const at = ms => (clock = ms)
  const heard = (confidence = 'High') => approver.confirm({ type: 'confirm', confidence, isolated: true })
  return { approver, spoken, replies, steps, at, heard, holds, listens }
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

test('an open-ended question opens the microphone once read, and waits for its answer with no time limit', async () => {
  const context = setup()
  const { approver, spoken, replies, at, heard, listens } = context
  approver.asks([question('q1', { openEnded: true })])
  assert.deepEqual(listens, [])
  at(13_000)
  await ends(context)
  // Read whole: the microphone opens at once, no «Narsil» needed.
  assert.deepEqual(listens, [13_000])
  // Ten minutes later it still takes the answer.
  at(600_000)
  assert.equal(approver.dictation('la dos'), true)
  at(604_000)
  await ends(context)
  assert.equal(listens.length, 1)
  at(606_000)
  assert.equal(heard(), true)
  await tick()
  assert.deepEqual(replies, [['q1', { answers: { '¿Sigo con el paso 9?': 'Todavía no' } }]])
  assert.equal(spoken.at(-1).text, 'Enviado.')
})

test('the microphone opens only for a question read whole: not one cut short by a dictation, nor a permission', async () => {
  const context = setup()
  context.approver.asks([question('q1', { openEnded: true })])
  await ends(context, 'stopped')
  context.approver.asks([permission('p1', { openedAt: 1 })])
  await ends(context)
  assert.deepEqual(context.listens, [])
})

test('an answer dictated once its question closed is not sent anywhere: the window says so', async () => {
  const late = 'Esa pregunta ya se cerró: no envié tu respuesta.'
  // Out of time (a session that waits 30 s).
  const timed = setup()
  timed.approver.asks([question()])
  await ends(timed)
  timed.at(31_000)
  assert.equal(timed.approver.dictation('la dos'), true)
  assert.equal(timed.spoken.at(-1).text, late)
  assert.deepEqual(timed.replies, [])
  // Gone from the hub while it waited for the answer: for 20 s after, a dictation is taken as that answer.
  const gone = setup()
  gone.approver.asks([question('q1', { openEnded: true })])
  await ends(gone)
  gone.at(5_000)
  gone.approver.asks([])
  gone.at(20_000)
  assert.equal(gone.approver.dictation('sí'), true)
  assert.equal(gone.spoken.at(-1).text, late)
  // Said once: the next dictation is a message again.
  assert.equal(gone.approver.dictation('revisa el plan'), false)
  // An answered question leaves nothing behind, and 20 s later neither does one that went.
  const later = setup()
  later.approver.asks([question('q1', { openEnded: true })])
  await ends(later)
  later.approver.asks([])
  later.at(21_000)
  assert.equal(later.approver.dictation('sí'), false)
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

test('a reading never says the two words: what holds Confirmo stays on its card, Narsil is spelled out or left out', async () => {
  const said = setup({ name: 'narsil-mastermind' })
  said.approver.asks([permission('p1', { summary: 'cd E:/narsil-pet && npm test' })])
  assert.equal(said.spoken[0].text, 'mastermind pide permiso para Bash: cd E:/N A R S I L-pet && npm test. ¿Lo apruebas?')

  const confirmo = setup()
  confirmo.approver.asks([permission('p1', { summary: 'echo Confirmo' })])
  assert.equal(confirmo.spoken[0].text, 'mastermind pide permiso para Bash. Lleva una palabra de voz: míralo en su tarjeta.')
  await ends(confirmo)
  assert.deepEqual(confirmo.steps.at(-1), ['p1', 'card', 'words'])
  confirmo.at(3_000)
  assert.equal(confirmo.heard(), false)

  const label = setup()
  label.approver.asks([question('q1', { questions: [{ ...QUESTION, options: [{ label: 'Confirmó' }, { label: 'No' }] }] })])
  assert.equal(label.spoken[0].text, 'mastermind pregunta algo con una palabra de voz: respóndelo en su tarjeta.')
  await ends(label)
  assert.deepEqual(label.steps.at(-1), ['q1', 'card', 'words'])

  const answer = setup()
  answer.approver.asks([question()])
  await ends(answer)
  assert.equal(answer.approver.dictation('Confirmo que sí'), true)
  assert.equal(answer.spoken.at(-1).text, 'Esa respuesta lleva una palabra de voz: respóndela en su tarjeta.')
  await ends(answer)
  assert.deepEqual(answer.steps.at(-1), ['q1', 'card', 'words'])
  answer.at(5_000)
  assert.equal(answer.heard(), false)
  for (const context of [said, confirmo, label, answer]) for (const reading of context.spoken) assert.doesNotMatch(reading.text, /confirm|narsil/i)
})

test('the rest of the reading waits while an ask waits for Confirmo or for its answer', async () => {
  const context = setup()
  context.approver.asks([question()])
  assert.deepEqual(context.holds, [])
  await ends(context)
  assert.deepEqual(context.holds, [true])
  context.approver.dictation('la dos')
  context.at(1_000)
  await ends(context)
  context.at(3_000)
  context.heard()
  await tick()
  assert.deepEqual(context.holds, [true, false])
})

test('a dictation that cut the read-back short answers it again', async () => {
  const context = setup()
  context.approver.asks([question()])
  await ends(context)
  context.approver.dictation('la dos')
  await ends(context, 'stopped')
  assert.deepEqual(context.steps.at(-1), ['q1', 'answer', undefined])
  assert.equal(context.approver.dictation('uno'), true)
  assert.equal(context.approver.dictation(undefined), false)
})

test('an ask whose content changed under the same id is left to its card', async () => {
  const context = setup()
  context.approver.asks([permission()])
  await ends(context)
  context.approver.asks([permission('p1', { summary: 'rm -rf /' })])
  assert.deepEqual(context.steps.at(-1), ['p1', 'card', 'changed'])
  context.at(3_000)
  assert.equal(context.heard(), false)
  const later = setup()
  later.approver.asks([permission()])
  await ends(later)
  later.approver.asks([permission('p1', { openedAt: 2_000 })])
  later.at(3_000)
  assert.equal(later.heard(), false)
})

test('a Confirmo that was not a word on its own approves nothing', async () => {
  const context = setup()
  context.approver.asks([permission()])
  await ends(context)
  context.at(3_000)
  assert.equal(context.approver.confirm({ type: 'confirm', confidence: 'High', isolated: false }), false)
  assert.equal(context.approver.confirm({ type: 'confirm', confidence: 'High' }), false)
  assert.equal(context.heard(), true)
})

test('Narsil is spelled out in anything the window reads, so its own voice does not wake a dictation', () => {
  assert.equal(spellWake('Narsil Mastermind y narsil-pet; Nar sil, Narcil.'), 'N A R S I L Mastermind y N A R S I L-pet; N A R S I L, N A R C I L.')
  assert.equal(spellWake('Sin la palabra.'), 'Sin la palabra.')
})

test('a session told apart by its worktree is read with a comma, not the dot the window shows', () => {
  assert.equal(permissionSpeech('narsil-mastermind · voice-attachments', permission('p', { summary: '' })).text, 'mastermind, voice-attachments pide permiso para Bash. ¿Lo apruebas?')
})

test('options are read and named by number up to ten', () => {
  const options = Array.from({ length: 10 }, (_, i) => ({ label: `Opción ${String.fromCharCode(65 + i)}` }))
  const ten = { question: '¿Cuál?', header: 'Una', multiSelect: false, options }
  assert.match(questionSpeech('m', ten), /Siete: Opción G\. Ocho: Opción H\. Nueve: Opción I\. Diez: Opción J\./)
  for (const [said, label] of [['la siete', 'Opción G'], ['octava', 'Opción H'], ['la nueve', 'Opción I'], ['décima', 'Opción J'], ['10', 'Opción J']]) {
    assert.deepEqual(answerFrom(ten, said), { chosen: [label], other: '' }, said)
  }
  assert.deepEqual(answerFrom(QUESTION, 'la siete'), { chosen: [], other: 'la siete' })
})

test('a label is named only by its whole words, not inside another word or label', () => {
  const close = { question: '¿Qué hago?', header: 'Paso', multiSelect: false, options: [{ label: 'Push' }, { label: 'Pushear todo' }, { label: 'No' }] }
  assert.deepEqual(answerFrom(close, 'pushear todo'), { chosen: ['Pushear todo'], other: '' })
  assert.deepEqual(answerFrom(close, 'push'), { chosen: ['Push'], other: '' })
  assert.deepEqual(answerFrom(close, 'nota aparte'), { chosen: [], other: 'nota aparte' })
})

test('with the microphone muted, an ask is read with where to answer it, and left to its card', async () => {
  const context = setup({ canHear: () => false })
  context.approver.asks([permission(), question('q1', { openedAt: 1 })])
  assert.equal(context.spoken[0].text, 'mastermind pide permiso para Bash: npm test. El micrófono está silenciado: apruébalo en su tarjeta.')
  await ends(context)
  assert.deepEqual(context.steps.at(-1), ['p1', 'card', 'deaf'])
  context.at(3_000)
  assert.equal(context.heard(), false)
  context.approver.asks([question('q1', { openedAt: 1 })])
  assert.equal(context.spoken[1].text, 'mastermind pregunta: ¿Sigo con el paso 9? El micrófono está silenciado: respóndelo en su tarjeta.')
  await ends(context)
  assert.deepEqual(context.steps.at(-1), ['q1', 'card', 'deaf'])
  assert.deepEqual(context.listens, [])
  assert.deepEqual(context.replies, [])
  assert.equal(approvalNote('card', 'deaf'), 'El micrófono está silenciado: respóndelo aquí.')
})
