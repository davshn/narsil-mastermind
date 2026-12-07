# narsil-moods

Objective: bring narsil-pet's whole Narsil to the window: her animated sprite at the map's core, acting out what the shown conversation does under narsil-pet's mood rules. Branch: `feat/narsil-moods`, its own pull request (#40, the levels, is merged). Delivery: `ask-on-risk`. Runners: `claude plugin test .`, `node --test --test-timeout=8000 hub/server.test.mjs`, `node --test --test-timeout=8000 app/test/*.test.mjs`.

## Specs

- **S1** The owner, verbatim: "deberias traer todo, y actuar de acuerdo a lo que hace la conversacion, con las reglas de narsil pet".
- **S2** The approved plan, in short: narsil-pet's mood rules in each session's mod (greeting at start, thinking at a turn's start, talking while the answer streams, each tool's own mood, asking for questions and permissions, scared when a tool fails, and the turn's end: celebrating, asking, running with background work, idle when stopped, failed), sent to the hub only when the mood changes; the hub keeps a valid `mood`; the window draws narsil-pet's sprite (aura, water, bubbles, drops, props, sway, stage motion, celebrations) over the map's core in a Shadow DOM, redrawn only when the mood, the stage or a celebration changes, for the session shown; narsil-pet's level and stage celebrations replace the plain banner; the six animated poses of the five stages in both themes come along, and the stills nothing uses go. Owner's choice: "en otro pr".
- **S3** XP follows narsil-pet too: a turn that ends with background work still running earns none.

Assumptions:
- Narsil's lines, headline and phone alerts stay in narsil-pet: they are not her drawing or her mood.
- With no session shown, she is idle at the stage the window knows.

## Tasks

| ID | Specs | Route | Status | Commit |
| --- | --- | --- | --- | --- |
| T1 | S1, S2, S3 | inline | done (RED 7 fail; GREEN mod 119) | see L2 |
| T2 | S2 | inline | done (RED 1 fail; GREEN hub 49) | see L2 |
| T3 | S1, S2 | inline | done (RED module missing; GREEN window 339) | see L3 |
| T4 | S1, S2 | inline | done (preview checked) | see L3 |

T1: mood rules in the mod and the XP rule. T2: `mood` in the hub. T3: the sprite and its art in the window. T4: drawing her over the core, README, checks.

## Log

- **L1** (2026-12-07) Owner: "deberias traer todo, y actuar de acuerdo a lo que hace la conversacion, con las reglas de narsil pet". Then, on the plan: "en otro pr, el 40 ya lo mergee".
- **L2** T1-T2: moods in `hooks/mood.ts`, followed in `hooks/register.tsx` (turn.step reads the chunks, tool.call acts out Claude's own calls only, classic.Stop counts background work), `mood` kept by the hub. The plain-session and first-report tests now expect `mood`; the step test mocks need { index, text } chunks.
- **L3** T3-T4: `tools/port-narsil-sprite.mjs` copies narsil-pet's 60 loops, writes `art.js` from its generated sizes and `sprite.js` from `hooks/sprite.ts` (types stripped, `:host` beside `:root`). The window draws her in a shadow root over the core (`pet.js` places her box), the map's core left empty (`drawMap(..., null)`). Checked in a local preview: dark, searching at stage 1 with the magnifier; light, stage 5 with the "¡ETAPA 5!" celebration. Not run in Electron.
