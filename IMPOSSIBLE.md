# Open performance experiments

2026-12-13 · OPEN · local Windows run based on f01f75e. [Reproduction and methodology](docs/foundation/WINDOWS_PERFORMANCE.md). These are measured misses and missing checks, not physical limits.

| Goal | Evidence | Diagnosis and next experiment |
| --- | --- | --- |
| 1M build 16 ms, existing gate 85 ms | Five-pair median 129.19 ms. Last run 188.12 ms, including 96.83 ms before finish. Overlapping 1M results took 22.16 ms p95. | Missing check for independent cost of seeded generation vs insertion. Replay a recorded box stream and compare incremental folder updates, retaining the inclusive test. |
| Batch under 0.5 ms | 4.041 ms total for 50, 0.081 ms per edit. | Underspecified units. Gate both. Measure a distribution of batches with equal transaction semantics. |
| Single edit below 0.1 ms p95 and 1 ms p99 | At 250k rows 0.396 and 19.265 ms, max 61.614 ms. | Missing check for checkpoint and OS flush stalls. Trace each commit with disk events. No WAL change accepted. |
| Search below 0.8 ms and viewport below 0.1 ms p95 | 6.989 and 0.479 ms at 250k. | Missing phase measurements. Compare query plans, BM25 ranking time and row decoding across varied terms with identical ranking and recall. |
| Entry below 150,000 bytes | Vite entry 419,164 bytes. Separately bundling a createRoot smoke example with minified esbuild produced 222,694 bytes. | Missing startup waterfall. Compare total initial transfer, parse, execution and first interaction. Moving React to another filename alone earns no improvement. |
| Frame p95 8.33 ms, idle CPU below 0.5%, real folder entry below 16 ms | Runtime entry 1.352 ms p95 in fake IndexedDB. No browser timing. | Missing check. Native hosts need compilation, interactive approval, real app shader, input, decoding, memory, focus and presentation measurements. |
| Isolation and retention | Job test 12 ms, four exited. WSL status only. Unbounded history and idempotency maps require review. | Missing check. Require OS isolation verification and a long-session retention test before claiming safe execution or bounded memory. Keep shell disabled. |
## Windows x64 desktop 0.1.0, 2026-12-13

Ryzen 5 5500, 15.9 GiB RAM, RTX 5060, Windows build 26300. See [desktop guide](docs/foundation/DESKTOP_WINDOWS.md) for reproduction. These are local results with a synthetic folder, one note and one PNG. Hidden WebView2 windows can throttle presentation and timers. Neither a hardware limit nor user-visible frame time follows from these numbers.

| Metric in ms | Fresh profile n=1 | Warm p50 | p95 | p99 | Max |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rust main through session readiness and verifier IPC | 4124 | 871 | 918 | 918 | 918 |
| Web document clock at that signal | 3769.9 | 409.2 | 439.1 | 439.1 | 439.1 |
| Two-object runtime query | 0.7 | 0.6 | 0.9 | 0.9 | 0.9 |
| SHA-256 via Rust including bridge | 323.5 | 333.1 | 386.5 | 386.5 | 386.5 |
| TS streaming reference | 375.6 | 363.4 | 396.4 | 396.4 | 396.4 |
| Process creation through all checks and exit | 5963 | 1659 | 1759 | 1759 | 1759 |

12 same-profile restarts. Nearest-rank percentiles collapse to the maximum at this sample size. Use tools/desktop-stats.ps1 -Runs <profile>/runs.jsonl. OS caches were not flushed. The fresh run includes migration tests after readiness. The host clock starts inside main and includes verifier chunk loading. No visible first-frame measurement.

- **Launch and frames.** 250 ms cold, 100 ms warm and 150 ms usable remain unproven. Roughly 460 ms of the median warm path is outside the document clock. Profile WebView2 creation, JS parse, IDB hydration and actual presentation individually with ETW. Compare a visible window under simultaneous decoding and indexing. Measure actual input, CPU and GPU timelines before claiming 8 ms input, 10 ms visible search, 4 ms navigation, 120/240 Hz or 4.17/8.33 ms frame percentiles.
- **Memory and CPU.** A stable seven-process tree sampled over 10.22 s during a hidden idle interval used 0.0382% of machine CPU. Private commit went from 260.08 to 254.09 MiB and summed working sets from 433.73 to 427.98 MiB, which can count shared pages multiple times. The Rust host alone ended near 5.1 MiB private, so the 100 MB goal requires work in WebView2. Check GPU allocations and renderer retention separately. Active 400 MB and continuous 24-hour stability remain open.
- **Hashing.** A 17 MiB + 1 byte zero Blob, Rust first, TS second, one pair per restart. The fixed-order difference is too small to justify moving capture. Compare randomized order on real videos with a native file handle and bounded concurrent I/O. Rust already writes the backup while computing its digest.
- **Reliability.** All 96 seeds from 20260413 through 20260508 passed the two suites of 6,500 and 4,000 generated operations per seed. The memory, IndexedDB bridge and SQLite differential tests run outside the packaged desktop. Each fresh Windows probe checked 1,000 aborted transactions against a disposable restored database. No OS crash or power-loss claim. Test forced termination during commit and full-disk behavior separately. Corrupt media and provenance were rejected, the original restored bytes verified, and duplicate import blocked.

### Remaining benchmark gates

Before and after are separate single benchmark runs, with no causal speedup or regression claim. The overall Windows runner exited 1. The 1M flat index went from 132.96 to 120.02 ms against 85 ms, with a 10 ms research target. Finish alone cost 54.89 ms. Separate generated input from insertion and replay real folder deltas. The 50-edit batch went from 2.003 to 2.240 ms against 0.5 ms total. Its 0.045 ms per edit does not satisfy the total limit. Test WAL checkpoint timing with unchanged durability. The production entry increased from 419,164 to 419,648 bytes against 420,000 after deferring backup code.

The separate SQLite WAL workload on 250k rows measured 10,000 edits at 0.209/0.469/22.026/52.61 ms p50/p95/p99/max. Baseline p95/p99 were 0.346/11.992 ms. FTS p95 rose from 6.032 to 11.205 ms and R-tree viewport p95 from 0.401 to 0.458 ms. The 0.05/1 ms edit, 0.5 ms search and 0.05 ms database viewport goals remain open. Alternate identical runs and capture query plans, page misses and flush stalls before attributing the differences. No SQLite code runs on the desktop capture path.

The desktop comparison harness still lacks its visible WebView2 and Electron workloads. The isolation harness cannot verify filesystem or network separation from WSL status. Both returned 2. No privileged execution enabled. The packaged offline check used WebView2 resolver and proxy flags scoped to a disposable process, without disconnecting the PC.


## Windows 0.1.2 · 2026-12-14

[Paired startup and memory runs](docs/foundation/STARTUP_WINDOWS.md) measured 782 ms fresh and 571 ms reused to the verifier. Visible cold/warm targets of 250/100 ms remain unverified. Idle private commit was 244.57 MiB against a 100 MB goal. Trace WebView2 startup, first presentation and GPU allocations. Search index heap fell 57% in isolation.

## [2026-12-14] Atlas · held-out visual similarity

- **Status:** OPEN
- **Diagnosis:** model-ceiling
- **Model / Harness:** Deterministic Atlas v1, tools/atlas-ballot.ts, tools/atlas-score.ts and Windows release 0.1.7.
- **Goal:** At least 24/30 human triplet decisions and strictly more than Color. Default off until both pass.
- **Prompt used:** Build a local visual tree without models or network access, preserve layout, verify human agreement and latency.
- **Context:** f01f75e plus local changes. See docs/foundation/ATLAS_WINDOWS.md and src/atlas/model.ts.
- **Failing check:** Independent ballot v1 scored 18/30 against 14/30 Color. The website anchor scored 2/6. All 10,626 five-point weight mixes on these five distances peaked at 21/30 in-sample. An exact ranking search found a symmetric upper limit of 27/30 on this ballot. The descriptors are the likely bottleneck. A 53 ms slowest persistent lookup occurred despite 30.6 ms pooled p95. Screen presentation under 50 ms has not been verified.
- **Next time, try:** Test line alignment and multiscale layout blocks against this development set, freeze weights, then require a fresh blind ballot on unseen references. Measure click to first presented tree independently of worker latency. Keep the existing flag off by default.

## [2026-12-15] Trust Hardening & Local-First Creative Direction · Linux Container Update

- **Status:** PARTIAL (Browser/Node verified; Windows native + blind human evaluation OPEN)
- **Verified in Linux container (Node `v22.23.5`, headless Chromium):**
  - Production entry chunk reduced to `418,186 bytes` (`dist/assets/index-DA6LqNDW.js <= 420,000 B` gate) via lazy loading `captureAsyncOps.ts`, `creativeOps.ts`, `directionRenderer.ts`, `CreativeDirectionInspector.tsx`, and `importDirectory.ts`.
  - Bounded runtime idempotency caches (`<= 2,000` entries) in `indexedDbBridge.ts` and `storagePort.ts`.
  - NDJSON v2 backup trailing `manifest` (counts + SHA-256 digest) + atomic single-transaction `restoreBrowserLibrary` verified against mid-stream truncation and corruption (`trust.test.ts`).
  - Context assembly verified `O(|selected| + |confirmedRules|)` from `100` to `100,000` library items (`creativeWorkflow.test.ts`); 10,000-operation interleaved agent/runtime/cancellation/undo fuzzing passed (`aiHarness.test.ts`).
  - Full automated suite `81 / 81` passing; headless SQLite agent workflow passing (`integrityOk: true`); live headless Chromium walkthrough + IndexedDB reload verified with `0` console/page errors and `0` unauthorized outbound network requests.
- **Still OPEN (requires Windows PC / human studio evaluation — see `LOCAL_HANDOFF.md`):**
  - Native Rust/Tauri v2 build, WebView2 visible cold/warm launch & memory (`250/100 ms`, `100 MB` idle), and RTX 5060 `120 Hz` GPU frame pacing.
  - OS-level process/filesystem/network isolation (`exec.shell` remains hard-blocked with `ISOLATION_UNAVAILABLE`).
  - Atlas remains experimental and off by default (`18/30` vs `24/30` target).
  - Pre-registered 30-comparison blind human evaluation of Relic Creative Direction output vs. generic prompt baseline (`docs/foundation/CREATIVE_EVAL_PROTOCOL.md`).

