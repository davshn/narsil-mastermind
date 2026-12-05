# Window panels: Ideas and Brief left, live Plan and Warnings right

Objective: reshape the window's panels and give Plan and Warnings live content. Branch `feat/window-panels`.
Delivery: one PR, one commit per unit, opened by Claude at the end (owner approved push and PR). Test runner: `node --test --test-timeout=8000 app/test/*.test.mjs`, `node --test hub/*.test.mjs`, `claude plugin test .`.

## Specs

- S1 Layout. "vamos a eliminar files, y concepto no los veo muy utiles, vamos a pasar el brief a ese lado izquierdo, asi que al lado izquierdo va a quedar ideas y brief, al lado derecho vamos a eliminar los next steps tampoco son muy utiles, vamos a dejar el plan, y warnings, en el centro ya que no vamos a tener brief aca vamos a subir el mapa mental para darle mas espacio al chat". The record and `/idea` mode keep files, concept and next steps; only the window stops showing them, and the "missing to close" warning goes with Next steps.
- S2 Ideas. "en ideas estara el listado de tareas que vamos a trabajar, como esta ahora, y me vas a dejar las ideas que se te van ocurriendo". Ideas keeps showing the record's ideas, as now.
- S3 Plan. "en plan me vas a mostrar el listado de tareas que este haciendo la conversacion en esta charla y su estado, ese listado de (actualizamdo main, generando tests, etc) y si esta siendo ejecutado por la conversacion principal, una conversacion sacada de esta o un subagente". Source: the session's `mcp__ccd_turn__update_plan` calls (items / advance / done / start), each step with its status and its runner: main conversation, a session started from it (the item's `session`, or a `start_session` call while the step runs), or a subagent (an `Agent` call while the step runs).
- S4 Warnings, Claude's notes. "los inconvenientes o cosas a revisar que veas en la tarea que estas haciendo". A mod tool `set_warnings` (always listed) replaces the session's list; the working agreement tells every session to keep it current. The existing warnings (spend brake, waiting, CI, branch behind) stay.
- S5 Warnings, vulnerabilities. "todas las vulnerabilidades del repositorio como las busca narsil-check" and "importa todo el modulo de vulnerabilidades de una vez": port narsil-check's OSV.dev audit with every ecosystem it reads, into the window's main process, for the shown session's folder.

## Tasks

- T1 S5 port narsil-check's audit core and every ecosystem's lockfile reader to `app/vulns/` with tests. Route: delegated (parallel unit, disjoint surface, several files). Status: done; extended inline to audit manifests in subfolders.
- T2 S1 S2 layout. Route: inline. Status: done.
- T3 S3 live Plan: mod reads update_plan, reports steps with the session, hub field, panel. Route: inline. Status: done.
- T4 S4 set_warnings tool, hub field, panel, a warnings section in every system prompt. Route: inline. Status: done.
- T5 S5 wire the audit into the window: watch, bridge call, Warnings panel. Route: inline after T1. Status: done.
- T6 check in the window, README, push, PR. Route: inline. Status: done (PR #32).

## Log

- L1 (2026-12-05) "vamos a hacer un cambio grande en la interfaz del mod, vamos a eliminar files, y concepto no los veo muy utiles, vamos a pasar el brief a ese lado izquierdo, asi que al lado izquierdo va a quedar ideas y brief, al lado derecho vamos a eliminar los next steps tampoco son muy utiles, vamos a dejar el plan, y warnings, en el centro ya que no vamos a tener brief aca vamos a subir el mapa mental para darle mas espacio al chat, en ideas estara el listado de tareas que vamos a trabajar, como esta ahora, y me vas a dejar las ideas que se te van ocurriendo y en plan me vas a mostrar el listado de tareas que este haciendo la conversacion en esta charla y su estado, ese listado de (actualizamdo main, generando tests, etc)  y si esta siendo ejecutado por la conversacion principal, una conversacion sacada de esta o un subagente, y en la seccion de warnings me vas a poner todas las vulnerabilidades del repositorio como las busca narsil-check y los inconvenientes o cosas a revisar que veas en la tarea que estas haciendo"
- L2 (2026-12-05) Plan approved: "si adelante pero importa todo el modulo de vulnerabilidades de una vez (ya voy a dormir asi que al terminar crea el pr y apaga el pc)". Push and PR approved; shut the PC down at the end.
- L3 (2026-12-05) T1 port: 10 ecosystems, 41 tests; Gradle wrapper left out (no OSV ecosystem, narsil-check skips it too). narsil-check audits the root only; this repo keeps package.json in app/, so the audit also reads folders below the root that git lists with a manifest, skipping node_modules, vendor and fixtures. Live: this repo 13 packages clean; portfolio-v3 731 packages, cross-spawn 7.0.6 critical and high.
- L4 (2026-12-05) Plan and Claude's warnings travel in the session report (hub fields steps and notes), no new route. The mod's report reads a module copy of the list, as awaiting the state delayed reports and broke timing tests. panels.js was written before its tests (no RED observed for that file); the mod, hub, audit-in-subfolders and watch tests were RED first.
- L5 (2026-12-05) Found in the window check: a new session whose record read answered null drew nothing, Plan and Warnings included; it now draws them with no record until the record reads. Checks: app 283 pass, hub 44 pass, mod 95 pass, plugin validate passes (its 4 type warnings are in hub.ts and window.ts, untouched). Not verified: a real conversation sending update_plan and set_warnings (the mod loads in conversations opened after the merge).
