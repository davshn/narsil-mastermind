# narsil-hq-loops

Objective: much better animations for Narsil in the window, made from new Flow videos with none of narsil-pet's size limits, from the first stages up, as far as Flow's credits reach. Branch: `feat/narsil-hq-loops-2` (stages 1 and 2 came in `feat/narsil-hq-loops`). Delivery: `ask-on-risk`. Runners: `node --test --test-timeout=8000 app/test/*.test.mjs`, `claude plugin test .`.

## Specs

- **S1** The owner, verbatim: "ya mergee, ahora quiero mejorar las animaciones, ya que aca no tenemos las limitaciones de tamano que si teniamos en narsil pet, quiero que mejores en gran medida las animaciones de narsil, usa flow para hacerlo, empieza con los primeros niveles y haz hasta donde alcancen los creditos, cuando estos se acaben esperamos el reset de creditos".
- **S2** The model, the owner's choice after a side-by-side test: "Veo 3.1 Lite" (720p, 8 s, 10 credits a video), her picture as the first and last frame.
- **S3** The loops live in `assets/narsil/etapa<n>/<pose>-<theme>.webp`; `tools/port-narsil-sprite.mjs` prefers them to narsil-pet's and reads every loop's size from its WebP header.
- **S4** The owner, verbatim (2026-12-30): "crea las animaciones que faltan con flow, ya tenemos creditos". The approved split of the 250 credits: the 5 redos in L5, stage 3 whole, stage 4 dark, and 2 videos in reserve.

Assumptions:
- 280 px at 20 frames a second and quality 70 keeps each loop near 1 MB; the window shows her about 100 px tall.
- A stage is done when its 12 loops (6 poses, 2 themes) are in.

## Tasks

| ID | Specs | Route | Status | Commit |
| --- | --- | --- | --- | --- |
| T1 | S1, S3 | inline | done (window 343) | 6738425 |
| T2 | S1, S2 | inline | done (12 loops) | 6738425 |
| T3 | S1, S2 | inline | done (12 loops) | 6300b98 |
| T4 | S1, S2, S4 | inline | done (5 redos, 12 loops of stage 3, 6 dark of stage 4) | this commit |
| T5 | S1, S2 | inline | waiting for credits (reset 2027-01-27): stage 4 light, stage 5 | |

T1: `tools/narsil-loop.mjs` (prompts, frame, encode) and the port's own-loop preference. T2: stage 1. T3: stage 2. T4: the redos in L5, then stage 3 and stage 4 dark. T5: stage 4 light and stage 5 (18 videos).

## Log

- **L1** (2026-12-07) Owner: "ya mergee, ahora quiero mejorar las animaciones, ya que aca no tenemos las limitaciones de tamano que si teniamos en narsil pet, quiero que mejores en gran medida las animaciones de narsil, usa flow para hacerlo, empieza con los primeros niveles y haz hasta donde alcancen los creditos, cuando estos se acaben esperamos el reset de creditos". First choice "360p, 6 s" (Omni 1.2 Flash); after a test of both, "Veo 3.1 Lite".
- **L2** Flow had 244 credits (reset 27 Dec). Tests: Omni hola-oscuro (6 credits) barely moved; Veo 3.1 Lite (10) winked, waved and dove, from the prompt's "sinks back", now "she never dives". narsil-pet's original videos were gone, so all are new. Sources from narsil-pet's `tools/anim-sources.ps1 -Out ~/Downloads/narsil-anim-hq`; videos kept in `~/Downloads/narsil-anim-hq/videos/etapa<n>/`, matched to their pose by first frame. Despill tinted her blue: the edge now only caps green at red or blue where she is partly see-through.
- **L3** Stage 1: 12 Lite videos (the dark hola is the test one, which dives). Stage 2: 12 more, leaving 4 credits. Generated through a page script that picks each source as first and last frame and types the prompt; downloaded at 720p.
- **L4** Cropping each loop to the union of its motion made her smaller in the poses with jumps and splashes (stray bubbles and drops widened the box). Every loop now shares one frame from her first frame (`frameFor`: 15 % room above, 6 % below, 0.9 of her height wide); what moves past it is cut. About 1 MB a loop at 280 px, 20 fps, q70.
- **L5** To redo after the credit reset, before stages 3 to 5: stage 1 dark hola (dives under the water), stage 2 light hola (a human hand waves), stage 2 dark terminado (a water line across the whole frame); stage 2 light terminado and error grow wing-like fins.
- **L6** (2026-12-30) Owner: "crea las animaciones que faltan con flow, ya tenemos creditos"; the plan in S4 approved with "Sí, adelante". Flow had 250 credits (reset 27 Jan), 10 a video as before; 41 videos were missing (410 credits).
- **L7** The old prompts asked her to wave a fin "like a hand" and to clap, the likely cause of the human arm and the wings in L5. `promptFor(pose, stage)` now moves only the fins at her ears, says she has no arms, hands or wings (stage 5 has two armored arms), keeps the splash in place and names the gear of each stage. RED then GREEN in `app/test/narsil-loop.test.mjs`.
- **L8** narsil-pet is archived and no longer in `E:\Proyectos`: its sources came from a shallow clone of davshn/narsil-pet. New uploads in Flow's project "Dec 07 - 11:21" are named `e3-*` and `e4-*-oscuro`.
- **L9** What Flow did with each prompt, seen on sheets of each video keyed over the window's backgrounds: a body asked to sway dropped its tail under the water and flipped through a dissolve; "flinches and shivers" blurred her; "the spots glow" left a yellow halo the key cannot take; "fins flutter quickly" and "fins drift" grew wings. The prompts now move only head, neck, crest and the fins at her ears, in one continuous shot.
- **L10** narsil-pet's sources leave white holes between her coils and her gear (its key keeps any under 1/600 of the picture). The 16 sources still to animate were cleaned in those places only and uploaded as `c<stage>-<pose>-<theme>`; the copies are in `~/Downloads/narsil-anim-hq/upload4`. The first three of stage 3 (both holas, dark error) used the uncleaned `e3-*`.
- **L11** `encode` takes `--from` and `--to`: only that span, played there and back, through the loop point when it starts later than it ends. Used, in seconds, for stage 1 dark hola (from 4.1), stage 2 light hola (from 5.5) and light error (to 2.9), stage 3 dark parada (from 5.4) and light terminado (from 4.8), and stage 4 dark necesita (from 6.8 to 1.0).
- **L12** The 250 credits are spent: 25 videos, two of them discarded (stage 3 dark trabajando, first two tries); one more failed and was refunded. For T5, in January: run `prompts` again, clean the sources as in L10, and redo stage 4 dark necesita if a credit is left, since its span is the shortest.
- **L13** Checked: app tests 663 pass, hub 91, plugin 219; every loop of stages 1 to 4 looked at in both themes, drawn by the window's own `sprite.js` on a page served from the renderer folder. Not opened in the Electron window itself.
