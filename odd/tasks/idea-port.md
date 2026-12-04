# idea-port

Objective: step 5 of the plan, narsil-idea's facilitator ported into the mod and its browser dashboard replaced by the window's panels. Branch: `feat/idea-port`. Delivery: `ask-on-risk`. Runners: `claude plugin test .` (mod), `node --test --test-timeout=8000 hub/server.test.mjs app/test/*.test.mjs` (hub and window), tsc on the mod, an Electron screenshot (`MASTERMIND_SCREENSHOT`) for the panels.

## Specs

- **S1** Plan step 5, verbatim: "5. Portar narsil-idea: sus herramientas y el registro docs/project/ pasan al mod, y la ventana reemplaza el panel del navegador."
- **S2** The goal's part, verbatim: "facilita proyectos con las acciones de narsil-idea (brief, ideas, plan, próximos pasos, imagen conceptual, panel)".
- **S3** The tools keep narsil-idea's behavior: `save_brief`, `save_plan`, `add_idea`, `set_idea_status`, `set_next_steps`, `attach_file`, `save_concept_image`, `get_project` (listed only while the mode is on) and `project_mode` (always listed); `/idea <name>`, `/idea`, `/idea imagen`, `/idea cerrar` with `forzar` and `sin enviar`; the facilitator prompt with its stages and the Gemini concept-image recipe; closing refuses without a plan and next steps and sends next steps, plan steps and open or chosen ideas to Anduril once each. The record stays `docs/project/project.json`, `PROJECT.md` and `concept.<ext>`.
- **S4** The window replaces the browser dashboard: Brief, Files, Ideas, Plan, Next steps and Concepto show the record of the shown session's folder, live; Warnings says what the project still needs to close.

Assumptions: the mod opens the window where the browser dashboard opened (on `/idea` and `project_mode` open), when it is not open and Electron is installed beside the mod; otherwise it says how to open it. The window's main process reads the record from the session's folder (the hub's `cwd`), never a path from the page. narsil-idea is GPL-3.0 by the same author (Davshn), who ports it here under MIT. Until step 10 uninstalls narsil-idea, both mods offer `/idea` and `project_mode`; the mod tolerates a refused command registration.

## Tasks

| ID | Specs | Route | Status | Commit |
| --- | --- | --- | --- | --- |
| T1 | S1, S2, S3 | inline | done (RED 17 fail, GREEN 59 pass, tsc clean, validate passed) | see L3 |
| T2 | S1, S4 | inline | done (RED: module and call missing; GREEN 50 pass in the window suite) | see L4 |
| T3 | S2, S4 | inline | pending | |
| T4 | S1 | inline | pending | |

- T1 mod: the record, its tools, `project_mode`, `/idea`, the facilitator prompt and closing to Anduril, in `hooks/idea/`; the mode in `$.state`; the window opened in place of the browser.
- T2 window main: a seventh call, `project(sessionId)`, that reads the record and the concept image of that session's folder.
- T3 the page: the six project panels and Warnings drawn from the record.
- T4 README, credits, the plan's step marked.

Route evidence: the window units depend on T1's record shape and T2's call, so no parallel writers; inline. Forecast about 1300 authored lines (the mod port alone about 800 with tests), so `ask-on-risk` applies at publish. T2 names high-risk item 2 (a new call across the page's sandbox that reads files): its own commit and one independent verifier.

## Log

- **L1** (2026-12-03) "Ya mergee, continúa con el paso 5"
- **L2** Map of narsil-idea (`E:\Proyectos\narsil-idea`, 6234ddc): `hooks/register.tsx` holds the tools (lines 176-268), `project_mode`, the serialized write queue, `/idea`, the facilitator prompt and Anduril closing; its dashboard (`dashboard/server.mjs`, `app.js`) serves `project.json` and the concept image from `docs/project/` and polls the record's mtime. The mastermind mod already passes `$` to helpers (`hooks/hub.ts`), so the port can live in its own modules.
- **L3** T1:
  - `hooks/idea/record.ts` holds the pure rules (record shape, `PROJECT.md`, what closing sends, the facilitator prompt); `hooks/idea/register.ts` the tools, `project_mode`, `/idea` and the write queue; the mode lives in `$.state` (`narsil-mastermind.idea`, contract in `types/index.d.ts`).
  - The engine takes one unmatched `session.start` per mod and reads `atom`'s plugin and key as literals: the facilitator's start runs inside the mod's own hook (`startIdea`), guarded so a failure leaves the session as it was.
  - Where narsil-idea opened its browser, `/idea` and `project_mode` open the window when the hub says it is closed and Electron is beside the mod (`app/node_modules/electron`), detached through PowerShell as the hub is; otherwise they say how to open it.
  - A refused `/idea` registration (narsil-idea installed) leaves `project_mode` and the session working.
  - Fixed in the port: `set_idea_status` checked the status with `in`, so `toString` passed; it now checks own keys.
  - Ported tests: 17 in `hooks/idea.test.tsx`; a refusal reaches `$.tool.call` as `{ isError, text }`.
  - Risk: none (new tools and a command; the window starts as the hub does; the shared `session.start` change is guarded).
  - Native assessment (c55ca9e against 6c124e5): medium, `under_budget`; no review, the boundary stays at 6c124e5.
- **L4** T2:
  - `app/project.cjs` reads `<cwd>/docs/project/project.json` (at most 1 MB) and answers only the panels' fields, each checked: name, updatedAt, brief, plan, ideas (text, status, `isSent` from `sentToAnduril`), next steps, files, concept (prompt, `src`). Ideas with an unknown status are dropped; texts are cut to 2000 characters and lists to 200.
  - The concept image is read only when the record's path resolves inside `docs/project/`, both as written and after following links (realpath), with a png, jpg or webp extension and at most 10 MB; it goes to the page as a data URL (the page's CSP allows `data:` images) and is read again only when its file changes.
  - A record being written or too large answers null, so the page keeps what it showed; a folder without one answers `{ project: null }`.
  - `bridge.project(sessionId)` takes no path from the page: the folder is the `cwd` the hub knows for that session. The preload exposes it as the seventh call.
  - Risk: item 2 (a new call across the page's sandbox that reads files of the session's folder): own commit, independent verifier.
- **L5** T2 verified by an independent verifier (ac53323 against c55ca9e): no blockers; S1 and S4 pass for T2's part (the panels are T3). It probed traversal, Windows path forms (`\\?\`, UNC, drive-relative, streams, trailing dots and spaces), junctions, hostile JSON shapes, sizes and the bridge's ids and hub replies; window suite 57/57, hub 34/34. Advisories taken in one correction:
  - `docs/project` or `project.json` that really lies outside the folder (a link) now holds no project (`{ project: null }`); before, a junction `docs/project` made the window read another folder's record.
  - A folder that is a network share (UNC) or, on Windows, has no drive is refused, so the main process never reaches a share's server with the user's credentials.
  - `project(sessionId)` checks the id is text before asking the hub.
  - The page names the picture it holds (`known`, at most 100 characters); a picture unchanged since is not sent again (`src` left out), so a 10 MB image does not cross over every second.
  - Not taken: a case-insensitive textual check (a false negative only, the mod always writes `docs/project/concept.<ext>`); the time-of-check gap between realpath and read (needs local write access to the folder).
  - The verifier's probes are regression tests in `app/test/project.test.mjs` and `bridge.test.mjs`; 9 of them fail against ac53323 and pass now (window suite 62/62).
