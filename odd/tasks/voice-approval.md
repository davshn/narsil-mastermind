# voice-approval

Objective: step 9 of the plan, approving permissions and answering questions by voice. Branch: `feat/voice-approval`. Delivery: `ask-on-risk`. Runners: `node --test --test-timeout=8000 app/test/*.test.mjs` (window), `claude plugin test .` and `node --test --test-timeout=8000 hub/server.test.mjs` (unchanged, rerun), and an end to end against the real window with a stand-in ear that plays loose fragments.

## Specs

- **S1** Plan step 9, verbatim: "9. Aprobación por voz completa: la app lee en voz alta qué se aprueba, espera la palabra de confirmación e ignora el audio de fondo; se prueba con fragmentos sueltos."
- **S2** The constraints, verbatim: "Aprobar por voz exige una palabra de confirmación distinta y leer en voz alta qué se aprueba." and "Ignora el audio de fondo."
- **S3** The owner's choice, "Permisos y preguntas". The two options' texts, verbatim:
  - Permissions: "La ventana lee cada permiso pendiente (qué sesión, qué herramienta y qué hace) y «Confirmo» lo aprueba."
  - Questions: "Además lee cada pregunta con sus opciones; respondes con «Narsil» y dictando la opción, la ventana repite la respuesta y «Confirmo» la envía. Va justo en 30 s (leer, dictar, repetir, confirmar) y usa más Gemini."

Assumptions:
- What is not read is not approved by voice. If the voice is muted, the key is missing, or Gemini fails, the card stays the only way. "Confirmo" is recognized on this computer (step 7) and the reading is Gemini's (step 8).
- "Confirmo" counts only after its reading has ended, plus 1 s. This stops the window's own voice through the speakers from approving anything. It counts only while the ask still waits, and only with the recognizer's High or Medium confidence. Any other "Confirmo" is background and approves nothing. The window's readings never say "Confirmo" or "Narsil".
- One ask at a time, oldest first, from any session. A "Confirmo" approves only the ask just read. An ask with too little time left to read and answer is left to its card: under 8 s for a permission, under 15 s for a question.
- A permission whose detail is over 400 characters is not read whole, so it is not approved by voice. The window says it is long and to look at the card.
- A question by voice is an ask with one question, single or multiple choice. An ask with several questions is announced, and the card answers it.
  - The dictated answer is matched to an option by number ("uno", "la dos", "segunda", "3") or by its label. For a multiple choice, every option named counts.
  - Anything else is the written answer ("Otra respuesta").
  - While a question waits for its spoken answer, a dictation answers it instead of going to the session. It is sent only after the read-back and "Confirmo".
- Denying by voice is not asked for. Silence lets the 30 s run out, and Claude Code's own prompt shows.
- The card being read shows what the voice is doing: reading, waiting for "Confirmo", or waiting for the dictated answer.

## Tasks

| ID | Specs | Route | Status | Commit |
| --- | --- | --- | --- | --- |
| T1 | S1, S2, S3 | inline | done (RED 5 fail; GREEN window 129) | see L4 |
| T2 | S1, S2, S3 | inline | done (RED module missing; GREEN window 143) | see L5 |
| T3 | S1, S3 | inline | done (RED cards 1, listener 1, pieces 1; GREEN window 145; end to end 25/25) | see L6 |
| T4 | S1, S3 | inline | done (structural readback) | see L7 |

- T1 The voice's two pieces: the speaker's `first(text)`, which reads ahead of the queue and says how the reading ended; and the confidence of "Confirmo" in the voice's `confirm` event.
- T2 The approver (`app/renderer/approve.js`): what it reads for a permission or a question, when "Confirmo" counts, matching the dictated answer, and the read-back. Its tests replay loose fragments: background phrases, "Confirmo" while reading, too early, with low confidence, with no ask, after the ask ended, and twice.
- T3 The window: the approver wired to the asks, the voice and the cards (a line on the card being read), and dictation routed to a waiting question. An end to end against the real window, where a stand-in ear plays the fragments.
- T4 README.

Route evidence: T2 needs T1, and T3 needs both, so there are no parallel writers; all inline. The forecast is about 800 authored lines, so `ask-on-risk` applies when publishing. The change names high-risk item 2: a permission guard, approving a tool call without a click. T2 and T3 get their own commits, and the feature gets one independent verifier.

## Log

- **L1** (2026-12-04) "Ya mergee sigue"
- **L2** Map:
  - Asks reach the page through `api.asks()` (`{ id, sessionId, kind, tool, summary, questions, openedAt }`), and cards reply through `api.reply(id, answer)` (`ALLOW`, `{ answers }` from `answersFrom`).
  - The ear sends `heard` with `word`, `confidence` and `raw`. The controller turns `confirm` outside a dictation into `{ type: 'confirm' }`, without the confidence.
  - The speaker (step 8) has one queue and `stop()`, which a dictation calls.
  - narsil-pet filtered "Narsil" only by `Rejected` and an optional raw floor.
- **L3** (2026-12-04) Two loose fragments of background audio arrived as chat messages ("Está construida alrededor de 4 familias…", "hacia mis demás redes."). They were not taken as instructions or answers. The owner then chose "Permisos y preguntas".
- **L4** T1:
  - `createSpeaker` gains `first(text)`. It reads ahead of what waits, after the `first` readings already waiting, and cuts a queue piece that is playing.
  - It resolves `done` after its last piece, `failed` (Gemini, no key or audio), `stopped` or `muted`. A failed piece drops the rest of its reading.
  - The controller's `confirm` carries `confidence` (`High`, `Medium`, `Low` or `Rejected`; anything else is `Low`).
  - RED: 5 fail (the step-7 confirm test was rewritten for the new shape). GREEN: window 129. A test fix: "Uno. Dos." is one piece at 12 characters, so the test reads three sentences.
  - Risk: none by itself (reading order and a field passed on); the guard is T2's.
- **L5** T2: `app/renderer/approve.js`.
  - Readings: `permissionSpeech` (who, tool and detail, "¿Lo apruebas?"; over 400 characters it says it is long, and is not whole) and `questionSpeech` (the question, its numbered options, "Dicta tu respuesta."). Neither says "Confirmo" or "Narsil".
  - `answerFrom` takes number words, ordinals or digits, or labels without what is in brackets. A single choice names exactly one option; everything else is the written answer.
  - `createApprover` handles `asks`, `confirm` and `dictation`; `approvalNote` gives the card's line.
  - Tests replay loose fragments. None of these approves anything: "Confirmo" while reading, under 1 s after, Low, Rejected or without a confidence, with no ask, after the 30 s, after a click, twice, or before a question's answer. Each of these leaves it to the card: muted, failed, stopped or too long readings, too little time, several questions, a refused reply.
  - RED: module missing. GREEN: window 143. Two test fixes: `heard(undefined)` took the default `'High'`, and the too-late question needed an earlier `openedAt`.
  - Risk: item 2 (a permission approved without a click). Its own commit; the feature's verifier.
- **L6** T3:
  - The window feeds the approver the asks, each `confirm` and each dictation (a waiting question takes it, otherwise it goes to the session). `speak` is the speaker's `first`.
  - Cards gain a voice line (`note(askId, text)`, `.card-voice`).
  - End to end (`e2e-approval.mjs` in the scratchpad): a scratch hub, a stand-in speech server and a stand-in Gemini Live on `127.0.0.1`, a stand-in ear that plays fragments written to a file, and the real window.
    - The first run found two real defects that the unit tests could not see:
      - `listener.cjs` dropped the ear's `confidence`, so every "Confirmo" arrived as Low and nothing was ever approved. It now passes the four known values on.
      - `pieces` (step 8) ended a sentence at any dot, so "README.md" was read "README. md" and a reading was not what is approved. A sentence now ends at its marks followed by a space.
    - Both were RED first (listener 1 fail, pieces 1 fail), then GREEN.
    - The run's own defect: a run killed while muted stayed muted in the window's storage. The script now starts unmuted.
    - Result 25/25. Nothing is read or approved with nothing waiting. A permission is read whole. A "Confirmo" inside its reading, one under a second after, Low or Rejected approves nothing; a sure one after approves it as `allow`, said "Aprobado.". A long permission is not read whole and "Confirmo" leaves it pending. A question is read with its options; "Confirmo" before an answer sends nothing; "Narsil" and "La dos" are read back "Respondo: Todavía no. ¿Lo envío?", not queued to the session; "Confirmo" (Medium) sends `{ answers: { …: 'Todavía no' } }`, said "Enviado.". A dictation with no question waiting still reaches the session. Muted, nothing is read and "Confirmo" approves nothing. The key is nowhere in the page.
  - Window 145, mod 79, hub 38.
  - Risk: item 2 (the guard is now live in the window). Its own commit; the feature's verifier.
- **L7** T4: the README.
  - It is at the ninth step. The Permissions line points at voice approval.
  - "Confirmo" is described as approving. A new "Approving by voice" entry covers permissions, questions, background audio, and what is not read is not approved.
  - The layout row names voice approval.
- **L8** Independent verifier (read-only, sonnet, given the whole document and `verify-method.md`), on 4 commits against e89da24.
  - Verdicts: S1 pass, S2 partial, S3 pass. Window 145, hub 38.
  - **Blocker B1:** text the session controls (summary, tool, question, labels, the dictated answer, the session name) is read in the window's own voice. It can say "Confirmo" (an echo that comes back more than 1 s late would approve) or "Narsil".
  - Found while fixing B1:
    - Every `narsil-*` session's name says "Narsil", so the window would wake its own dictation, cut the reading, and leave every one of the owner's asks to the card.
    - After a reading, the speaker went back to the chat queue while the ask waited for "Confirmo", so a chat answer that says "Confirmo" could approve it.
  - Advisories:
    - A1: a dictation during the read-back went to the session.
    - A2: an ask is trusted by its id alone.
    - A3: no number words past 6 (AskUserQuestion has at most 4 options).
    - A4: a dictation that is not a string threw.
    - A5: labels are matched as substrings; the read-back makes a wrong match audible.
    - A6: the next ask starts up to 1 s later.
  - One correction batch: B1 and the two findings above, plus A1, A2 and A4.
    - `hasConfirm` sends to the card a permission (`words`), a question (announced), or a dictated answer (said) that holds "Confirmo".
    - `spell` spells out "Narsil" and the ear's other forms of it; `spokenName` leaves it out of names.
    - The speaker gains `hold`: only `first` readings play while the approver holds it, from the time an ask waits for "Confirmo" or its answer until it leaves.
    - A read-back cut short by a dictation waits for the answer again.
    - An ask whose content changes under its id is left to its card (`changed`).
    - A dictation that is not a string is refused.
    - RED: 5 fail. GREEN: window 150.
  - Recheck, limited to these blockers: the verifier's probes `p1.mjs` and `p2.mjs`.
    - The question with "Confirmo" is announced and left to its card.
    - Re-dictating during the read-back is accepted.
    - A swapped content or a later `openedAt` under the same id is not approved.
    - End to end: approval 25/25, speech 13/13, voice 16/16.
  - A3, A5 and A6 are left as advisories.
- **L9** Native review, lineage `review-eb2d9e74ecce69f0`: e89da24..2215822, escalated as item 2, consent granted, lenses risk and resilience.
  - **CRITICAL finding R1-background-confirmo-approval:** nothing tells the owner's voice from background speech. A sure "Confirmo" from a video or a nearby person, inside the window, approves the tool call.
  - Bounded correction (09ef65d, 87 of 150 lines; RED 3, GREEN window 152; end to end 26/26 with a background-talk case):
    - The controller keeps the ear's voice ticks and marks a `confirm` `isolated` only as a short burst (at most 2 s) after a silence (at least 0.6 s), heard within 2.5 s.
    - The approver requires `isolated`.
    - The README says a lone, clear "Confirmo" from another speaker still counts.
  - **Targeted validator:** rejected. The correction narrows the finding but does not meet it, because speaker identity is not addressed. It found no regression. Follow-ups: speaker identity, and thresholds not validated against real speech.
  - The lineage is stopped (escalated). This is a decision for the owner: accept the remaining risk, or add a defence that a video cannot meet.
- **L10** (2026-12-04) The owner's decision on the escalation, verbatim: "Aceptar el riesgo".
  - The option's text: "Se queda como está: «Confirmo» suelto, seguro y tras la lectura. El README ya dice que un «Confirmo» claro de otra persona cuenta. La revisión queda escalada sin aprobar y el PR sale bajo tu criterio."
  - The lineage stays stopped, with no approval. Delivery follows ordinary repository policy.
- **L11** Close: T1–T4 done, plus the verifier's correction (2215822) and the review's bounded correction (09ef65d).
  - Window 152, mod 79, hub 38.
  - End to end: approval 26/26, voice 16/16, speech 13/13. Panels 11/11, cards 10/10 and warnings 10/10 were run before the corrections, which do not touch them.
  - Not verified: real speech into the microphone (the recognizer's confidence and the thresholds for a word said on its own), and the real Gemini voice (no key on this computer).
  - Left as advisories:
    - the verifier's A3, A5 and A6;
    - the review's follow-ups: speaker identity, and thresholds checked against real speech;
  - The Engram mirror is pending: Engram does not know this project from its process.
  - Next: push and the PR are the owner's call; then step 10.
- **L12** A step-8 issue found here: a chat answer or a warning that says "Narsil" would wake a dictation when read aloud.
  - `spellWake` (exported from approve.js) now spells it out there too. RED: export missing. GREEN: window 153. End to end: speech 13/13. README updated.
  - Risk: none (only what is read aloud changes).
