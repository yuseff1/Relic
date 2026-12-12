# Relic · common engineering contract

These decisions guide the ten builds. They are proposals until tested. Keep each change small enough to revert without losing a library. Never replace the application to make the roadmap easier.

## Baseline inspected at 2599dd5

| Current evidence | Implication |
| --- | --- |
| React 19 and Vite. src/canvas/CanvasEngine.ts draws a 2D canvas. src/components/liquid-glass/engine.ts shares a WebGL2 renderer with CSS fallback. | Retain these surfaces. Mount a DOM editor only during focused interaction. Draw lightweight previews for idle tools. Do not allocate a WebGL context per item. |
| src/types/relic.ts defines six ReferenceKind values. ReferenceItem combines geometry, metadata and source fields. src/core/search.ts constrains kinds and recognizes fit, arrange and clear. | Check filters, rendering, inspector, serialization, duplicate behavior and keyboard routing whenever adding a kind. Preserve existing search and commands. |
| src/App.tsx commitMutation updates history before the persistence attempt. src/core/storage.ts replaceWorkspaceReferences reads the workspace and puts each surviving item. Asset writes use a separate method. src/core/history.ts clones arrays and caps entries at 80. | Test failed writes and concurrency. Measure writes and history allocation before adding large objects. These are inspection findings, not proof of data loss. |
| IndexedDB database relic-library-v1, DB_VERSION 1, LibraryExportPayload schemaVersion 1 with data URLs. capture.ts truncates SHA-256 and has a fallback. | Keep old backups readable. Treat existing hashes as candidate matches. Verify bytes or a full digest before merging, deleting or relying on exact identity. Avoid whole-video buffers and base64 snapshots for large-media workflows. |
| App.tsx handleCaptureUrl derives the title from the path. InspectorSheet.tsx handles playback. Synthetic extraction has a separate path. | Reproduce URL-only captures and real media separately. Demo Studio is never persistence evidence. |

The planning baseline used an isolated Windows checkout. Bun 1.3.14 rejected the v2 lockfile. Bun 1.4.5 installed the frozen dependencies with scripts disabled. The eight existing tests passed. Type checking and Vite production build succeeded. Vite reported a 756.78 kB main JS chunk, 242.75 kB gzip, above its default warning threshold. No UI, storage reliability or capability performance is certified by this baseline.

## Evolution, in order of need

1. Fix mutations in 00. Keep the existing adapter. Add one atomic patch operation rather than a parallel database. Each operation carries workspace ID, operation ID, expected revision, changed references, optional assets and removed IDs. Read the previous touched values to derive the inverse in the transaction. Store a bounded receipt or use idempotent keys for ambiguous retries. A stale revision must never overwrite a later save. Dirty UI and committed data have distinct lifetimes.
2. Introduce source anchors in 01. Use a typed union for whole object, normalized rectangle, time range and text quote as each is needed. Identify source revision independently of position. Moving a poster cannot invalidate its crop. Replacing the poster can.
3. With the first editable result, add a versioned document keyed by workspace and object ID. Store only a compact descriptor in the spatial item. Minimum fields are capability ID, schema version, ordered input anchors, parameters, editable state reference and preview reference. Keep blobs separate. Do not add a table per idea upfront. Create a shared abstraction after two real users of it expose the same need.
4. Keep derived caches disposable. Key them by input content revision, normalization settings, operation version and parameter hash. Do not key by camera or location. Verify the workspace, revision and cancellation generation on job completion. Keep old output visible with a stale marker until replacement succeeds.
5. Implement operations as ordinary typed functions. Register a capability only when it needs menu discovery, using accepted input kinds, action, output version, required permissions and a lazy import. Missing tools must leave the saved preview, provenance, source and exportable data intact. Avoid a plugin marketplace or general code runtime.
6. For 10 expose a small set of tested functions to declarative composition. A model suggests an operation. The host checks it, resolves access and commits results. Absence of provider access must leave all existing local tasks working.

## One interaction model

The existing selection and bottom prompt define intentional scope. Nearby items may be suggested but never silently read. Show a compact scoped count and an inspectable list before a remote call. Keep search as the default. Do not reinterpret pasted links, text edits or search terms as mutating commands. Preview ambiguous actions and require explicit acceptance.

Use the current SelectionBar, PromptBar, InspectorSheet and camera utilities. Preserve the monochrome DESIGN.md palette, floating glass controls, authored SVGs and artwork colors. No new permanent navigation. Prevent common keyboard shortcuts from firing while typing. A focused DOM editor controls its inputs. Escape returns focus to the invoker. Canvas alternatives for keyboard and assistive technology must expose names, selection and actions. Offer temporary projections with exact restoration of the previous camera and item coordinates.

Use the project’s eight Fundamentals on every UI change. Also use apple-design and emil-design-eng. Consult gestures and interrupt-ui for canvas gestures, fix-layout-shift for asynchronous surfaces, animation-performance for frame issues and review-animations for changes in motion. Respect explicit activation rules. Read the relevant skill files rather than relying on their titles. If the owner rejects the result, follow AGENTS.md and preserve approved elements.

## Test and release gate

Run from the root in an isolated checkout or disposable browser profile. Review changed package scripts before installation. If installed dependencies already match, skip installation. Do not rewrite the lock to work around an old runtime.

```sh
npx --yes bun@1.4.5 install --frozen-lockfile --ignore-scripts
node tools/check-relic.mjs
npm run lint
npm test
npm run build
```

npm test currently covers src/core/*.test.ts only. Wire new suites into a documented command and verify discovery. Use a real browser runner for IndexedDB, canvas, media and focus. Local preview can use the installed Vite binary bound to 127.0.0.1. AI Studio may lack extension, native, filesystem or browser automation access. Mark host-only tests pending until a capable environment verifies them.

- **Data.** Start with a synthetic v1 library. Run capture, inspect, undo, redo, reload, export, fresh-profile restore and workspace switch. Force transaction abort and quota failures. Test with network disabled after loading the app. A cold offline launch is a separate capability.
- **Design.** Compare matching camera and fixtures at 360×800, 1280×720 and 1920×1080. Check 125% and 200% zoom, keyboard, reduced motion, long text and failed media. Verify glass fallback, contrast over media, no clipping or layout jumps. Keep evidence private. Include a short reproducible path if screenshots are unavailable.
- **Performance.** Fix the seed, assets, hardware, browser and viewport. Warm up once, run five 10-second pans at 100, 10k and 100k records with a fixed visible set, then vary visible density separately. Report median run, p95 frame interval, long tasks, memory where available and cold versus warm search. Compare identical workloads. Target 60 Hz and p95 warm search under 200 ms. Investigate a repeatable >10% regression. Treat the targets as unverified until measured. Record the main gzip delta and ensure unused specialists are absent from initial requests.
- **Privacy.** Test with synthetic canaries in an unselected reference and a second workspace. Inspect requests, exports and logs. Zero paid requests by default. Importers parse data only. Remote use needs scope, provider, estimate or cap, and user consent. Never add keys to browser source. Never upload test artifacts from a real library.
- **Recovery.** Disable the feature entry point, cancel pending jobs, preserve stored documents and reopen the last readable view. Never downgrade a database in place or erase user data as rollback. Test a backup on a separate origin/profile before destructive migrations. Verify an interrupted upgrade leaves the prior data readable.

A feature passes when the scoped behavior, failure cases and common checks pass. Record explicit exceptions and evidence gaps. A test skipped for lack of access cannot be counted as a pass.
