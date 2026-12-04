# mod-bridge

Objective: step 3 of the plan, the mod in every session that reports to the hub and applies its replies. Branch: `feat/mod`. Delivery: `ask-on-risk`. Runners: `claude plugin test .` (mod), `node --test --test-timeout=8000 hub/server.test.mjs` (hub).

## Specs

- **S1** Plan step 3, verbatim: "Mod en cada sesión: reporta al hub el estado, las llamadas a herramientas para el mapa, los permisos y las preguntas; recibe del hub las decisiones de tool.check, las respuestas a AskUserQuestion y los prompts dictados."
- **S2** The mod starts the hub when it is not up, detached so it outlives the session (as narsil-pet does), with a token kept once in `$.store` and shared by every session.
- **S3** The mod reports its session (`POST /sessions`) with status `working`, `waiting`, `done`, `error` or `idle`, from `turn.start`, `turn.complete` (subagents' ignored) and its own open asks, plus a heartbeat.
- **S4** Every tool call becomes a work-map event (`POST /sessions/<id>/events`) with the tool name and a short label, never contents.
- **S5** Permissions: the person's decision, verbatim: "Si la 1", option 1 being: "Si la ventana está abierta, espera tu respuesta por voz hasta 30 s y después muestra el aviso nativo para que hagas clic. Sin ventana, muestra el aviso nativo de inmediato." Applied at `classic.PermissionRequest` (not `tool.check`, which fires before the mode settles an ask). A hub that fails or times out falls back to the native prompt.
- **S6** Questions (AskUserQuestion), with the same rule as S5, answered at `tool.call` with `{ result }`.
- **S7** Dictated prompts: the hub keeps a queue per session, and the mod submits them with `$.prompt.submit({ asUser: true })`.
- **S8** The hub knows whether a window is open: the window beats, and the mod asks the hub before waiting (needed by S5 and S6).

Assumption: the native prompt is not visible while the mod waits (`classic.PermissionRequest` fires when it is about to show); to be checked in a real session.

## Tasks

| ID | Specs | Route | Status | Commit |
| --- | --- | --- | --- | --- |
| T1 | S7, S8 | inline | done (RED 3 fail, GREEN 28 pass) | 4993317 |
| T2 | S2, S3 | inline | done (GREEN 7 pass, tsc clean) | see L6 |
| T3 | S4 | inline | done (RED 2 fail, GREEN 10 pass, tsc clean) | see L7 |
| T4 | S5 | inline | done (RED 5 fail, GREEN 17 pass, tsc clean); verifier pending with T5 | see L8 |
| T5 | S6 | inline | done (RED 2 fail, GREEN 22 pass, tsc clean); verifier pending with T4 | see L9 |
| T6 | S7, README | inline | done (RED 3 fail, GREEN 25 pass, tsc clean) | see L10 |

Route evidence: one person-facing behavior per unit, each under ~150 lines; no Writer trigger (no parallel units, no context backstop). T4 and T5 name high-risk item 2 (they apply permission decisions): their own commit and an independent verifier.

## Log

- **L1** (2026-12-04) "Vamos con el paso 3"
- **L2** (2026-12-04) Decision on waiting for voice: "Si la 1".
- **L3** API map: `classic.PermissionRequest` answers `{ decision: { behavior: 'allow' | 'deny', message? } }` (types `claude-code.d.ts:10868`); AskUserQuestion answers at `tool.call` with `{ result: { questions, answers } }`; `$.process.spawn` cannot detach, so the hub starts through PowerShell `Start-Process` from `$.process.run` (narsil-pet `hooks/register.tsx:191-220`); session id from `CLAUDE_CODE_HOST_SESSION_ID`.
- **L4** Engram mirror pending: Engram does not know the project narsil-mastermind yet and resolves to ada-jarvis-public (its process folder), where the first copy landed (observation 448). This file is the source.
- **L5** S3 rewritten: a test cannot raise `session.state` (only the engine does), so the status comes from `turn.start`, `turn.complete` and the mod's own asks, as narsil-pet does.
- **L6** T2: `hooks/hub.ts` (token, fetch, start through `Start-Process`) and `hooks/register.tsx` (status from turns, 5 s beat, `/mastermind`). The token-race path (`ifVersion: 0` refused) is untested: the test kit resolves `ifVersion` itself and never hands it to a stub. Risk: none (no permission is applied yet; the token is local and only created).
- **L7** T3: `tool.call` posts `{ kind: 'tool', tool, label }` without waiting; `hooks/label.ts` takes the label only from a path's last name, the `description` of Bash or Agent, or a URL's host (MCP tools: none), cut to 80 characters. Risk: none (read-only report; the call itself goes through `next(e)` unchanged, pinned by a test).
- **L8** T4: `classic.PermissionRequest` runs `askByVoice`: `GET /window`; if open, `POST /asks`, one `GET /asks/<id>?wait=30000`, then `DELETE /asks/<id>` always. Only a literal `allow` or `deny` decides (deny without a reason gets "Denied by voice in Narsil Mastermind."); anything else, a closed window or a hub down goes to `next(e)`, the native prompt. The status is `waiting` while the ask is open. Risk: item 2 (it applies permission decisions): own commit; one independent verifier covers T4 and T5 together.
- **L9** T5: the `tool.call` hook, after the map event, sends AskUserQuestion through `askByVoice` (`{ kind: 'question', questions }`) and answers `{ result: { questions, answers } }` only when the answers cover every question asked, each with text, and nothing else; otherwise `next(e)`, the engine's dialog. Risk: item 2 (answers on the person's behalf): own commit, verifier shared with T4.
- **L10** T6: each 5 s beat reports, then, only while no turn runs and no earlier batch is still being submitted, drains `GET /sessions/<id>/prompts` and submits each text in order with `$.prompt.submit({ text, asUser: true })`; entries without text are skipped. Prompts taken but not yet submitted when the session ends are lost (accepted). README: install line, a section on the mod. `claude plugin validate .` warns "gating hook without .catch" on `tool.call` and `classic.PermissionRequest`: a throw there skips the hook, which is the native prompt or dialog, never an allow; left as is. Risk: none (prompts are the person's own dictation, queued only through the token-guarded hub).
- **L11** Independent verifier on T4 and T5: S5 PASS, S6 PASS (no path gives `allow` but a literal hub `allow`; 22 mod and 28 hub tests observed). Fixed in one batch (RED 4 fail, GREEN 29 pass, tsc clean, hub 28 pass):
  - F1: a command over 2000 characters was cut silently, so a spoken yes approved what nobody heard. Now the summary is the whole input (a shell command bare only when nothing else in its input changes what it does) and is `undefined` when it does not fit; then the native prompt decides.
  - F2: AskUserQuestion's own `PermissionRequest`, if the engine raises one, goes native at once.
  - F3: `openAsks` is clamped at 0.
- Follow-ups left (low, from the verifier):
  - F4: the mod does not check it talks to the real hub; same-user code could pose as it.
  - F5: a pending ask whose `DELETE` is lost stays in the hub (it only forgets answered ones).
  - F6: a hung hub delays the native prompt by up to about 10 s more.
  - Not checked in a real session: whether the native prompt stays hidden during the wait, and whether F2 fires at all.
- **L12** Recheck of F1-F3 by the same verifier: all FIXED (`hooks/label.ts:34-41`, `hooks/register.tsx:77`, `:190-191`), 29 mod tests pass, no new severe finding.
- Next: push `feat/mod` and open the PR, with the person's go-ahead.
