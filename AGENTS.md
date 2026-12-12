# Relic · engineering rules

Relic is a private creative library on an infinite dark canvas. Read [the master prompt](MASTER_PROMPT.md) and [the visual rules](DESIGN.md) at the start of work. The user's latest direction controls the task. These files define quality and scope. Inspect the repository and preserve existing changes. A request to review or plan is not permission to implement.

## Skills are required

1. Run `node tools/check-relic.mjs` before UI work and before handoff. The repository carries both complete public collections in `.agents/skills/`. If missing, restore the pinned files from Git or use the recovery instructions in README.md. If the host lacks a shell, inspect the files directly and flag the unrun check. Never claim access to missing skills.
2. Before each task consult [the routing index](SKILLS.md). Open the applicable `.agents/skills/<name>/SKILL.md` and referenced material for the actual problem. Use every applicable skill across the work. Respect explicit-invocation constraints. If a necessary specialty is missing, find and inspect a trustworthy skill, check its license and scope, and install it project-locally when authorized. Never run unreviewed scripts, install globally or publish private material. If blocked, identify the gap and continue independent work.
3. For **every UI change**, read these eight before editing and apply each relevant check to the rendered result. Use `apple-design` and `emil-design-eng` for direct manipulation and finish. The review skills can be read-only. Complete the review, then apply fixes in the implementation task.

| Fundamental | Evidence required |
| --- | --- |
| [better-ui](.agents/skills/better-ui/SKILL.md) | Compare icon weight, optical alignment, radii and control states at actual size. |
| [better-typography](.agents/skills/better-typography/SKILL.md) | Inspect baselines, wrapping, truncation and changing counts. |
| [better-colors](.agents/skills/better-colors/SKILL.md) | Measure actual foreground/background pairs over light and dark media. |
| [better-accessibility](.agents/skills/better-accessibility/SKILL.md) | Perform the flow by keyboard. Check focus, names, zoom and reduced motion. |
| [better-layout](.agents/skills/better-layout/SKILL.md) | Compare computed gaps and bounds against DESIGN.md at narrow and wide widths. |
| [better-writing](.agents/skills/better-writing/SKILL.md) | Verify every label, confirmation, empty state and recovery action. |
| [better-motion](.agents/skills/better-motion/SKILL.md) | Test repeated input, interruption, cancellation and reduced motion. |
| [better-interface](.agents/skills/better-interface/SKILL.md) | Combine findings, prioritize broken interactions, fix and recheck. |

4. Report the skills actually applied, one concrete choice they changed, tests run and remaining gaps. Never treat installation as evidence of use.

## When a design is rejected

- Preserve a local before screenshot at the same camera, data, viewport and scale. Keep user media out of Git. Identify exactly what the user disliked and what they liked. Do not defend the rejected design or discard working interactions.
- For specific feedback, fix the root cause immediately. Inspect parent layout, tokens, SVG bounds, font metrics and states before adding overrides. Check all affected components.
- For “I don't like it” or “too generic”, use `interface-review`, `prototype` and `variant`. Find two or three visible causes. Compare two structurally different solutions with identical content, such as a compact tool cluster versus tools revealed at the selection. Changing only color or radius fails this test. Preview at full size, recommend the stronger one and keep alternatives out of production. Ask one focused question only if the preference still changes the outcome materially.
- Repeat the original interaction and compare before and after. Keep the approved direction. Remove abandoned code. Apply the consent rules of `learn-taste` to recurring preferences. Store confirmed decisions in DESIGN.md with scope, reason if known and a regression check. Never promote an inferred preference into a permanent rule.

## Engineering gates

- First usable path is capture → place → inspect → restart → find. Keep one deliberate save action when possible. Confirm persistence only after commit. Test failed storage, canonical link versus archived media, duplicates, undo and interrupted work. Zero paid inference or private uploads on this path.
- Keep panning and dragging independent of indexing and thumbnail decoding. Profile representative content before optimizing. Record hardware, sample size, cold/warm conditions and p95. Targets in the master prompt need measurements.
- Prefer one source of truth. Remove duplicate paths. Keep tests and clear error handling. Inspect dependencies before adding them. Do not publish, spend, delete user data or change permissions without authorization.
- Exercise the application. Check the changed flow with realistic mixed content, empty, loading, error and worst-case states. Run build, type, test and visual checks available in the repo. For UI work include screenshots or precise reproduction steps and flag missing render access. A static check cannot certify visual quality.
