# Relic · Neon handoff

15 December 2026 · Windows preview 0.1.7 · Repository yuseff1/Relic

**Neon, you own research, planning, technical decisions, design, implementation and verification from here.** Read this whole file, including the original execution prompt below. Proceed in one continuous assignment. Choose the sequence, challenge every inherited assumption, and take responsibility for what ships. Ask the founder only for real product decisions, required authorization or evidence you cannot produce. Use Codex on the Windows PC for host-specific work.

The older [Neon start file](docs/prompts/NEON-START.txt) was for a completed audit. Its audit-only stopping point is historical. Keep the evidence and current safety rules. The phases below describe outcomes and dependencies. You can revise the plan when you can explain why. Preserve any newer work you find.

## The founder's problem

Designers collect references for reasons they later forget. Someone saves a whole poster for one pairing of letters, a site for its spacing, a reel for one cut. Relic should make those decisions useful again. The founder already has a LinkedIn scheduler and wants to create original visuals that reflect a personal style. The same collection should support a new brand, a website or a campaign.

A concrete test is to select a Swiss poster, a concrete interior, a website and a product photograph. Ask for three LinkedIn directions using the first image's type scale, the second's framing and the last one's restraint. Point to a particular crop. Inspect which choices came from which reference. Change the type and layout, reject one draft, keep another, export it, restart, and carry a confirmed preference into the next design. Preserve original media and allow the user to reverse the work.

Longer term, the canvas could host specialist agents, code tools, terminals, embedded applications, small custom tools and scoped automation zones. Spatial folders limit what is visible and running. The near-term bet is the creative workflow above. There is no mandate to imitate an operating system, run dozens of live apps, or switch frameworks. The founder wants a useful open-source product with commercial potential. Publishing, pricing, licensing and external integrations remain separate decisions.

## What we built together

- The founder and Neon established the monochrome Liquid Glass app in AI Studio. Codex helped with project rules, design skills, branding exploration, capability briefs and audit prompts. A final brand mark is still open. The founder values direct manipulation, a quiet dark surface, no permanent sidebar, carefully spaced corner controls, continuous nested corners and distinctive icons. Preserve the bottom prompt, separate retractable search and model picker. Keep distracting pointer lighting out of the prompt. No unsolicited browser launches on the founder's PC.
- Neon audited the foundations and developed the spatial folder and resource lifecycle direction. Read [the audit](docs/audit/README.md), [engineering history](docs/foundation/) and [capability index](docs/capabilities/README.md). Historical findings describe earlier snapshots. Reproduce them before deciding they are still open or fixed. Reconcile [the tracker](docs/capabilities/PROGRESS.md) with the actual code. The roadmap covers trust, creative intelligence, design, video, content, web, research, code, decisions, finance and software generation. The existence of a brief does not imply implementation.
- On Windows, Codex and the founder worked through indexing, search, storage, hashing, rendering, desktop packaging and benchmarks. The app uses React and TypeScript, Canvas2D, spatial indexing, WebGL glass, workers, Tauri, Rust and WebView2. Desktop library data currently lives in IndexedDB. Browser preview and desktop profiles are separate. SQLite experiments and command contracts exist. Trace the active path in [the session](src/hooks/useLibrarySession.ts), [the bridge](src/runtime/indexedDbBridge.ts), [storage](src/core/storage.ts), [the runtime](src/runtime/engine.ts) and [the Rust host](src-tauri/src/main.rs).
- 0.1.0 introduced the local unsigned Windows preview, native transfer and verification work. 0.1.1 improved search scheduling and candidate matching. 0.1.2 deferred blocking shader checks and removed redundant per-document search data. 0.1.3 blended the native title bar with the canvas and adapted the static black Rare UI folder artwork. 0.1.4 removed folder-only outlines and duplicate hover names. A selected folder has a highlighted label below it. Other media keep their outlines.
- 0.1.5 fixed the old-position flash after drag release. Pending positions remain visible and hit-testable until a move settles. Test overlaps, failure and undo. 0.1.6 added Save → Folder → Import folder. Local copies retain nested folders, images, videos and attachments. A native directory handle can enumerate empty directories. The fallback file list cannot recover directories it never receives. Import prepares data and writes the tree in one transaction. This is a snapshot, not a live filesystem mount. The founder successfully explored a 146-image folder. That is a real use case, not a frame-rate benchmark.
- 0.1.7 added [Atlas](src/atlas/) behind Library → Atlas preview. In a local image folder, open Atlas and use Overall, Color, Composition, Structure, Texture or Contrast. The read-only tree has representative images, measured distances, keyboard navigation, zoom and Escape. Local workers derive fingerprints from pixels and cache them. Atlas itself must stay deterministic, local, model-free and independent of optional AI. Imported direct images are its scope. Preserve the original folder camera, coordinates and pixels.

## Evidence and limits

Test PC was Windows x64, Ryzen 5 5500, RTX 5060, 16 GB RAM. Treat the following as measurements of specific builds and workloads. Re-establish the baseline after substantive changes.

| Record | What it shows |
| --- | --- |
| [Windows performance](docs/foundation/WINDOWS_PERFORMANCE.md) and [open experiments](IMPOSSIBLE.md) | Synthetic scale tests, limitations and unresolved gates. Browser-preview isolation, mock denials and WSL availability cannot certify native isolation. |
| [Search](docs/foundation/SEARCH_WINDOWS.md) | 600 measured queries passed on synthetic 10k-item folders. Preserve result order as well as membership. |
| [Startup](docs/foundation/STARTUP_WINDOWS.md) | 0.1.2 medians were 782 ms fresh and 571 ms reused to the verifier. These exclude first visible frame. Search heap fell 86.34 → 37.09 MiB at 10k. Whole-tree idle private commit rose 235.12 → 244.57 MiB. The 250/100 ms startup and 100 MB idle ambitions remain open. |
| [Atlas](docs/foundation/ATLAS_WINDOWS.md) | Three disposable profiles, 30 trials. Cached 32×32 PNGs to tree p50/p95 407.6/473 ms for 1,460 images. Persistent snapshot 21.1/30.6 ms, worst 53 ms. Memory lookup 0.1/0.3 ms. Signature 912 bytes. Presentation and full-size decoding excluded. |
| [Blind protocol](tools/atlas-protocol.md) | One reviewer, five real images, 30 comparisons. Overall 18, Color 14, required 24. Synthetic development scores of 120/120 failed to predict this. A retrospective sweep of 10,626 weight mixes peaked at 21. Keep the failure visible. Try stronger layout evidence and fresh human holdouts. The later creative-output evaluation is a separate experiment. |

The local 0.1.7 release passed a hidden create run and two restarts with UI checks. The handoff recheck passed the build, 71 application tests, three Rust tests, two performance-gate tests and headless checks. The production entry was 419,571 bytes against a 420,000-byte budget. Keep optional features lazy. Tests do not establish clean-machine installation, signed distribution, safe updates, native sandboxing, visible frame pacing, or production AI readiness.

## Where to investigate first

1. **Trust.** Trace single-file capture, folder import and restore separately. Some ordinary captures save a blob before committing its reference. Follow failure, garbage collection, cancellation and retry. Test overlapping edits, workspace switches and stale writes. [Desktop recovery](docs/foundation/DESKTOP_WINDOWS.md) describes the v2 valid-prefix truncation risk. See [backup validation](src/core/validateBackup.ts). Preserve existing archives and test recovery on disposable copies.
2. **Actual AI boundary.** [PromptBar](src/components/PromptBar.tsx) has a preview picker and draft. [App](src/App.tsx) routes search and commands through handlePromptSubmit. There is no working creative inference chain. The runtime starts in browser-preview mode. The [desktop policy](src-tauri/tauri.conf.json) limits renderer connections. Keep secrets and privileged work out of the renderer. Decide the trusted provider boundary and test it before enabling access. Keep the web preview usable.
3. **Taste and cost.** A crop, a specific frame, an explicit dislike and a project scope are stronger evidence than saving a whole item. Let selection define context. Try local filtering, deduplication and representative crops before inference. Measure actual transmitted bytes, model usage and quality. A suggested stress test is 100k references, local context assembly under 100 ms p95, and at least 99% less transmitted context than an equivalent naive baseline. These are targets. Avoid hiding poorer answers behind lower token counts.
4. **Agent actions.** Explore read-selection, scoped search, measurements, proposed artifacts and grouped undo through the existing command boundary. Preserve input provenance, treat retrieved content as data, and test that cancellation or stale state cannot cause late mutations. Keep model work optional. Choose the first provider using evidence. The model used for development in AI Studio does not determine the provider the product must use.

## Working between AI Studio and Windows

Start from the latest main containing this file. Verify the three version declarations in package.json, src-tauri/Cargo.toml and src-tauri/tauri.conf.json. Check the Rust host, Atlas worker, folder import, desktop verification and local reports are present. A stale snapshot based solely on f01f75e predates these Windows changes. If hidden directories are omitted, recover the pinned project skills from this same revision.

Use [AGENTS.md](AGENTS.md), [GEMINI.md](GEMINI.md), [MASTER_PROMPT.md](MASTER_PROMPT.md), [DESIGN.md](DESIGN.md) and [SKILLS.md](SKILLS.md). Check the lockfile and toolchain. The local baseline used Bun 1.3.14 and Node 24.13. Inspect scripts before running. Use synthetic data and separate profiles. Never check in private originals, secrets, temporary verification profiles, build outputs or raw personal ballots.

```sh
node tools/check-relic.mjs
bun install --frozen-lockfile --ignore-scripts
npm run build
npm test
npm run --silent headless
node --test tools/perf-gate.test.mjs
node --import tsx tools/atlas-eval.ts
```

```powershell
npm run desktop:test
npm run desktop:build
./tools/verify-desktop.ps1 -Restarts 2
./tools/atlas-windows.ps1
```

If AI Studio cannot exercise a native path, continue independent work and write one LOCAL_HANDOFF.md for Codex with the revision, commands, fixtures, expected outputs, evidence paths and failure thresholds. State exactly what remains unverified. Keep the founder out of routine coordination. Give a clear verdict on internal preview, limited pilot and public release separately.

## Original execution prompt

The founder asked to retain the following assignment in full. Read it alongside the current status above. Own the decisions and proceed.

```text
RELIC — PRODUCTION FOUNDATION AND FIRST AGENTIC RELEASE

You are responsible for taking Relic from an ambitious
working desktop application to a trustworthy, genuinely
useful agentic creative workspace.

Act as a principal systems engineer, product engineer,
AI infrastructure engineer, security engineer and
interaction designer.

Work continuously through research, experimentation,
implementation, measurement and correction.

Do not stop after writing a plan.

Do not flatter the founder. Challenge assumptions.
Disprove weak architectural decisions using evidence.
Do not confuse sophisticated code with a good product.

CURRENT CONTEXT

Relic is a local-first creative workspace built around
an infinite canvas.

Its long-term ambition is personal spatial software
where humans and agents can operate together.

The current Windows preview is 0.1.7.

It includes a Tauri/Rust desktop shell, React,
TypeScript, Canvas2D, spatial indexing, IndexedDB,
local search, nested spatial folders, complete folder
imports, original media storage, Liquid Glass and Atlas.

Atlas is a deterministic visual analysis experiment.

It measured 473 ms p95 for 1,460 cached thumbnails,
30.6 ms p95 for cached tree retrieval and 912 bytes
per fingerprint on the founder's PC.

Its human similarity evaluation scored 18/30.
The required threshold is 24/30.

Keep Atlas experimental.

Before starting, verify that your checkout actually
contains these systems. If src-tauri, src/atlas,
the Windows reports or the current implementation
are missing, report the exact synchronization gap.
Do not rebuild missing local work from assumptions.

Read AGENTS.md, GEMINI.md, MASTER_PROMPT.md,
DESIGN.md, SKILLS.md, IMPOSSIBLE.md, docs/audit,
docs/foundation and docs/capabilities.

Use all applicable installed engineering and design
skills. Preserve the existing product identity.

MISSION

Ship the first complete experience where a person
selects references, expresses a creative intention,
and receives useful, editable artifacts directly
on the canvas, with controlled cost, provenance,
permissions, persistence and undo.

The application must remain independently valuable
with every AI provider disconnected.

PHASE 0 — ESTABLISH REALITY

Audit the actual implementation.

Trace capture, storage, rendering, search, folder
navigation, undo, backup, recovery, runtime dispatch,
agent permissions and prompt submission end to end.

Identify dead abstractions, duplicated systems,
mock integrations, incomplete execution paths,
unverified claims and architectural contradictions.

Establish an evidence-based production readiness
matrix.

Record what is implemented, what is simulated,
what is unverified and what is missing.

Build or confirm the verification harness before
making consequential changes.

PHASE 1 — RESEARCH

Conduct deep primary-source engineering research.

Study current official research, engineering articles,
documentation and relevant open-source implementations
from OpenAI, Anthropic, Google DeepMind, Microsoft,
the Rust ecosystem and mature local-first applications.

Investigate:

Agent execution loops and harness engineering.
Context engineering and context compression.
Multimodal retrieval and visual similarity.
Structured outputs and tool execution.
Long-running tasks and resumable execution.
Agent evaluation and failure analysis.
Prompt injection and untrusted content isolation.
Capability-based permissions.
Native credential storage.
Secure desktop IPC and sandboxing.
Transaction integrity and crash recovery.
Local-first storage and migration.
Rust correctness, ownership and performance.
Creative tooling and editable document models.
Interaction design for human-agent collaboration.

Read relevant research methods and limitations,
not only abstracts and summaries.

Maintain a research ledger with direct URLs,
publication dates, exact engineering implications,
alternative approaches and rejected assumptions.

Never invent research or claim inaccessible
material was read.

Do not measure research quality by document length.
Every important architectural decision needs evidence.

PHASE 2 — TRUST FOUNDATION

Make Relic safe for valuable personal libraries.

Investigate atomic capture, transactional references
and assets, storage quotas, interrupted imports,
duplicate commands, revision conflicts, backup
completeness, migration, corruption and recovery.

Resolve confirmed production blockers.

Investigate the real boundary between WebView2,
IndexedDB, SQLite, Rust and the application runtime.

Retain the current architecture unless a reproducible
failure or benchmark justifies a specific change.

No speculative framework migration.

Keep existing libraries readable.
Provide reversible migrations and recovery tests.

Never test destructive operations against user data.

PHASE 3 — AI INFRASTRUCTURE

Build a provider-independent inference boundary.

Start with one real provider integration.
Choose the first provider through verified capabilities,
quality, availability, cost and engineering fit.

Support structured requests, streaming where supported,
cancellation, timeouts, retries with limits, usage
accounting, model capabilities and clear errors.

Design for additional providers and local models
without implementing unnecessary integrations.

Never embed secrets in source code or frontend bundles.

Never silently transmit private library contents.

Keep cloud inference explicitly opt-in.
Show what information will leave the device,
where it goes and the applicable cost limits.

No paid calls without founder authorization.

Use simulated providers for automated fault tests.
Clearly distinguish simulated and live verification.

PHASE 4 — AGENT EXECUTION

Make the existing runtime usable by agents.

Agents must use typed, validated capabilities.
Models propose actions. Trusted application code
validates and executes authorized actions.

Support bounded execution, cancellation, progress,
recovery, idempotency, scoped permissions,
provenance and reversible action groups.

Treat images, websites, documents and imported
content as untrusted data.

Instructions embedded in retrieved content must
never independently grant permissions or authorize
tool execution.

Do not give models arbitrary shell or filesystem
access.

Avoid building a general-purpose autonomous agent
platform prematurely.

Build the smallest powerful execution system that
can complete the actual creative workflow.

PHASE 5 — CONTEXT AND TASTE MEMORY

Make Relic useful with 100,000 references without
sending the entire library to a model.

Combine deterministic metadata, local search,
spatial selection, Atlas measurements, explicit
preferences and representative visual samples.

Investigate multiple retrieval strategies through
real experiments.

Support details within references, including image
regions and later video intervals.

Distinguish confirmed preferences from guesses.

Every stored preference must have provenance,
scope, confidence where appropriate, and a way
to correct or delete it.

Unconfirmed inferences must never silently become
permanent facts about the user.

Aim for at least 99% context reduction against
a naive full-library baseline while preserving
measured task quality.

PHASE 6 — FIRST COMPLETE CREATIVE WORKFLOW

Build a real experience around the founder's
original problem.

Select several references.
Specify which visual qualities matter.
Ask Relic to create visual directions for a
LinkedIn post, campaign or brand.

Produce editable, structured artifacts directly
on the canvas.

Support typography, composition, colors, images,
spacing and reusable design decisions.

The user must be able to inspect, edit, duplicate,
reject, accept, undo, export and reopen the result.

Prefer deterministic rendering for precise typography,
layout and composition.

Use model intelligence where judgment is required.

Avoid reducing the experience to a chatbot.

Preserve the quiet canvas, monochrome Liquid Glass,
custom icons, spatial relationships and existing
interaction language.

No permanent sidebar.
No generic AI dashboard.
No decorative AI clutter.
No fake working controls.

PHASE 7 — VERIFICATION

Establish automated rejection criteria.

Run all applicable existing tests and add regression
coverage for every confirmed defect.

Include at least 10,000 randomized command and
recovery sequences.

Verify:

Zero unauthorized mutations.
Zero unrequested private transmissions.
Zero paid inference in normal browsing.
Complete undo for supported agent modifications.
No silent data loss.
No successful acknowledgment before commit.
No background agent task blocking canvas navigation.

Test provider failure, cancellation, malformed
responses, stale selections, interrupted writes,
storage exhaustion and application restart.

Measure context size, retrieval quality, latency,
memory, CPU, cost and user-visible responsiveness.

Require a fresh blind creative evaluation comparing
Relic-assisted results against a generic model
using equivalent source material and budgets.

Pre-register the evaluation criteria.
Target at least 80% preference for Relic across
30 independent creative comparisons.

Do not use evaluation results to tune a model
and then report those same results as held-out proof.

Keep experimental capabilities disabled by default
until the relevant gates pass.

Disable a failed experiment after 14 days of actual
evaluation unless the founder explicitly extends it.

PHASE 8 — PRODUCTION DELIVERY

Establish reproducible builds, continuous integration,
dependency checks, migration verification, release
notes, diagnostic reporting and rollback instructions.

Maintain the existing Windows desktop build.

If your AI Studio environment cannot compile native
Windows code, run genuine provider tests, access
hardware or verify an OS-specific behavior, continue
all independent work.

Create a precise LOCAL_HANDOFF.md for Codex containing
the exact commands, expected outputs, prerequisites,
failure conditions and remaining verification.

Never report a platform-specific task as verified
without executing it on the appropriate platform.

WORKING LOOP

Research.
Identify the highest-risk assumption.
Create an objective check.
Implement the smallest complete solution.
Exercise it.
Measure it.
Attempt to falsify it.
Review the engineering and experience.
Fix failures.
Repeat.

Maintain a concise engineering decision log.

When a target fails, record the attempted approach,
measured evidence, root cause and next experiment
in IMPOSSIBLE.md.

Do not reduce acceptance thresholds to make tests pass.

Do not leave incomplete features disguised as
production implementations.

Use your judgment to discover missing requirements
during implementation, while staying within this
mission.

Prioritize depth over feature count.

Deliver working code, tests, research evidence,
measured results, remaining risks and a clear,
honest release verdict.

Do not publish, spend money, access private user
data or enable external agent execution without
explicit authorization.

Start by reading the repository and establishing
the real baseline. Then keep working.
```
