# orchestrator

Objective: step 6 of the plan, narsil-boss's orchestrator rules delivered by the mod and the Warnings panel fed by real orchestration data. Branch: `feat/orchestrator`. Delivery: `ask-on-risk`. Runners: `claude plugin test .` (mod), `node --test --test-timeout=8000 hub/server.test.mjs app/test/*.test.mjs` (hub and window), tsc on the mod, an end to end against the real window for the panels.

## Specs

- **S1** Plan step 6, verbatim: "6. Orquestadora con las reglas de boss: recibe las reglas por prompt.compose con las plantillas de brief y reporte, abre las sesiones de proyecto y alimenta Warnings (freno de gasto, sesiones bloqueadas, CI, rama atrasada)."
- **S2** The goal's part, verbatim: "orquesta con las reglas de narsil-boss (sesiones por proyecto, acuerdo de trabajo, reportes, freno de gasto, pausar y retomar, decisiones, Anduril)".
- **S3** The constraint, verbatim: "Las reglas de narsil-boss se mantienen tal cual, incluidas las ya decididas: abrir sesiones sin pedir permiso, aprobar siempre la revisión de gentle-ai, nunca push, PR ni merge sin mí."
- **S4** The idea, verbatim: "Warnings con contenido real: freno de gasto al 80 %, sesiones bloqueadas esperando una decisión, CI fallido y rama atrasada."
- **S5** The owner's choice for which conversation is the orchestrator: "Modo con comando (Recomendado)": "Como /idea: /orquestar (y una herramienta orchestrator_mode para pedirlo con palabras o por voz) activa el modo en la sesión que sea; se guarda en $.state, sobrevive a recargas, y el hub y la ventana saben cuál es la orquestadora."

Assumptions:
- narsil-boss (`E:\Proyectos\narsil-boss`, 390bf38) is Markdown only: `CLAUDE.md` holds the rules, `plantillas/` the brief and the report, `decisiones/` the owner's decisions. The mod carries the rules and both templates word for word, changing only where they say how they are delivered: the templates are in the prompt instead of `plantillas/`, and changes to the rules go through narsil-mastermind. `decisiones/` stays in narsil-boss until step 10 migrates it.
- The engine has no call to start a session: the orchestrator starts project sessions with the app's own tools, as boss does today ("abre las sesiones de proyecto" is the rules' procedure).
- The working agreement keeps one source, the mod: a session whose first prompt is a brief (`# Brief:`) gets the working agreement and the report format in its system prompt, so the brief points to it instead of to narsil-boss's `CLAUDE.md`.
- The plan's limits come from the engine (`$.session.usage().rateLimits`, `five_hour` and `seven_day`); the orchestrator reads them with a `plan_usage` tool, and every session reports them to the hub.
- Blocked: a session waiting on a permission or a question (the hub's `waiting`), or whose last report says `STATUS: needs-decision` or `STATUS: blocked`.
- CI and branch: each session's mod reads its own repository (`gh pr view` for the branch's pull request and checks; `git ls-remote` for the default branch, compared with `HEAD`), at most every two minutes, without fetching or changing anything.

## Tasks

| ID | Specs | Route | Status | Commit |
| --- | --- | --- | --- | --- |
| T1 | S1, S2, S3, S5 | inline | done (RED 10 fail, GREEN 68 pass, tsc clean, validate passed) | see L4 |
| T2 | S1, S4 | inline | done (RED hub 4 fail, mod 3 fail; GREEN hub 38, mod 79; tsc clean) | see L5 |
| T3 | S1, S4 | inline | done (RED 3 fail; GREEN window 70; end to end 10/10 against the real window; seeded screenshot) | see L6 |
| T4 | S1 | inline | done (structural readback; every suite green) | see L7 |

- T1 mod: the orchestrator mode (`/orquestar`, `orchestrator_mode`, `$.state`), the rules and templates by `prompt.compose`, the working agreement for project sessions, `plan_usage`.
- T2 mod and hub: each session reports its role, the plan's limits, its last report's status, its pull request's checks and how far its branch is behind; the hub keeps them, each checked.
- T3 window: Warnings shows the spending brake, blocked sessions, failing CI and branches behind, beside the project's own warnings; the orchestrator is marked in the selector.
- T4 README.

Route evidence: T2's fields feed T3, and T1 and T2 both change `hooks/register.tsx`, so no parallel writers; inline. Forecast about 1400 authored lines, so `ask-on-risk` applies at publish.

## Log

- **L1** (2026-12-04) "Ya mergee, continúa con el paso 6"
- **L2** Map of narsil-boss: no code, manifest or tests; `CLAUDE.md` (86 lines: Role, This repository, the owner's working agreement in nine rules, Starting work, Usage pauses and resuming, Reports and decisions, Anduril), `plantillas/brief.md`, `plantillas/reporte.md`, `decisiones/2026-11.md` and `2026-12.md`. The spending brake, blocked sessions, CI and branch behind are prose only: the Warnings feed is new code. The engine gives `rateLimits` (`five_hour`, `seven_day`, `percentUsed`, `resetsAt`) through `$.session.usage()` and `session.measure`, and `$.session.repo()`; no call starts a session. The mod already holds one unmatched `prompt.compose` (the facilitator's), so both sections go through one hook.
- **L3** (2026-12-04) The owner chose "Modo con comando (Recomendado)" (S5).
- **L4** T1:
  - `hooks/boss/rules.ts` carries narsil-boss's `CLAUDE.md` and both templates word for word. What changed is only how they are delivered: the file table names the templates below and `decisiones/` by its full path; "This repository" became "Changing narsil-boss" (the rules live in `hooks/boss/rules.ts`); the working agreement reaches sessions from the mod, so the brief's "Working agreement" and "How to report" point to the system prompt instead of `CLAUDE.md` and `plantillas/reporte.md`; step 2 of starting work says the brief starts with `# Brief:`; the spending brake names `plan_usage`.
  - `hooks/boss/register.ts`: `/orquestar` (and `salir`) and `orchestrator_mode` keep the mode in `$.state` (`narsil-mastermind.boss`, `boss-1`); while it is on, the system prompt carries the rules and templates and `plan_usage` answers the plan's limits and whether the brake applies (refused outside the mode). A user prompt starting with `# Brief:` makes the session a project session, which gets the working agreement and the report format (not in the orchestrator).
  - The engine takes one unmatched `prompt.compose` per mod: the facilitator's moved into the mod's own hook beside the orchestrator's, each guarded; a test pins both sections together.
  - The engine answers `$.tool.register` with `{ tool }` only, so `plan_usage` stays listed after the mode closes and refuses there, as the facilitator's tools do.
  - RED: 10 fail against the base code (9 new tests and the facilitator test that now also lists `orchestrator_mode`); GREEN: 68 pass.
  - Risk: none (new command, tools and sections; the shared `prompt.compose` change is pinned by a test).
  - Native assessment (e91db3e against a4af8a8): medium, `under_budget`; no review, the boundary stays at a4af8a8.
- **L5** T2:
  - Each session's report adds, when known: `role: 'orchestrator'`; `limits` (the plan's `rateLimits`, account-wide, so any session's reading serves); `report`, the status a turn's answer starts with in its first 400 characters (`STATUS: …`), cleared by the next message; `ci` (`{ pr, failing, pending }` of the branch's open pull request, from `gh pr view`); `branch` (`{ name, base, behind }`, from `git rev-parse`, `git ls-remote --symref origin HEAD` and `git rev-list --count`; `behind: null` when the default branch is at a commit never fetched here). The repository is read only in a repository, off the beat, at most every two minutes, and never fetched or changed.
  - The hub keeps each field only in its shape (`hub/registry.mjs`, `SESSION_FIELDS`): a malformed one is dropped and the session kept, at most five limits and ten failing check names.
  - `$.clock.now()` resolves a promise: the first version subtracted it unawaited, so the two-minute limit never held; the test caught it.
  - RED: hub 4 fail, mod 3 fail (the parsers in `hooks/boss/repo.ts` were written with their tests); a plain session's report is pinned to its four earlier fields.
  - Risk: none (optional fields the hub checks; the commands are read-only and run in the session's own folder, which Claude Code already runs git in).
  - Native assessment (0c6df2e against a4af8a8): medium, `under_budget`; no review.
- **L6** T3:
  - `app/renderer/warnings.js` turns the hub's sessions into Warnings' lines, most urgent first: the spending brake for each plan limit at or past 80 % (from the newest reading, with when it resets), a session waiting on a permission or question, a decision (`needs-decision`) or a block, a pull request's failing checks (pending ones alone say nothing), and a branch behind its default branch (by a count, or "no tiene lo último" when the commits were never fetched).
  - Warnings shows them after what the shown project needs, with or without a project, and glows when they change; the record's "no news" still redraws them, keeping the picture drawn. The selector marks the orchestrator ("boss · orquestadora · trabajando").
  - End to end against the real window (scratch hub): 10/10, including a fixed check and an answered decision leaving Warnings within seconds. Panels 11/11 and cards 10/10 still pass. A seeded screenshot shows the four kinds of warning fitting the panel.
  - Risk: none (drawing only, every text as text).
  - Native assessment (4d34c7a against a4af8a8): medium, `under_budget`; no review.
- **L7** T4: the README is at the sixth step; an Orchestrator section (`/orquestar`, `orchestrator_mode`, the rules and templates, `plan_usage`, project sessions by their brief, `decisiones/` until step 10); the mod's report fields for Warnings; the hub's `POST /sessions` fields; Warnings and the selector in the window; credits for narsil-boss. `docs/project/` is left alone, as in step 5: it is this repository's record, written only through the tools. Final run: mod 79/79, hub 38/38, window 70/70, tsc clean, validate passed. Not verified: a live Claude Code session running `/orquestar` and starting project sessions; the Engram mirror stays pending (Engram does not know this project).
