# narsil-hq-loops

Objective: much better animations for Narsil in the window, made from new Flow videos with none of narsil-pet's size limits, from the first stages up, as far as Flow's credits reach. Branch: `feat/narsil-hq-loops`. Delivery: `ask-on-risk`. Runners: `node --test --test-timeout=8000 app/test/*.test.mjs`, `claude plugin test .`.

## Specs

- **S1** The owner, verbatim: "ya mergee, ahora quiero mejorar las animaciones, ya que aca no tenemos las limitaciones de tamano que si teniamos en narsil pet, quiero que mejores en gran medida las animaciones de narsil, usa flow para hacerlo, empieza con los primeros niveles y haz hasta donde alcancen los creditos, cuando estos se acaben esperamos el reset de creditos".
- **S2** The model, the owner's choice after a side-by-side test: "Veo 3.1 Lite" (720p, 8 s, 10 credits a video), her picture as the first and last frame.
- **S3** The loops live in `assets/narsil/etapa<n>/<pose>-<theme>.webp`; `tools/port-narsil-sprite.mjs` prefers them to narsil-pet's and reads every loop's size from its WebP header.

Assumptions:
- 280 px at 20 frames a second and quality 70 keeps each loop near 1 MB; the window shows her about 100 px tall.
- A stage is done when its 12 loops (6 poses, 2 themes) are in.

## Tasks

| ID | Specs | Route | Status | Commit |
| --- | --- | --- | --- | --- |
| T1 | S1, S3 | inline | done (window 343) | 6738425 |
| T2 | S1, S2 | inline | done (12 loops) | 6738425 |
| T3 | S1, S2 | inline | done (12 loops) | this commit |
| T4 | S1, S2 | inline | waiting for credits (reset 2026-12-27) | |

T1: `tools/narsil-loop.mjs` (prompts, frame, encode) and the port's own-loop preference. T2: stage 1. T3: stage 2. T4: the redos in L5, then stages 3 to 5.

## Log

- **L1** (2026-12-07) Owner: "ya mergee, ahora quiero mejorar las animaciones, ya que aca no tenemos las limitaciones de tamano que si teniamos en narsil pet, quiero que mejores en gran medida las animaciones de narsil, usa flow para hacerlo, empieza con los primeros niveles y haz hasta donde alcancen los creditos, cuando estos se acaben esperamos el reset de creditos". First choice "360p, 6 s" (Omni 1.2 Flash); after a test of both, "Veo 3.1 Lite".
- **L2** Flow had 244 credits (reset 27 Dec). Tests: Omni hola-oscuro (6 credits) barely moved; Veo 3.1 Lite (10) winked, waved and dove, from the prompt's "sinks back", now "she never dives". narsil-pet's original videos were gone, so all are new. Sources from narsil-pet's `tools/anim-sources.ps1 -Out ~/Downloads/narsil-anim-hq`; videos kept in `~/Downloads/narsil-anim-hq/videos/etapa<n>/`, matched to their pose by first frame. Despill tinted her blue: the edge now only caps green at red or blue where she is partly see-through.
- **L3** Stage 1: 12 Lite videos (the dark hola is the test one, which dives). Stage 2: 12 more, leaving 4 credits. Generated through a page script that picks each source as first and last frame and types the prompt; downloaded at 720p.
- **L4** Cropping each loop to the union of its motion made her smaller in the poses with jumps and splashes (stray bubbles and drops widened the box). Every loop now shares one frame from her first frame (`frameFor`: 15 % room above, 6 % below, 0.9 of her height wide); what moves past it is cut. About 1 MB a loop at 280 px, 20 fps, q70.
- **L5** To redo after the credit reset, before stages 3 to 5: stage 1 dark hola (dives under the water), stage 2 light hola (a human hand waves), stage 2 dark terminado (a water line across the whole frame); stage 2 light terminado and error grow wing-like fins.
