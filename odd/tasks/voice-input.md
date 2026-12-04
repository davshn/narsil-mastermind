# voice-input

Objective: step 7 of the plan, the window listens: Windows' local recognizer with a closed grammar for the wake word and the confirmation word, and Gemini Live for dictation. Branch: `feat/voice-input`. Delivery: `ask-on-risk`. Runners: `node --test --test-timeout=8000 app/test/*.test.mjs` (window), `claude plugin test .` and `node --test --test-timeout=8000 hub/server.test.mjs` (unchanged, rerun), the listener run against Windows' recognizer, an end to end against the real window with a fake Gemini.

## Specs

- **S1** Plan step 7, verbatim: "7. Voz de entrada: reconocedor local de Windows con gramática cerrada para la palabra de activación y la de confirmación, y Gemini Live para el dictado."
- **S2** The idea, verbatim: "Transcripción híbrida: reconocedor local de Windows con gramática cerrada para la palabra de activación y la de confirmación (aprobar nunca depende de la nube), y Gemini Live por API solo para el dictado largo."
- **S3** The constraints, verbatim: "Claude Code usa la suscripción, sin API key de Anthropic; la voz usa una clave de la Gemini API." "Ignora el audio de fondo." "La transcripción funciona sin que Claude tenga el foco."
- **S4** The owner's words: "Narsil / Confirmo (Recomendado)": "Activación «Narsil», ya afinada en narsil-pet con sus palabras señuelo; confirmación «Confirmo», distinta y poco común en una charla. Mientras el oído de narsil-pet esté encendido, ambos reaccionan a «Narsil»."
- **S5** The dictation's end: "Lo envía solo (Recomendado)": "Al callarte ~1,5 s, el texto va como prompt a la sesión mostrada (por la cola del hub, como el cuadro del chat) y aparece en el chat. Sin tocar el mouse; si Gemini lo entiende mal, lo corriges con otro dictado."

Assumptions:
- The listener is narsil-pet's (`E:\Proyectos\narsil-pet\overlay\listen.ps1`): `Windows.Media.SpeechRecognition` with list constraints (the wake word, the confirmation word, everyday decoy words so ordinary talk lands elsewhere), and the microphone read through winmm at 16 kHz, 16-bit mono, which is the PCM Gemini Live takes. The window's main process starts it while the window is open and stops it with the window; it no longer looks at which window is in front or presses keys.
- Dictation uses Gemini Live's transcription over its WebSocket (`BidiGenerateContent`, model `gemini-3.5-transcribe-live`, text out, `inputAudioTranscription`), with the session's start and end signalled by the window (automatic activity detection off): audio leaves the computer only between the wake word, or the microphone button, and the end of the dictation.
- The Gemini API key is read by the main process from `GEMINI_API_KEY`, else from `gemini-key.txt` in the hub's state folder; the page never holds it. Without a key, the window says so and nothing is sent.
- "Confirmo" is recognized and shown in step 7; step 9 uses it to approve.
- The page sends the dictated text through its existing `prompt` call, to the session it shows, as the chat box does.

## Tasks

| ID | Specs | Route | Status | Commit |
| --- | --- | --- | --- | --- |
| T1 | S1, S2, S3, S4 | inline | done (RED module missing; GREEN 10 pass; run against Windows' recognizer) | see L4 |
| T2 | S1, S2, S3, S5 | inline | done (RED both modules missing; GREEN window 102; verifier: no blockers) | see L5, L6 |
| T3 | S1, S5 | inline | done (RED module missing; GREEN window 106; end to end 16/16 against the real window) | see L7 |
| T4 | S1 | inline | done (structural readback; every suite green) | see L8 |

- T1 the listener: `app/voice/listen.ps1` (ported from narsil-pet) and `app/voice/listener.cjs`, which starts it, reads its lines and sends it commands.
- T2 main process: the Gemini Live client (`app/voice/gemini.cjs`), the key, the voice controller (wake word, silence, the end of a dictation) and the page's way to follow it (preload).
- T3 the page: the microphone button, what the window is doing, the words as they come, and the dictated text sent to the shown session.
- T4 README.

Route evidence: T2 needs T1's lines and T3 T2's events, so no parallel writers; inline. Forecast about 1500 authored lines, so `ask-on-risk` applies at publish. T2 names high-risk item 2 (an API key, the microphone's audio sent to the cloud, a new way into the sandboxed page): its own commit and one independent verifier.

## Log

- **L1** (2026-12-04) "Ya mergee, continúa con el paso 7"
- **L2** Map: narsil-pet's `overlay/listen.ps1` (274 lines) holds the recognizer (list constraints `narsil` and `other`, compiled per language, reset when Windows cancels it), the winmm microphone reader with a noise floor, and a 200 ms loop that ticks the pet's hub. Gemini Live (ai.google.dev, `live-api/live-transcribe` and `get-started-websocket`): `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=…`; a `setup` message (model, `responseModalities: ['TEXT']`, `inputAudioTranscription`, optionally `realtimeInputConfig.automaticActivityDetection.disabled` with `activityStart`/`activityEnd`); `realtimeInput.audio` as base64 `audio/pcm;rate=16000`; transcripts in `serverContent.inputTranscription.text`; audio sessions last at most 15 minutes. This machine has `es-MX` and `en-US` speech recognition, Electron 45 (a global `WebSocket`), and no Gemini key set yet.
- **L3** (2026-12-04) The owner chose "Narsil / Confirmo (Recomendado)" (S4) and "Lo envía solo (Recomendado)" (S5).
- **L4** T1:
  - `app/voice/listen.ps1` is narsil-pet's listener, kept where it works (the list constraints and their decoys, compiled per language, Spanish first; the recognizer reset when Windows cancels it or it hangs; the winmm microphone with its noise floor) and changed where Mastermind differs: two lists, `wake` (Narsil, Nar sil, Narcil) and `confirm` (Confirmo), with a few decoys near "Confirmo" (informo, conforme, confio, con firma, comino); no window-in-front check, no keys, no pet hub; JSON lines on stdout (`ready`, `heard`, `voice` every 200 ms, `audio` while streaming) and commands on stdin (`stream on`, `stream off`, `quit`, and stdin's end). The audio waiting to be taken is capped at 10 s.
  - `app/voice/listener.cjs` starts it hidden, checks every line (a malformed one is dropped), restarts it after a failure, gives up after five failures in a row without `ready` or at once when Windows has no speech language (exit 3), and kills it when a quit is not obeyed within 2 s.
  - Run against Windows' recognizer on this machine: `ready` in 1 s with `es-MX`; 2 s of streaming gave 64 000 bytes (16 kHz, 16-bit, mono); quit left no PowerShell behind. Not verified: speaking the words to it (no one at the microphone in this run).
  - RED: the test file failed with the module missing; GREEN: 10 pass.
  - Risk: none (new files; the audio stays on this computer until T2).
- **L5** T2:
  - `app/voice/gemini.cjs`: one Gemini Live WebSocket per dictation (`setup` with `models/gemini-3.5-transcribe-live`, text out, `inputAudioTranscription`, automatic activity detection off; `activityStart` once set up, the audio as `audio/pcm;rate=16000`, `activityEnd` at the end); the words gathered from `serverContent.inputTranscription`, the model's own answer ignored; the end settles on `turnComplete` or 4 s later with the words so far; a drop mid-dictation keeps the words. Errors are `connect`, `timeout` or `closed` with the server's reason, the key cut out of anything passed on. The key: `GEMINI_API_KEY`, else the first line of `gemini-key.txt` in the hub's folder, read at every dictation. `MASTERMIND_GEMINI_ENDPOINT` is taken only for `ws://127.0.0.1` or `ws://localhost` (a stand-in for checks), so the key goes to Google or nowhere.
  - `app/voice/controller.cjs`: "Narsil" or the microphone button opens a dictation when the ear is ready and a key exists; the ear keeps the audio from then (queued, at most 10 s, while Gemini opens); about 1.5 s of silence after speaking ends it, 10 s with no speech drops it, a minute caps it; the ear's 200 ms ticks are the clock. While dictating, "Confirmo" and "Narsil" are the dictation's words: nothing is approved and nothing new opens. It publishes `state`, `text`, `done`, `confirm` and `error` to the page, never the key.
  - `app/main.cjs` starts the voice with the window (not in screenshot mode, not with `MASTERMIND_VOICE=off`) and stops it when the window closes; `voice:state` and `voice:dictate` answer only the window's own page, like the hub's calls; the events go only to that page. `app/preload.cjs` adds `voice.state`, `voice.dictate` and `voice.listen`.
  - RED: both test files failed with the modules missing; one test was wrong (`{ key: undefined }` took the default key) and was fixed. GREEN: window 102.
  - Risk: item 2 (an API key read and sent, the microphone's audio sent to the cloud, a new way into the sandboxed page): own commit and one independent verifier.
- **L6** T2's independent verifier (read-only, sonnet), on 4e478c7 against 3fa7c8d: no blockers; S1–S5 and its seven checks pass (the key in no event, error or drop reason; `endpointFrom` holds against userinfo, extra hosts, whitespace and full-width digits; the audio streams only during a dictation and stops on every ending; "Confirmo" and "Narsil" inside a dictation do nothing; the voice IPC answers only the page). Advisories, not defects: `stop()` while finishing leaves an `end()` promise pending (no timer or socket held); `stop()` while connecting lets the socket open before closing it (no audio sent); a live but hung ear stops the clock, so a dictation would stay open (a dead one is covered by `down`). Native assessment of 4e478c7 with item 2 named: high, `review_due` true: the native review waits for the owner's consent at the end of the step.
- **L7** T3:
  - `app/renderer/voice.js`: the microphone button (off, starting, unavailable with why, ready, pressed while dictating, transcribing) and the note under the chat (connecting, listening, the words as they come, "Oí «Confirmo».", each failure in plain words, the server's reason as given).
  - `app/renderer/app.js`: the dictation's text goes to the session shown through the same call as the chat box (`sendToShown`); one that cannot be sent is left in the box. The button is amber and breathing while it dictates (steady with reduced motion).
  - End to end (`e2e-voice.mjs`, scratch): a scratch hub, a stand-in Gemini Live on `ws://127.0.0.1`, a stand-in ear, the real window: 16/16. "Confirmo" shows; "Narsil" opens a dictation; "«Revisa»" then "«Revisa el build»" show; silence ends it; the hub holds `{ text: 'Revisa el build' }` for the session; "Confirmo" inside the dictation shows nothing; Gemini got the key, the setup, one `activityStart`, one `activityEnd` and the audio, and was closed; the microphone button opens a dictation that gives up with "No oí nada: dictado cancelado." and queues nothing; the key is nowhere in the page. The earlier end to ends (panels 11/11, cards 10/10, warnings 10/10) pass with their page check now expecting `voice` beside the seven calls.
  - The first e2e runs failed on the test's own stand-in (a wrong WebSocket GUID, then an observer installed before the page parsed); the app was unchanged by those fixes.
  - RED: the page module missing; GREEN: window 106.
  - Risk: none (drawing and the existing `prompt` call; the dictated text is shown as text).
- **L8** T4: the README is at the seventh step; a section on the voice (the two words and the recognizer, dictating and its end, "Confirmo", the key and where it goes, no recognizer, the three preload calls, the variables checks use); the window's layout row and the chat line name the voice; permissions by voice moved to step 9, where the plan puts them; credits for narsil-pet's listener, by the same author (narsil-pet is GPL-3.0 like narsil-check, whose port the README already credits under MIT by its author).
