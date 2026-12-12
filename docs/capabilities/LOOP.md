# Relic · one capability per run

Start building in this checkout now. Read AGENTS.md, GEMINI.md, DESIGN.md, MASTER_PROMPT.md, SKILLS.md and docs/capabilities/ENGINEERING.md. Follow the project’s skill requirements. The user’s latest direction overrides the roadmap. This is a working product. Preserve its controls, existing data and uncommitted changes.

## Pick the work

Open docs/capabilities/PROGRESS.md. Resume the active row, otherwise take the earliest unfinished row, starting with 00. If I specify a number, use that brief and verify its dependencies. Read the corresponding file in full. Resolve the file names against the current tree. Check evidence for completed dependencies. Implement only the missing prerequisite when needed and name the reason. Do not start a second capability in the same run.

Use one accountable loop. Work as the engineer, then the designer, then a skeptical tester looking for a way to disprove readiness. Actual working software and reproducible evidence decide completion. Spend the time on the implementation. Give short progress updates at meaningful decisions.

## Repeat until the release boundary passes

1. **Observe.** Exercise the existing path. Record current commit, browser and relevant checks. Save a private before capture with synthetic data for visual changes. Identify the first user-visible failure. Choose one small end-to-end change. Set a measurable pass condition before editing.
2. **Design.** Write down the interaction in one sentence, including how to undo it. Open the required local skills directly. For a new surface compare two structurally different approaches in context before choosing. Prefer the one requiring fewer actions while retaining clarity. Keep all experiments out of production. Check keyboard, touch and narrow-width paths.
3. **Prove the gap.** Add a focused failing regression or a repeatable visual/interaction reproduction. Build the fixture first. Verify the failure is the intended one. For a performance task, freeze input size, seed and measurement method. No new frameworks without a concrete reason.
4. **Build.** Implement the smallest complete path through real storage, real rendering and real input. Reuse shared operations. Keep changes reversible. If you discover an overlooked problem, fix it in the same run when necessary for this flow, otherwise record it for later. Avoid unrelated cleanup.
5. **Try to break it.** Run the brief's applicable tests and the common checks. Reload, undo, repeat rapidly, switch workspaces and simulate denied or failed operations. Look for wrong data that still looks convincing. Inspect the actual UI at the specified sizes. Compare performance with the same baseline. Review the diff for data leakage, stale results, dependency weight, unnecessary code and visual drift.
6. **Repair.** For each failure isolate the cause, add a reproducer and retest. After two failed attempts at the same remedy, change the approach or reduce to a smaller reproduction. Never weaken a test to obtain a pass. Repeat on the next incomplete part of this brief. Do not stop at scaffolding, a mock, a plan or the first green test.
7. **Decide.** Remove temporary controls and dead paths. Rerun the full gate on the final state. A missing browser, unavailable permission, external service, human label or unsigned extension is a specific limitation. Complete independent work and record the smallest remaining proof. Do not fake the result, ask for broad credentials or loop indefinitely on an external blocker.

## Handoff

Update only the current row and its evidence section in PROGRESS.md. Keep it short enough to resume. State changed behavior, files, reproducible commands, measured results, tests still missing, design review, cost/privacy changes and a rollback path. Record one next action. Never commit personal references, private data, secrets or screenshots of them. Do not check a row off without evidence.

A passing row ends this run. Tell me exactly what I can try in the product and which row comes next. “Ready” means verified locally. Push, release, upload data, spend money or enable cloud services only with authorization. If no rows remain, summarize outstanding evidence instead of inventing new scope.
