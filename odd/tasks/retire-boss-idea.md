# retire-boss-idea

Objective: step 10 of the plan, retiring narsil-boss and narsil-idea. Branch: `feat/retire-boss-idea`. Delivery: `ask-on-risk`. Runners: `claude plugin test .` (mod), `node --test --test-timeout=8000 app/test/*.test.mjs` (window) and `node --test --test-timeout=8000 hub/server.test.mjs` (hub), unchanged and rerun.

## Specs

- **S1** Plan step 10, verbatim: "10. Retirar narsil-boss y narsil-idea: migrar las decisiones y las plantillas, y después desinstalar los dos mods."
- **S2** The decisions move: narsil-boss's `decisiones/2026-11.md` and `decisiones/2026-12.md` are copied verbatim to `docs/decisions/`, and the orchestrator's rules point there.
- **S3** The templates (the brief and the report format) and the rules already live in `hooks/boss/rules.ts` since step 5. Only what says where they live changes: the rules no longer send anyone to narsil-boss.
- **S4** Uninstalling the two mods changes the owner's Claude Code setup, so it waits for the owner's explicit yes.

Assumptions:
- narsil-boss is a folder the orchestrator conversation ran in, not a plugin. Retiring it means it is no longer where the rules or decisions live; what happens to its folder and repository is the owner's call.
- narsil-idea runs as a dev mod of this session. Uninstalling it leaves `/idea` and `project_mode` to narsil-mastermind alone, which must then be installed as a plugin.

## Tasks

| ID | Specs | Route | Status | Commit |
| --- | --- | --- | --- | --- |
| T1 | S2, S3 | inline | done (RED boss.test expects; GREEN mod 79) | see L3 |
| T2 | S4 | inline | done (see L4) | see L4 |

## Log

- **L1** 2026-12-04, the owner: "Listo sigamos" (step 10, after merging PR #9).
- **L2** Discovery: narsil-boss holds `CLAUDE.md`, `plantillas/` and `decisiones/`; the rules and templates were carried to `hooks/boss/rules.ts` at 390bf38 in step 5. narsil-idea is loaded from this session's dev-mods folder. narsil-mastermind is not installed as a plugin.
- **L3** T1: decisions copied; `rules.ts`, `register.ts`, `register.tsx` and `boss.test.tsx` point at `docs/decisions/` and say "the orchestrator" instead of narsil-boss. RED: the new expects failed against the old text. GREEN: mod tests 79, tsc clean. A decision line records the retirement; the README drops the "until step 10" notes. Commit 70c6652.
- **L4** 2026-12-04, the owner: "Además archiva boss". Done: narsil-mastermind installed at user scope from the local marketplace `narsil-mastermind` (folder `E:\Proyectos\narsil-mastermind`); the narsil-idea dev mod removed from this session's dev-mods folder (its source stays in `E:\Proyectos\narsil-idea`); `davshn/narsil-boss` archived on GitHub (`isArchived: true`). The narsil-boss folder stays on disk.
