# voice-output

Objective: step 8 of the plan, the window speaks, all with Gemini's voice. Branch: `feat/voice-output`. Delivery: `ask-on-risk`. Runners: `node --test --test-timeout=8000 app/test/*.test.mjs` (window), `claude plugin test .` and `node --test --test-timeout=8000 hub/server.test.mjs` (unchanged, rerun), an end to end against the real window with a stand-in Gemini speech server.

## Specs

- **S1** Plan step 8, verbatim: "8. Voz de salida: todo con la voz de Gemini."
- **S2** The chosen idea, verbatim: "Voz de salida: lee en voz alta qué se va a aprobar y el resumen de cada reporte, con la decisión primero."
- **S3** The chosen idea, verbatim: "Voz de salida solo con Google (Gemini), para que todo suene parejo: lectura de aprobaciones, avisos, reportes y respuestas del chat."
- **S4** The constraint, verbatim: "Claude Code usa la suscripción, sin API key de Anthropic; la voz usa una clave de la Gemini API."
- **S5** The owner's choice for chat answers: "Entera, sin código (Recomendado)": "Lee cada respuesta completa de la sesión mostrada, saltando bloques de código, tablas y rutas largas; la paras con el botón del altavoz o diciendo «Narsil» (que abre un dictado). Coste aprox. USD 0,013 por minuto de audio."

Assumptions:
- Speech is Gemini's text to speech (`gemini-3.8-flash-tts`, `POST /v1beta/interactions`, the key in `x-goog-api-key`, a 24 kHz WAV back), called by the window's main process with the same key as dictation; the page never holds the key. The voice is a prebuilt one (`Sulafat`, warm), changeable with `MASTERMIND_TTS_VOICE`; the language is detected by the model.
- A report is an answer with the report format's lines: it is read as the session's name and its status, then `DECISION` (when not "none"), then `SUMMARY`. Other answers of the shown session are read whole, without code blocks, tables, long paths or links' addresses.
- Warnings are read when a new one appears, once; what is already there when the window opens, or when it switches sessions, is not read. Likewise chat answers: only those that arrive while the window shows the session.
- Reading approvals aloud is step 9's ("la app lee en voz alta qué se aprueba"); step 8 gives it the voice to do it.
- The speaker button mutes and unmutes (kept across restarts) and stops what is being read; a dictation (by «Narsil» or the microphone) stops it too.

## Tasks

| ID | Specs | Route | Status | Commit |
| --- | --- | --- | --- | --- |
| T1 | S1, S3, S4 | inline | done (RED module missing; GREEN window 115; verifier: no blockers) | see L4, L5 |
| T2 | S1, S2, S3, S5 | inline | done (RED module missing, helpers missing; GREEN window 125; end to end 13/13 against the real window) | see L6 |
| T3 | S1 | inline | done (structural readback; every suite green) | see L7 |

- T1 main process: the Gemini speech client (`app/voice/speech.cjs`), the `voice.say` call through the preload, answered only for the page.
- T2 the page: what to read (reports with the decision first, answers without code, new warnings), the speaker (a queue that fetches the next piece while one plays, stop, mute), the speaker button, and a dictation stopping it.
- T3 README.

Route evidence: T2 needs T1's call, so no parallel writers; inline. Forecast about 900 authored lines, so `ask-on-risk` applies at publish. T1 names high-risk item 2 (the API key sent with text the page chooses, a new way out of the sandboxed page): its own commit and one independent verifier.

## Log

- **L1** (2026-12-04) "Ya mergee, paso 8"
- **L2** Map: the idea's chosen items S2 and S3; the report format (`hooks/boss/rules.ts`) puts `STATUS`, `DECISION` and `SUMMARY` first, so "the summary with the decision first" needs no model; the mod sends Claude's answers to the hub's chat (`hooks/register.tsx`), which the page already reads. Gemini's speech docs (aistudio.google.com/docs/speech-generation, read 2026-12-04): `gemini-3.8-flash-tts` and `gemini-3.8-flash-lite-tts`; `POST https://generativelanguage.googleapis.com/v1beta/interactions` with `x-goog-api-key`; body `{ model, input: [{ type: 'user_input', content: [{ type: 'text', text }] }], response_format: { type: 'audio' }, generation_config: { speech_config: [{ voice }] } }`; the audio is base64 WAV (24 kHz, 16-bit, mono) at `steps[].content[].data`; input up to 8192 tokens; the language is detected; 30 prebuilt voices.
- **L3** (2026-12-04) The owner chose "Entera, sin código (Recomendado)" (S5).
- **L4** T1:
  - `app/voice/speech.cjs`: `synthesize` posts the text to Gemini's speech (`gemini-3.8-flash-tts`, voice `Sulafat`) with the key in `x-goog-api-key`, never in the address, and takes back the first base64 audio of the answer (at most 16 MB). Errors are `connect`, `timeout` (30 s), `http` (with the status and the server's message, the key cut out) or `empty`. `createSayer` is the page's `voice.say`: text from 1 to 4000 characters, the key read each time (`GEMINI_API_KEY`, else `gemini-key.txt`, as dictation), at most two pieces fetched at once (`busy` past that), and an answer of `{ audio }` or `{ error, message? }`.
  - `MASTERMIND_TTS_ENDPOINT` is taken only for `http://127.0.0.1` or `http://localhost` (a stand-in for checks); `MASTERMIND_TTS_VOICE` only a plain name; `MASTERMIND_TTS_MODEL` changes the model.
  - `app/main.cjs` answers `voice:say` only for the window's own page; `app/preload.cjs` adds `voice.say`.
  - RED: the module missing; GREEN: window 115.
  - Risk: item 2 (the API key sent with text the page chooses; a new way out of the sandboxed page): own commit and one independent verifier.
- **L5** T1's independent verifier (read-only, sonnet), on f10983c against 4e006df: no blockers; checks 1–6 pass (the key in no address, answer or error, the server's echo of it cut before the 300-character cut; `speechEndpointFrom` holds against userinfo, queries, fragments, whitespace, `https` and full-width digits; `voiceFrom` takes only a plain name; `voice:say` answers only the page, with bounded text and two at once; a malformed or huge answer is `empty`; a body stalled midway times out). Advisory taken: `fetch` follows redirects and keeps `x-goog-api-key` across hosts, so `synthesize` now refuses any redirect (`redirect: 'error'`; RED 1 fail, GREEN 8). Advisories left: the answer's body is read whole before the audio cap (bounded by the 30 s timeout; the server is Google or a local stand-in).
- **L6** T2:
  - `app/renderer/speech.js`: `spokenText` reads an answer whole without code blocks, tables, link addresses, bare addresses or paths past 25 characters, its marks dropped and each line ending as a sentence; `reportSpeech` reads a report (a line starting `STATUS:`) as the session's name and its status ("necesita una decisión", "terminó"...), then `DECISION` unless it is "none", then `SUMMARY`, and nothing else; `pieces` splits a reading at sentence ends into pieces of at most 1200 characters; `createReader` gives the shown session's answers that arrive while it is shown, and warnings when they appear (each once, again if it comes back); `createSpeaker` reads in order, fetching the next piece while one plays, skips a piece Gemini fails, stops the reading without a key (saying so once), and reads nothing muted.
  - `app/renderer/app.js` plays the WAV with Web Audio; the speaker button beside the microphone mutes and unmutes (kept in the page's storage), and muting stops what is read; the button glows while it reads; a dictation starting (by «Narsil» or the microphone) stops the reading. Warnings read are the sessions' (the brake, what waits on you, CI, branches); the shown project's own "falta el plan" lines are not read, as they change with the session shown.
  - End to end (`e2e-speech.mjs`, scratch): a scratch hub, a stand-in speech server on `127.0.0.1` answering real WAVs, a quiet stand-in ear, the real window: 13/13. What was there at the start is not read; a new answer is read as "Hola mundo. Ver."; Gemini got the key in its header, `gemini-3.8-flash-tts` and `Sulafat`; a report is read "e2e necesita una decisión. ¿Sigo con el paso 9? (Sí / No). El paso 8 está listo."; a new warning is read once; muted, nothing is asked and it is kept; reading, the speaker glows, and the microphone stops it; the key is nowhere in the page. The voice (16/16), panels (11/11), cards (10/10) and warnings (10/10) end to ends still pass.
  - RED: the page module missing (and the button's helpers); GREEN: window 125.
  - Risk: none (drawing and playing; the text goes out only through T1's checked call).
- **L7** T3: the README is at the eighth step; The voice section gains "Reading aloud" (what is read and how, the decision first, what is not read, the speaker button, a dictation stopping it), the key's line covers reading too (and refuses redirects), `voice.say` and the three `MASTERMIND_TTS_*` variables; the layout row and the chat line name the voice out. It also repairs step 7's key line, whose `%LOCALAPPDATA%\narsil-mastermind` had been broken by a `\n` turned into a line break when it was written.
- **L8** Native review of c555a85..bdfbf4d (high, item 2: the Gemini key; consent granted; lenses risk and resilience): approved and acknowledged, lineage `review-42466001cfad0646`, authority burned. No blockers. Advisory taken: R1-002, the Dictating bullet said audio leaves the computer only during a dictation, while reading aloud sends chat text to Google; the README now says so. Advisories left for a later step: R1-001, the long-path replacement in `spokenText` backtracks on a very long unbroken string (cost grows quadratically); R4-001, the warnings baseline is taken on the first tick even when the hub is down, so standing warnings would be read when it comes back; R4-002, a piece whose audio never ends (a suspended AudioContext) keeps the speaker in "speaking" until stop, mute or a dictation; R4-003, the speaker's queue has no cap, so a slow Gemini reads behind the chat.
- **L9** Close: T1–T3 done. Window 125, mod 79, hub 38, tsc clean, validate passed; end to end speech 13, voice 16, panels 11, cards 10, warnings 10. Not verified: the real Gemini voice (no key on this computer) and hearing it. Engram mirror pending. Next: push and the PR, the owner's call; then step 9.
