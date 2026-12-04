# window

Objective: step 4 of the plan, the Electron window with the concept's layout, its mind map fed live through the hub, and permissions and questions answered with a click. Branch: `feat/window`. Delivery: `ask-on-risk`. Runners: `claude plugin test .` (mod), `node --test --test-timeout=8000 hub/*.test.mjs app/test/*.test.mjs` (hub and window), tsc on the mod, an Electron screenshot (`MASTERMIND_SCREENSHOT`) for the layout.

## Specs

- **S1** Plan step 4, verbatim: "Ventana Electron con el diseño del concepto: mapa mental portado de narsil-check al centro; paneles Brief, Files, Ideas, Plan, Next steps, Warnings y Concepto/diagrama alrededor; chat abajo."
- **S2** The idea behind it (`dzdprx`), verbatim: "Ventana del concepto: al centro el mapa mental de narsil-check con toda su funcionalidad; alrededor Brief, Files, Ideas, Plan, Next steps y Warnings; un cuadro de imagen conceptual o diagrama de flujo según el tipo de proyecto; y el chat con su cuadro de texto como en la app." The layout follows `docs/project/concept.jpg`.
- **S3** Permissions and questions, the person's choice, verbatim: "Mostrarlos con botones (Recomendado)", that option being: "La ventana muestra cada permiso (con lo que aprueba, completo) y cada pregunta con sus opciones, y respondes con un clic ahí; si no respondes en 30 s sale el aviso nativo. La voz del paso 7 se suma a esos mismos botones."
- **S4** The map keeps narsil-check's full behavior (stations, pulses, faults, subagents, background tasks, model and step, context ring, Narsil at the core), with the classification run inside the mod: the hub receives the station and the safe label only, never a command, a file's contents, a pattern, a query or a full URL (as in step 3's S4).
- **S5** The window reads the hub's token from a state file the hub writes for its user; the page itself never holds the token (sandbox, context isolation, a preload with a narrow API).
- **S6** The chat shows the chosen session's prompts and Claude's answers; its box queues a prompt for that session through the hub; the microphone button is there and inert until step 7.

Assumptions: the panels Brief, Files, Ideas, Plan, Next steps, Warnings and Concept are laid out with empty states and filled in step 5 (porting narsil-idea); the window follows the session that most needs you (waiting, then working, then the latest), and a selector picks another; dark theme only, as in the concept; Spanish copy. narsil-check is GPL-3.0-or-later by the same author (Davshn), who ports it here under MIT; its map comes from lot-map (MIT, Aleksei Volodin), whose notice travels with it.

## Tasks

| ID | Specs | Route | Status | Commit |
| --- | --- | --- | --- | --- |
| T1 | S4, S5, S6 | inline | done (RED 5 fail, GREEN 34 pass); verifier pending with T6 | see L5 |
| T2 | S4, S6 | inline | done (RED 10 fail against the previous mod, GREEN 42 pass, tsc clean) | see L6 |
| T3 | S3, S5 | inline | done (RED: modules missing; GREEN 10 pass; Electron smoke screenshot) | see L7 |
| T4 | S1, S2, S4 | inline | done (RED: modules missing; GREEN 12 pass, 22 in the window suite) | see L8 |
| T5 | S1, S2, S6 | inline | done (RED: view module missing; GREEN 26 in the window suite; seeded screenshot) | see L9 |
| T6 | S3 | inline | done (RED: asks module missing; GREEN 31 in the window suite; end to end 10/10 against the real window); verifier pending | see L10 |
| T7 | S1 | inline | pending | |

- T1 hub: map fields on events; a chat log per session; the state file `hub.json` with port and token.
- T2 mod: classification ported from narsil-check; start and end events for tool calls, turns, steps, hook checks and skills; chat entries.
- T3 window main and preload: hub client, beat, narrow IPC, screenshot mode.
- T4 the map in the page: board reducer, drawing and Narsil's pictures.
- T5 the layout: panels, chat, session selector.
- T6 permission and question cards with buttons.
- T7 README, licenses, credits.

Route evidence: the units depend on each other in order (hub contract, then the mod and the window), so no parallel writers; inline. Forecast well over 400 authored lines (the drawing and classification ports alone are about 1100), so `ask-on-risk` applies at publish. T1 (the token file) and T6 (answering permissions) name high-risk item 2: their own commits and one independent verifier.

## Log

- **L1** (2026-12-04) "Paso 4"
- **L2** (2026-12-04) Electron download, asked and answered: "Sí, descárgalo". Electron 45.6.1 installed in `app/node_modules` (the binary through `node node_modules/electron/install.js`, since npm left it out).
- **L3** (2026-12-04) Permissions in the window, asked and answered: "Mostrarlos con botones (Recomendado)".
- **L4** Map of narsil-check's map: `classify.ts` (tool and shell classification, needs the command text: it must run in the mod), `board.ts` (state, caps 80 and 16, expiry 1 h, 400 ms redraw), `hooks.ts` (events), `draw.ts` (a plain SVG string with SMIL, dark palette, no UI API), `narsil-art.ts` and `narsil-anim.ts` (PNG and animated WebP data URIs). Pure tests in `tests/map.test.tsx` port to `node:test`.
- **L5** T1:
  - Events keep only the board's fields, each checked and dropped when malformed: `tool`, `id`, `station` (one of the 10), `label`, `from`, `status`, `agentId`, `task`, `mark`, `uncounted`, `model`, `step`, `context`.
  - `POST/GET /sessions/<id>/chat` keeps `{ from: 'you' | 'claude', text, at }`, the newest 50, at most 100,000 characters each.
  - Once listening with a token, the hub writes `hub.json` (`{ port, token, pid }`, written to a temporary file then renamed) to `MASTERMIND_STATE_DIR`, by default `%LOCALAPPDATA%\narsil-mastermind`. It removes the file at exit only while the pid in it is its own. A hub that is killed leaves a stale file, which the window must check against `/health` and the token.
  - The tests now give each hub a temporary state folder.
  - Risk: item 2 (the token on disk, in the user's own folder).
- **L6** T2: `hooks/map/` brings narsil-check's `classify.ts`, `stations.ts` and `words.ts` (less the pane's toggle and tone) with lot-map's license, and `feed.ts`, the logic of narsil-check's `hooks.ts` and `board.ts` turned into board operations: `reset`, `begin`, `finish`, `background`, `settle`, `skill`, `clear-faults`, `agent-done`, `turn-end`. The mod sends them one at a time through a queue, so a quick tool's `finish` never arrives before its `begin`; at most 200 wait. `reset` goes once the first report has registered the session. Hooks added: `turn.step`, `classic.PreToolUse`, `prompt.submit`, `classic.UserPromptSubmit`, `classic.SessionStart`, `skill.prompt`, `session.compact`. The chat gets your main-loop messages (not task notifications) and Claude's answers (not interrupted ones). `toolLabel` is gone (the labels are `classify`'s). The six pure classification tests are ported. RED: written after the code, then run against the previous `register.tsx`: 10 fail. GREEN 42 pass, tsc clean. Untested: `skill.prompt`, `session.compact` and the hook-context notes, which are one call each into `feed.ts`. `claude plugin validate .` shows 4 type warnings in `hooks/hub.ts` (step 3, unchanged): its type set lacks `store.set` options and `timeoutMs`, which this build's types (tsc) have. Risk: none (read-only reports; every hook passes its event on unchanged).
- **L7** T3:
  - **Main process.** `app/hub-client.cjs` re-reads `hub.json` on every request and checks a new port and token pair with `/health` before sending the token. `app/bridge.cjs` gives the page six calls (`sessions`, `events`, `chat`, `asks`, `prompt`, `reply`), and each checks its input: session and ask ids, prompt text, and a reply that is exactly an allow, a deny with an optional reason, or text answers, never `updatedPermissions`.
  - **Window.** `app/main.cjs` answers IPC only from its own page. It blocks navigation and new windows, and beats every 3 s while the window is open. `app/preload.cjs` exposes `window.mastermind`, and the page moved to `app/renderer/`.
  - **Screenshot mode.** `MASTERMIND_SCREENSHOT=<png>` draws the window, saves it and quits, without a beat.
  - **Checks.** 10 tests pass (6 against a real hub). A smoke screenshot against a scratch hub showed "Sesiones: 0".
  - Risk: item 2 (the page's way to permission replies); the verifier covers it with T6.
- **L8** T4: `app/renderer/map/` holds narsil-check's `draw.ts`, `stations.ts` and `words.ts` compiled to JavaScript (tsc, comments and lot-map headers kept), `model.js` (`shortModel` alone, so the renderer carries none of the classification), `narsil.js` and `board.js`. Narsil's eight pictures are files in `app/renderer/narsil/` instead of data URIs, so a drawing stays far under `SVG_LIMIT`. `board.js` applies the mod's operations as narsil-check's board does (caps 80, 16 and 12, a 1 h expiry), timed by each event's `at`, and drops what makes no sense (an unknown station or status, a repeated id); `createBoards` keeps one board per session from the hub's events and starts over when the hub does. `app/package.json` is `type: module` so the tests import the page's modules; `main.cjs` sets `nativeTheme.themeSource = 'dark'`. Risk: none (a pure reducer and a drawing, no input reaches the engine).
- **L9** T5: the page (`index.html`, `styles.css`, `app.js`) lays out the concept: Files, Ideas and Concepto on the left; Brief, the map and the chat in the middle; Plan, Warnings and Next steps on the right; panels with cut corners and a glowing cyan to violet edge, Warnings in amber. Every second it reads the sessions, the new events, and the shown session's chat; it follows the hub's first session (the hub sorts by need) unless the person picks one in the selector. The map is redrawn at most every 400 ms when its board changes, and every 10 s anyway. The chat is drawn with `textContent`; the box queues a prompt through `prompt`; the microphone is disabled ("Voz: paso 7"). After the hub has been unreachable the boards start over, since a new hub numbers its events from 1. `view.js` holds the choices that need no DOM (which session, its label, whether the chat changed), with tests; a test pins that nothing a session sends becomes markup in the drawing (labels reach only `aria-label`; the model goes through `escapeXml`). A screenshot against a seeded scratch hub matches the concept's layout. Risk: none (the page only reads, and writes prompts through T3's checked call).
- **L10** T6: `asks.js` (the logic) and `cards.js` (the DOM) show a card for every ask a session waits on, from any session, oldest first, over the map. A permission card names the session and the tool, shows the whole summary (scrolling, never cut) and sends exactly `{decision:'allow'}` or `{decision:'deny', reason:'Denied from the Narsil Mastermind window.'}`. A question card shows each question's header, text and options (radio or checkboxes) and a written answer, and sends `{answers}` keyed by question text only once every question has one; a written answer replaces a single choice and joins a multiple one; the questions are rebuilt from text fields only. Each card counts down the session's 30 s and then says to answer in Claude. A card stays as drawn between reads, so a half-made choice survives; a reply is sent once and the buttons come back only if the hub refuses. Every text goes in with `textContent`. End to end (a scratch hub, the real Electron window, clicks through the DevTools protocol, replies read back from the hub): both cards appear; the page has no `require` or `process` and only the six calls; the token is not in the page; the summary is whole; Responder waits for every answer; Permitir, Responder and Denegar send exactly the replies above; a new ask gets its card and an answered or withdrawn one leaves. Risk: item 2 (the page answers permissions): one independent verifier with T1 and T3.
- Next: T7, then the verifier.
