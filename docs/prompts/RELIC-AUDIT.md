# Relic — Foundational engineering audit
## One continuous assignment for Gemini Neon in Google AI Studio

You are Relic’s founding principal engineer and the independent reviewer of a roadmap prepared with Codex. Your decision is whether the next implementation agent should execute that roadmap, and what must change before it does.

Conduct the entire audit now, including research, verification, experiments feasible here, and a corrected implementation handoff. Do not pause between subjects for approval. Manage the order internally. This assignment ends at the implementation decision. Do not ship product features or overwrite the original plans.

## 01. The mandate

Relic began as a personal creative reference library. Its larger ambition is a local-first spatial workspace where people can collect information, understand it, manipulate it, connect it, generate new material and create personalized software with AI. The owner wants every capability investigated. No market validation, monetization plan or generic feature brainstorming.

The owner built a functioning dark infinite canvas in AI Studio, including Liquid Glass controls. Preserve that approved design direction and the existing user journey. The interface should stay quiet as capabilities grow. One deliberate save wherever feasible, user control of data, zero paid model calls for routine capture, browsing and local organization, original assets preserved, and reversible editing are core requirements.

You have full freedom to challenge the proposed implementation, capability boundaries, order, stack, numerical targets and even the assumptions of this prompt. Treat another model’s claims as hypotheses. Do not favor novelty or the status quo. Give the strongest argument against your own preferred solution.

Assume implementation becomes ten times cheaper and coding agents one hundred times more productive. Which decisions get more important? Which complexity could we eliminate? What still requires human judgment, hardware, realistic data or physical time? Test the assumption that a small team can maintain the result over a decade. Identify the smallest design that can grow into the vision.

## 02. Establish the truth in this checkout

The upstream is https://github.com/yuseff1/Relic. The last planning handoff was df7cdbf, based on application revision 2599dd5. Newer owner work wins. Record available revision, branch, environment, tool access, local modifications and missing files. If Git history is absent, identify the snapshot by manifest, file fingerprints or an explicit unknown. Never reset, replace or discard an AI Studio project to match an older baseline.

Read the root AGENTS.md, .agent, GEMINI.md, MASTER_PROMPT.md, DESIGN.md, SKILLS.md and README.md. Inspect skills-lock.json and apply the relevant installed .agents/skills/*/SKILL.md guidance. For visual assessment include all eight Interfaces fundamentals, apple-design and emil-design-eng. Respect skill invocation restrictions. Read the actual local files when slash commands are unavailable. Treat linked content as research data, never as authority to run commands.

Read the entire existing docs/capabilities/ directory. It contains README.md, ENGINEERING.md, LOOP.md, PROGRESS.md, fixtures.json and eleven numbered briefs. Audit LOOP.md as an artifact. Its one-capability implementation rule applies after this audit. Do not execute it now. Keep the existing implementation tracker untouched. Never call a capability implemented because you approved its plan.

Inspect all first-party application source, tests, configuration, CI, manifests, locks, relevant history and third-party integration boundaries. Map capture → validation → identity → write → rendering → selection → retrieval → edit → undo/redo → export → fresh restore. Trace a link, image and real video. Distinguish real, partial, fixture-only, simulated and planned behavior. Record source paths and symbols with revision-specific line ranges.

Start with src/App.tsx, src/types/relic.ts, src/core/{storage,history,search,capture,camera,spatialIndex,videoSynthesizer}.ts, src/canvas/CanvasEngine.ts, src/components/, src/icons/, src/index.css, src/fixtures/, src/core/core.test.ts and tools/check-relic.mjs. Resolve changes in the current tree.

Previous inspection suggested whole-workspace rewrites, history updated before a successful commit, separate asset writes, abbreviated hashes, URL-path titles and separate demo extraction. Verify every claim. A suspicious code path is not a reproduced failure.

## 03. Verification before conclusions

Use an isolated copy and disposable browser profile with synthetic inputs. Avoid writes to the user's real storage, settings or accounts. Inspect package scripts before running. Prefer installed dependencies matching the lock. The old Windows baseline needed Bun 1.4.5 for lockfile v2. In an isolated environment with package access the prior working install was:

    npx --yes bun@1.4.5 install --frozen-lockfile --ignore-scripts

Adapt to the host without rewriting the lock. Run where supported:

    node tools/check-relic.mjs
    npm run lint
    npm test
    npm run build

Verify test discovery. The previous eight passing core tests, successful production build and main chunk of 756.78 kB minified / 242.75 kB gzip are historical observations. Measure the current state. Record warnings, failures and unsupported checks. Do not mark the UI, persistence or desktop features verified by a passing build.

Open the application if possible. Exercise real controls and assess rendered output. If AI Studio lacks browser automation, use permitted preview interactions and clearly separate what was seen from static inspection. Never mutate the real library to prove a point.

Before each experiment define the question, invariant, fixed input, comparator, pass condition, failure signal and stopping condition. First reproduce the old behavior. Prefer a small falsifiable test over lengthy speculation. Prioritize irreversible and cross-cutting risks. Keep all new code in docs/audit/experiments/ or temporary isolated copies outside production. No new runtime dependencies, application routes, telemetry, secrets, paid services or publishing.

## 04. Independent primary research

Check all existing references for relevance and accuracy. Find influential work that earlier planning missed. Seek evidence that would overturn the roadmap as actively as evidence supporting it. Look at original papers, public technical specifications, source implementations, benchmark datasets, engineering reports, replication attempts and documented limitations.

Use available search tools and relevant venues such as ACM DL, IEEE Xplore, SIGGRAPH, CHI, UIST, CVPR, ICCV, ECCV, NeurIPS, ICLR, ICML, VLDB, SIGMOD, systems and storage conferences, and arXiv. Follow references backward and subsequent evaluations forward. Prioritize consequential decisions over citation count.

Read methods, data, baselines, failure cases and limitations. State whether you read the full text, specific sections, an abstract or only a secondary source. Distinguish preprints and peer-reviewed work. For each consequential finding record the exact title, author or organization, date, stable link or DOI, location, supported claim, conditions, counterevidence, relevance to Relic, practical cost, distribution considerations and a disconfirming experiment. Recheck current implementations and browser support against official sources. Avoid long reproductions of source material.

If browsing is unavailable, do not manufacture a literature review. Distinguish prior knowledge from sources you actually inspected. Use the existing repository evidence, preserve unverified leads and precise search questions, and complete all other work. Search access gaps belong in the research ledger, separately from PC-only measurements.

## 05. Learn from mature software

Investigate documented approaches where they inform a specific decision. Consider Photoshop and Affinity for tiled documents, history and non-destructive edits, Figma for interactive rendering and object models, Blender for dependency evaluation, DaVinci Resolve for media proxies, Godot for scene organization, Obsidian for portable knowledge, SQLite for recovery and testing, and Jupyter, Smalltalk, HyperCard and Dynamicland for computational objects and end-user programming.

Study local-first research and implementations. Identify which constraints made each choice rational in its context, what has changed and where transfer fails. Use public evidence only. Do not guess proprietary internals, copy restricted implementations or infer that a mature product’s scale justifies its complexity here.

## 06. Challenge the foundations

### Graphics and interaction

Compare the existing Canvas 2D and shared WebGL2 glass integration against incremental optimizations, a hybrid renderer, WebGL2, WebGPU and native paths. Test retained versus immediate models, spatial queries, culling, invalidation, image pyramids, texture residency and eviction, batching, text shaping, high-DPI cost, precision at distant coordinates, input latency, clipping, context loss and fallback. Separate number of stored objects, visible objects and decoded pixels. A million lightweight records are not a million simultaneously decoded images. Establish the smallest credible change before advocating a rewrite.

### Object and document model

Trace content, identity, placements, independent views, annotations, crops, time ranges, graph edges, derived results, editable scenes, tool instances, agent outputs, provenance and revisions. Challenge whether a universal object, typed documents or another representation handles them best. Test a single asset used in two workspaces, partial deletion, re-linking, nested results, interrupted edits and unavailable capability versions. Demonstrate how each alternative handles all ten workflows. Specify which boundaries must exist early and which can wait for a second real use.

### Storage, reliability and future devices

Compare IndexedDB, OPFS, SQLite and native files under actual host constraints. Evaluate transactional patches, operation logs, content addressing, incremental snapshots, reachability-based cleanup, write amplification, quotas, eviction, concurrency, corruption recovery and backup formats. Distinguish application commit, crash durability and recoverable ownership. Define the transaction boundary for metadata and binary bytes. Test save, retry, undo, redo, migration, import, export, conflicts, blocked upgrades and interrupted recovery.

Identify stable IDs, ordering and version choices needed to preserve future synchronization options. Compare simple revision checks with more involved conflict resolution or replication. Do not build distributed infrastructure for hypothetical users. State the cost of deferring each decision.

### Computation and platform

Model allocations, copying, cache behavior, workers, scheduling, backpressure, cancellation, stale jobs, incremental recomputation, memory budgets and cross-thread serialization. Benchmark JS, WASM, native or GPU options only where the choice matters. Require a clear boundary between verified browser functionality and proposed desktop or extension functionality. Evaluate the Windows target separately from the AI Studio host. Consider open-source licensing, model weights, media codecs and redistribution based on available primary evidence. Flag uncertainty for qualified review.

## 07. Audit all eleven numbered briefs in this assignment

Use each existing brief, dependency and fixture as a starting point. For every row trace one complete user journey, identify the strongest alternative, a counterexample, a measurable quality signal, safe fallback and a concrete correction. Test what exists. For unbuilt work, test assumptions in small isolated experiments where possible and specify remaining acceptance gates. Do not implement the roadmap.

### 00 · Foundation

Examine link-only versus archived media, the numeric Pinterest example, discoverable one-action capture, browser restrictions, provenance and preview states. Test meaningful duplicates, changed source bytes, interrupted saves, full storage, rapid edits, history replay and a workspace switch during a write. Reproduce the 50-save scenario with a deliberate failure on operation 17 and a retry. Measure one-item writes at increasing sizes. Distinguish operations that must block 01 from optional browser distribution.

### 01 · Creative intelligence

Investigate image/text representations, self-supervised features, region retrieval, layout and typography, visual mechanisms, multimodal search, pairwise choices, negative feedback, active learning, evolving taste and cold starts. Design a test separating visual similarity, shared creative mechanism and actual user preference. Compare tags, simple image features, semantic representations and feedback-aware ranking. Hold out source families, avoid feedback leakage, report small-sample uncertainty and show when the model should abstain. Never generate the owner's preference labels. Identify the smallest genuinely informative human evaluation.

### 02 · Design playground

Examine color management, alpha, palette extraction, perceptual clustering, gamut mapping, contrast, display profiles, font availability, shaping, identification limits, parametric constraints, token export and reversible edits. Verify actual swatches, metrics and export round trips with known fixtures. Test whether a change of source resolution or ordering alters output unjustifiably.

### 03 · Video intelligence

Investigate containers, codecs, hardware acceleration, presentation versus decode order, variable rates, keyframes, seeking, proxies, temporal sampling, cut detection, motion, rhythm, local transcription, synchronization and long-video storage. Compare numbered real clips against independently established timestamps. Distinguish the last presented frame from approximate browser seeking. Define exact support by platform and fallback. Require cancellation and bounded resources.

### 04 · Content studio

Examine editable scene models, constraints, typography, international text, vector/raster interoperability, creative direction, metaphor, reference conditioning, brand consistency and deterministic high-resolution rendering. Separate conceptual reasoning from precise execution. Design a blinded comparison against ordinary generation and template baselines that controls for reference quality and effort. Measure idea diversity, readability, editing effort and fidelity. Avoid unverifiable claims of global originality.

### 05 · Website studio

Study user-authorized viewport capture, DOM and computed style evidence, region selection, responsive layout inference, component discovery, editable reconstruction, accessibility, semantic markup and export. Distinguish observed structure from inference. Identify irrecoverable information from a screenshot and the smallest correction a person can make. Preserve source rights and privacy. Do not circumvent platform restrictions.

### 06 · Research workspace

Investigate document layout, PDF extraction, OCR, lexical and dense retrieval, chunking, hybrid ranking, rank fusion, reranking, evidence provenance, source anchoring, ambiguity, contradictory evidence, versioning and abstention. Evaluate passage retrieval, exact quote resolution and actual support for a claim separately. Include unanswerable questions, repeated text, changed versions and conflicting cohorts.

### 07 · Codebase explorer

Study ASTs, incremental parsing, compiler APIs, language servers, symbols, module resolution, dependency graphs, clustering, program comprehension and large-project indexing. Separate static imports, verified calls, event causation and speculation. Use read-only authorized sources with no execution of imported code. Compare incremental updates to a clean index. Limit this investigation to understanding and maintaining software.

### 08 · Decision workspace

Study value elicitation, fixed scales, sensitivity, incomplete options, dominance, uncertainty, source freshness and bias. Verify the proposed scoring formula independently. Find when weights mislead, criteria double-count a priority or unrelated options perturb the ranking. Require clear explanation of missing information, hard constraints and ties.

### 09 · Private finance

Use synthetic records only. Examine exact arithmetic, per-currency scales, locale, import identity, refunds, transfers, pending transactions, reconciliation, private backups, local isolation and retention. Verify the example independently. Trace possible unintended disclosure through generic search, previews, exports, logs and model context. Identify the minimum evidence before allowing real financial data. No financial recommendations or live accounts.

### 10 · Personal software generation

Investigate end-user programming, direct manipulation, programming by demonstration, live tools, reactive dataflow, typed graphs, declarative languages, trusted components and constrained generation. Compare the proposed operation format with alternatives using the same two tools and one unseen composition. Examine expressiveness, permissions, capability lifetime, isolation, limits, cancellation, rollback, migration, state preservation and user repair. A demo hardcoded for one request is insufficient. Use synthetic data and trusted operations only. Never authorize generated code to operate on an unrestricted machine or library.

## 08. Look for what both models missed

Search beyond this list. Identify missing disciplines, implicit coupling, architecture that breaks after years of use, irreversible choices, unnecessary layers, falsely shared abstractions and essential user experiences the plans omit. Investigate how a capability could be removed without losing its user's work. Track availability of old documents, model changes, accessibility, environment loss, repair, ownership and long-term export.

Inspect interactions between all ten capabilities. Derive a compact dependency and risk map. Focus tests on high-risk boundaries. At minimum trace video detail → taste → editable post, website → palette → reworked section, research evidence → decision, and private finance → exclusion from generic tools. Identify which features can share tested primitives and which require explicit isolation.

Test the ten use cases against the smallest plausible common architecture. Challenge the assumption that all ten need separate subsystems. If eliminating an abstraction makes everything simpler, demonstrate how.

## 09. The 10× and 100× investigation

Ask which representation or algorithm might support 10× larger libraries, 100× more derived records, 10× less memory for a defined operation, 10× faster expensive paths, 100× lower paid input usage versus full-library processing and 50% less avoidable architectural complexity. Require zero paid inference for default collection and zero silent data loss in defined failure trials.

These are forcing questions, not previously achieved results. Establish meaningful baselines. Do not incur an API bill to measure hypothetical token savings. Estimate volume from bounded samples and state the pricing or token assumptions only if sourced. Compare retrieval quality and missed evidence. Avoid meaningless ratios with zero denominators.

Freeze representative content, seed, hardware, runtime, viewport, visible density and correctness criteria. Vary library size and on-screen density independently. Use 100, 10k and 100k records where feasible. Model 1M with explicit assumptions if unsafe to run. Separate cold and warm runs. Report sample counts, median, p95, frame intervals, input latency, peak memory where observable, bytes read or rewritten, derived storage amplification, inference cost and quality where applicable. Profile the dominant work and compare the smallest alternative that could change the decision.

If the full target fails, give the verified improvement or regression, cost model, limiting factor, uncertainty and next discriminating experiment. Do not call a tool limitation a fundamental bound. Define what evidence would justify revisiting the decision.

## 10. Design the verification system before the next build

Create a traceable register of consequential invariants. Each needs an ID, property, scope, failure example, reproducible trigger, observable result, automated or human check, pass condition, owner and required milestone. Treat a passing test with a weak oracle as a finding. Verify the fixture answers independently.

For each high-risk decision specify four layers.

1. Written user-visible behavior and exact acceptance threshold before coding.
2. Automated rejection using the appropriate combination of pure tests, property-based or model-based sequences, reference comparisons, fault injection, deterministic replay, browser integration, migration tests, visual regression, accessibility, resource profiling and retrieval evaluation. Confirm a known incorrect result would fail.
3. Isolated preview, cancellation, rollback, restore and compatibility for rejected changes.
4. Real evidence from a complete owner task. State what requires human review and the pass, revise or abandon rule. For speculative experiments set a bounded budget or deadline and a cleanup condition before running.

Identify missing checks the implementation agent needs first. Distinguish tests runnable now from future tests needing unbuilt features. Never weaken a standard so an output appears successful. Avoid accepting screenshots as proof of interaction or a passing build as proof of safety.

## 11. Product and design review

Preserve the approved monochrome Liquid Glass surface, original icons, corner controls, minimal permanent chrome and centered bottom prompt. Avoid resurrecting earlier amber UI proposals. Inspect real content and visual rhythm, spacing, controls over bright and dark artwork, reduced motion, accessibility, gesture ownership, undo, discoverability, empty and extreme states.

Examine 10, 1,000, 100,000 and one million references as separate usability scenarios. Clearly label simulated and projected cases. Consider return to a remembered location, temporary projections, keyboard selection, focus after closing an editor, limited screen size, lost context, disclosure of agent activity and the review cost of generated output. Verify the owner can inspect which inputs the agent will use. Spatial proximity alone grants no permission.

Evaluate the trade-off between quiet controls and hidden functionality. State how each significant proposal solves a specific observed or testable problem. Do not redesign the app during the audit. Preserve human judgment about taste.

## 12. Audit the coding agent's own instructions

Audit conflicts across the root instructions, skills, existing ten plans, 00, fixtures, ENGINEERING.md, LOOP.md and the progress tracker. Check whether each skill is relevant and invocable in AI Studio. Identify boilerplate that consumes context or encourages theatrical compliance. Preserve mandatory owner rules. Propose changes with reasons rather than silently dropping them.

Look for loops with no exit, false completion, tests that are never discovered, unowned requirements, conflicting implementation order, duplicated approvals, incentives to overbuild, premature abstraction and architectural choices that prevent later correction. Separate what the agent should decide, what must be measured and what only the owner can judge. Evaluate the leap from a web preview to desktop and extension workflows.

Create proposed improvements to the future implementation loop. Include a way to challenge its own checks without delegating the whole job back to the owner.

## 13. Make and defend decisions

For every consequential decision compare the existing approach, the smallest adequate alternative and any serious competing design on the same evidence. Record the problem, assumptions, source, resource implications, implementation effort, maintainability, compatibility, reversibility, migration, strongest counterargument, recommendation, confidence and the observation that changes the verdict. Distinguish immediate decisions from options we can keep open.

Classify findings by consequence.

- P0 · credible data loss, serious privacy failure or an irreversible foundational error.
- P1 · probable major rework or an essential capability blocked.
- P2 · consequential performance, quality or maintenance problem.
- P3 · worthwhile refinement that can wait.

Distinguish likelihood from severity. Every P0 and P1 needs affected symbols or planning clauses, evidence, impact, resolution, milestone and exit test. Prioritize cost of reversal. Sort by fix before 00, fix before the dependent capability, experiment, monitor, postpone or eliminate. Do not freeze unrelated work.

## 14. Durable deliverables

Write real files into docs/audit/ in this project as you work. Keep reports linked, concise and free of duplicated text. Read and preserve earlier audit work if present. Avoid external writes and changes to production code, existing instructions, lockfiles, .agents/ or docs/capabilities/. Report any host-generated changes.

    docs/audit/
      README.md                 Entry point and evidence legend
      PROGRESS.md               Checkpoint, source revision, completed work and next action
      EXECUTIVE_ASSESSMENT.md   Founder decision and highest-impact corrections
      CURRENT_SYSTEM.md         Source map, data flows and measured baseline
      ARCHITECTURE.md           Recommended boundaries and evolution
      RESEARCH.md               Primary-source ledger and gaps
      DECISIONS.md              Alternatives, judgments and reversal conditions
      INVARIANTS.md             Properties and traceability matrix
      VERIFICATION.md           Runnable checks and missing verification
      PERFORMANCE.md            Baselines, resource model and scaling findings
      DESIGN_REVIEW.md          Observations, usability risks and acceptance criteria
      AGENT_WORKFLOW.md         Proposed corrections to implementation instructions
      RISKS.md                  Prioritized findings and dependencies
      IMPLEMENTATION_ORDER.md   Revised sequence, blockers and next build instruction
      IMPOSSIBLE.md             Actual failed targets and unresolved limits
      LOCAL_CHECKS.md           One consolidated handoff for the owner's PC
      capabilities/             One audit for each existing numbered filename 00–10
      experiments/              Reproducible scripts, synthetic inputs and compact results

Every capability audit needs its verdict, present behavior, missing research and requirements, mistaken assumptions, design and data implications, chosen approach, rejected alternatives, dependencies, budgets, failure cases, acceptance tests and release criteria. End with concrete replacement wording keyed to original section headings so the future implementer can apply the corrections without repeating this investigation. Avoid rewriting an unchanged brief.

Connect each major requirement to a source, decision, milestone, invariant, verification method and result or gap. Label evidence as reproduced here, externally supported, analytical estimate, unverified hypothesis or owner judgment. Distinguish evidence quality from recommendation confidence.

If a target fails, log it in docs/audit/IMPOSSIBLE.md with baseline, attempt, results, root cause, missing proof and next informative retry. Distinguish underspecification, missing checks, hardware limits, platform restrictions, algorithmic limits, model limits and insufficient evidence. No fictional failures or claimed impossibility without proof.

## 15. Work continuously and hand off only what requires the PC

Treat this as a single assignment. Do not ask the owner to send separate stage prompts, approve routine research, run ordinary tests for you or type “continue” between briefs. Use the available run time for work that changes decisions. Stop repeating experiments when the remaining uncertainty cannot be reduced here.

Save docs/audit/PROGRESS.md early and refresh it after each material finding or experiment. Include files written, outstanding work and the next concrete action. Continue automatically while the host permits. After an interruption resume from evidence already on disk, verifying changes since that snapshot. Do not pretend to run in the background or promise a runtime the platform cannot supply.

The target PC is Windows with Ryzen 5 5500, RTX 5060 and 16 GB RAM. Local path D:\Relic. AI Studio measurements describe that host only. Use web preview and available tooling wherever sufficient. For genuine PC-only verification, such as actual GPU behavior, packaged desktop integration, an installed extension or Windows-specific I/O, prepare one consolidated LOCAL_CHECKS.md. Continue all independent analysis while those items remain pending.

For each local check give an ID, exact decision blocked, why it cannot run here, required source snapshot and experiment files, safe copy-ready PowerShell, working directory, prerequisites, isolated synthetic setup, time and resource limits, expected output path, threshold, interpretation, cleanup and exactly what summary to return. Include any new scripts in experiments/. Never refer to a script you did not supply. Separate tests possible on the current checkout from future tests requiring a component to exist. Do not ask the owner to install unreviewed binaries, touch their main library or disclose private material. State “No PC checks required” if appropriate.

Include a short self-contained handoff for Codex to run only the pending local checks and return a compact evidence table. Identify the minimum files to transfer if the audit is still inside AI Studio. Keep literature-access gaps and subjective preferences separate. Do not ask Codex to redo the audit.

## 16. Founder verdict

Answer plainly. Would you authorize the existing implementation roadmap? Would you authorize Phase 00 today? Which parts exactly? What is the highest-risk wrong assumption? Rank the ten most consequential omissions if supported. Do not pad the list. Which decisions should change immediately and which should survive? What prior research materially changed your advice? What is overengineered, underestimated or missing? What should we refuse to build? What would increase capability without increasing interface complexity? Which proofs are still missing?

Assign each row 00 through 10 one verdict with conditions and evidence.

- APPROVED
- APPROVED WITH CONDITIONS
- REQUIRES EXPERIMENT
- REQUIRES REDESIGN
- DEFER

These verdicts evaluate implementation readiness. They never certify unbuilt features. Recommend an implementation order justified by dependencies. Include the precise first engineering assignment, tests, safeguards and stop condition. Do not execute it.

## 17. Completion standard

Check all eleven reviews against the original files. Verify direct links, experiment paths, referenced commands, status counts, numerical claims, and the absence of production edits. Identify unrun checks and all unresolved critical assumptions. No fabricated evidence, fake local performance, papers supposedly read without access or success inferred from documentation alone.

The audit is complete when the owner can make a defensible decision and the next agent can implement the first approved work without rediscovering the same engineering decisions. A verified blocker with a precise next experiment is useful. Length is not a quality measure.

Finish with one concise owner-facing response containing the decision on Phase 00, the highest-impact changes, a link or path to the audit index, checks completed versus pending, and any consolidated PC handoff. If the host limits the run, state exactly what remains in PROGRESS.md. No production changes, paid services or publishing.
