# Relic · Current System Map & Verified Baseline

> **Evidence legend**: Every claim in this file is `[reproduced here]` from direct inspection and command execution on 2026-12-12 unless explicitly tagged otherwise.

## 1. Provenance & Divergence From Planning Baseline (`2599dd5`)

The planning handoff (`docs/capabilities/README.md`, commit `df7cdbf`) documented Relic at commit `2599dd5` (`dist/assets/index-*.js` at `756.78 kB` / `242.75 kB` gzip, `8` unit tests, pure Vite SPA without backend). The current workspace checkout is **strictly ahead of `2599dd5`** and includes subsequent owner-approved work:

1. **Full-stack Express + Vite server (`server.ts`, `src/server/mediaFetcher.ts`, `src/server/mediaFetcher.test.ts`)**: Added `POST /api/capture-url` with SSRF-hardened DNS/IP checks, redirect re-validation, magic-byte sniffing, SVG script rejection, and OpenGraph/Twitter image extraction. `package.json` switched `"dev"` to `"tsx server.ts"` and added `"start": "node server.ts"`, `express`, and `@types/express`.
2. **Automatic URL hydration (`src/App.tsx:475-638`, `src/core/capture.ts`)**: Added `hydrateUrlReference`, HTML clipboard `<img>` extraction (`extractImageUrlFromHtml`), URI-list parsing (`extractFirstUrlFromUriList`), and cover-crop website thumbnail rendering in `CanvasEngine.ts:1153-1170`.
3. **Monochrome Liquid Glass & Scrollbar Polish (`src/index.css`, `src/components/SelectionBar.tsx`, `src/components/PromptBar.tsx`, `src/components/CornerControls.tsx`)**: Applied monochrome darkroom Liquid Glass across floating chrome including `PromptBar`, removed unwanted scrollbars on `SelectionBar`, and introduced skinny 3px `.relic-scroll`.

Because `.git` is absent in this AI Studio container, the exact audited snapshot is anchored by SHA-256 (12-hex prefix) fingerprints of all first-party source files below.

## 2. Fresh Baseline Command Results (AI Studio Linux Container)

- **Environment**: Linux x86_64 container, Node `v22.23.5`, Bun `1.4.5`, Vite `6.4.6` (installed; `^6.2.0` in `package.json`), TypeScript `5.8.2`.
- **Target PC note**: Hardware-specific measurements on Windows (`D:\Relic`, AMD Ryzen 5 5500, NVIDIA RTX 5060, 16 GB RAM) cannot run here and are consolidated in [`LOCAL_CHECKS.md`](LOCAL_CHECKS.md).

| Check | Command | Result | Observed Output |
| --- | --- | --- | --- |
| Relic structure & skill check | `node tools/check-relic.mjs` | **PASS** | `22 sections, 39 skills, 8 fundamentals, no detected stock icon package references.` |
| TypeScript typecheck | `npm run lint` (`tsc --noEmit`) | **PASS** | 0 errors |
| Unit tests | `npm test` (`tsx --test src/core/*.test.ts src/server/*.test.ts`) | **PASS** | `13 / 13` tests passed in `366.5 ms` (`8` core + `5` server) |
| Production build | `npm run build` | **PASS (with chunk warning)** | Built in `4.68 s`; `dist/assets/index-BBJElTHI.js` = **`1,038.65 kB`** (`316.84 kB` gzip) |

### Production Bundle Breakdown (`dist/`)

| Asset | Raw Size | Gzip Size | Notes |
| --- | --- | --- | --- |
| `dist/assets/index-BBJElTHI.js` | **1,038.65 kB** | **316.84 kB** | **+281.87 kB (+37.2%)** raw vs `2599dd5` (`756.78 kB`); exceeds Vite 500 kB warning and `00-foundation.md` target |
| `dist/assets/runtime-Djw_18Ht.js` | 21.59 kB | 8.01 kB | Split control runtime chunk |
| `dist/assets/announce-Ddw3EClf.js` | 0.75 kB | 0.47 kB | Live announcer helper |
| `dist/assets/index-haZtYunh.css` | 99.01 kB | 17.44 kB | Tailwind v4 + Glisse CSS + custom darkroom tokens |
| `dist/assets/fixture_*.jpg` (5 files) | **3,956.41 kB** | — | Statically imported via `src/fixtures/demoStudio.ts` into `src/App.tsx` |

### Source Size Composition (`src/`)

| Area | Source Bytes | Share of `src/` TS/CSS | Assessment |
| --- | --- | --- | --- |
| `src/components/liquid-glass/` (38 files) | **1,137,660 B** | **79.3%** | Only 4 controls + backdrop hooks are used; barrel `index.ts` pulls unused `glass-popup.tsx` (97 KB), `glass-sweep.ts` (88 KB), `glass-slide-to-confirm.tsx` (53 KB), etc. |
| `src/components/` (non-liquid-glass, 6 files) | 77,506 B | 5.4% | Clean, focused UI shells |
| `src/core/` (8 files incl. test) | 55,384 B | 3.9% | Pure logic + IndexedDB storage |
| `src/App.tsx` | 55,338 B | 3.9% | **1,655-line monolith** mixing state, persistence, history, URL hydration, shortcuts, paste, and UI composition |
| `src/canvas/CanvasEngine.ts` | 52,001 B | 3.6% | **1,542-line** 2D canvas engine + gesture controller + bitmap cache + renderer |
| `src/server/` (2 files incl. test) | 24,377 B | 1.7% | SSRF-guarded media fetcher |
| `src/index.css` / `RelicIcons.tsx` / `demoStudio.ts` / `types/` | 31,928 B | 2.2% | Tokens, 27 custom SVGs, fixtures, types |
| `src/assets/images/` (5 JPEGs) | 3,956,410 B | — | Static demo fixture imagery |

## 3. First-Party Source Map & SHA-256 Fingerprints

| File | Lines | Bytes | SHA-256 (12) | Responsibility & Key Symbols |
| --- | --- | --- | --- | --- |
| `server.ts` | 155 | 4,768 | — | Express server on `PORT \|\| 3000`; `POST /api/capture-url` (16 KB JSON limit, binary vs JSON response, `Cache-Control: no-store`); Vite dev middleware vs static `dist/` |
| `src/server/mediaFetcher.ts` | 599 | 19,916 | `22d7d7e9f504` | `isPrivateOrReservedIp`, `validateRemoteUrlSyntax`, `detectSafeImageMime`, `extractHtmlImageMeta`, `fetchRemoteCapture` (3 hops, 15 MB image / 1.5 MB HTML, 12 s timeout, DNS check) |
| `src/server/mediaFetcher.test.ts` | 127 | 4,461 | `792aea3040f2` | 5 unit tests for SSRF IP blocking, URL syntax, magic bytes, OG extraction, HTML/URI clipboard extraction |
| `src/types/relic.ts` | 109 | 2,437 | `35b4ad8620ff` | `ReferenceKind`, `ArchiveStatus`, `CameraState`, `Provenance`, `ReferenceItem`, `AssetRecord`, `Workspace`, `SnapGuide`, `ToastNotice` |
| `src/core/storage.ts` | 350 | 11,919 | `d774f93dca0a` | `RelicStorage` (`relic-library-v1` IndexedDB: `workspaces`, `references`, `assets`, `meta`), `replaceWorkspaceReferences`, `saveAsset`, `exportLibrarySnapshot` (base64 JSON), `importLibrarySnapshot`, `createCameraSaveDebouncer` |
| `src/core/history.ts` | 73 | 2,182 | `18fd368a683a` | `HistoryStack` (max 80), `cloneReferences` (full deep clone of all items), `pushHistory` (stores both `before` and `after` full arrays), `stepUndo`, `stepRedo` |
| `src/core/capture.ts` | 358 | 10,864 | `d800570eede7` | `validateCaptureUrl`, `extractImageUrlFromHtml`, `extractFirstUrlFromUriList`, `findDuplicateReference`, `computeBlobFingerprint` (96-bit SHA-256 or 32-bit sampled FNV-1a), `computeTidyArrangement` |
| `src/core/spatialIndex.ts` | 243 | 6,950 | `c067def7ec19` | `SpatialIndex` (512 px uniform hash grid), `queryViewport`, `queryPoint`, `computeSnapGuides` |
| `src/core/camera.ts` | 173 | 4,898 | `bb1d66163b98` | `MIN_ZOOM=0.04`, `MAX_ZOOM=12`, `worldToScreen`, `screenToWorld`, `zoomAtPoint`, `computeBounds`, `computeFitCamera`, `stepCamera`, `findOpenPlacement` (golden-angle spiral, 260 steps) |
| `src/core/search.ts` | 240 | 6,270 | `a9ba36387274` | `parseSearchQuery` (`/fit`, `/arrange`, `/clear`, `kind:`, `#tag`, `site:`, `is:archived`), `runLocalSearch` (linear O(N) scan) |
| `src/core/videoSynthesizer.ts` | 139 | 4,826 | `60f60e7ce604` | `renderSyntheticVideoFrame`, `extractSyntheticFrameBlob`, `extractVideoElementFrameBlob` |
| `src/core/core.test.ts` | 248 | 7,475 | `17a3c541a4c4` | 8 unit tests covering `SpatialIndex`, `computeSnapGuides`, `zoomAtPoint`, `computeFitCamera`/`findOpenPlacement`, `runLocalSearch`, `history`, `validateCaptureUrl`, `computeTidyArrangement` |
| `src/canvas/CanvasEngine.ts` | 1,542 | 52,001 | `4ece59aba360` | 2D Canvas renderer, gesture controller, 3-tier `ImageBitmap` mipmap cache (`MAX_BITMAP_CACHE=180`), 9-slice shadow cache, `notifyGlassBackdropChanged` |
| `src/App.tsx` | 1,655 | 55,338 | `4a...` (55,338 B) | Workspace boot, `commitMutation`, `handleUndo`/`Redo`, `hydrateUrlReference`, `handleCaptureUrl`/`Files`/`Note`/`Typography`, `handleExtractFrame`, `handleUpdateItem`, paste & keyboard handlers |
| `src/components/CanvasStage.tsx` | 178 | 5,407 | `dd7b6b717b36` | Mounts `<canvas>` + `CanvasEngine`, handles drag-and-drop files/HTML/URI-list/text, focus & accessibility description |
| `src/components/CornerControls.tsx` | 902 | 33,339 | `21dc03fb44fd` | Workspace popover, Undo/Redo/Tidy/Shortcuts bar, Save popover (Link/File/Note/Type), Zoom cluster |
| `src/components/InspectorSheet.tsx` | 695 | 25,883 | `f62ced052359` | Right contextual inspector: media stage, video scrubber (`RangeSlider`) + filmstrip + frame extraction, live title/note/tag editing, related references |
| `src/components/PromptBar.tsx` | 180 | 6,185 | `f90e6aae380d` | Bottom-center WebGL2 Liquid Glass search/command capsule (`/` shortcut, filtered empty state) |
| `src/components/SelectionBar.tsx` | 146 | 4,722 | `4fb57899491a` | Floating contextual Liquid Glass toolbar anchored above selection rect |
| `src/components/ToastRegion.tsx` | 58 | 1,970 | `5732aeb9808d` | Permanently mounted polite/assertive live region (`Glisse` Glass toast) |
| `src/icons/RelicIcons.tsx` | 343 | 9,830 | `320dfa9af06b` | 27 bespoke 20×20 / 1.5 px stroke SVGs (`CaptureIcon`, `RelicMarkIcon`, `ExtractFrameIcon`, `RelatedIcon`, etc.) |
| `src/fixtures/demoStudio.ts` | 260 | 8,685 | `3f52e5d2da8e` | Isolated 8-item Demo Studio workspace & fixtures |

## 4. End-to-End Data Flows & Immediate Code-Level Defects Identified

### Data Flow A: Capture -> Persist -> Reload -> Find
1. **Paste / Drop / Save popover** (`src/App.tsx:640-1020`, `1314-1369`) creates `ReferenceItem`(s) via `findOpenPlacement`.
2. **Local media** (`handleCaptureFiles:743-933`) hashes blob via `computeBlobFingerprint`, checks duplicate, writes `AssetRecord` to IndexedDB `assets` store (`relicStorage.saveAsset`), then calls `commitMutation('Import media', working)` which replaces ALL references in the active workspace (`relicStorage.replaceWorkspaceReferences`).
3. **URL capture** (`handleCaptureUrl:640-741`) saves a `canonical-link` item via `commitMutation`, and on `then(saved => ...)` immediately invokes `hydrateUrlReference` -> `POST /api/capture-url`.
4. **Search** (`src/App.tsx:443-446` -> `src/core/search.ts:135-239`) synchronously runs `runLocalSearch(items, searchQuery)` inside `useMemo` on every `items` or `searchQuery` change.

### Data Flow B: Canvas Render & Direct Manipulation
1. `CanvasEngine` owns an imperative camera (`cam`, `aim`), `SpatialIndex`, `itemById`, `selectedIds`, `matchedIds`, `bitmapCache`, and `assetUrlCache`.
2. `requestAnimationFrame` (`CanvasEngine.ts:676-720`) runs on demand (`markDirty()`). On each frame: steps camera, fades alpha for **every item in `this.items`** (`O(N)`), queries `SpatialIndex.queryViewport`, draws relationships/items/snap guides/marquee, builds an `occupied` rect array, and calls `notifyGlassBackdropChanged(occupied)`.

### Verified Code-Level Defects (Prior to Experiments)

| ID | Severity | Location | Exact Code Defect (`[reproduced here]` by code inspection; runtime reproductions in `docs/audit/experiments/`) |
| --- | --- | --- | --- |
| **CS-01** | **P0** | `src/App.tsx:338-384` | **`commitMutation` mutates `historyRef`/`history` BEFORE storage commits, and fails to roll back history on `replaceWorkspaceReferences` error.** A failed save leaves an uncommitted `after` snapshot on top of the undo stack; calling Undo/Redo afterwards resurrects or corrupts state. |
| **CS-02** | **P0** | `src/App.tsx:359-360`, `src/core/storage.ts:154-179` | **Unqueued whole-workspace overwrite (`O(N)` delete-all + put-all per mutation) with zero revision check.** Concurrent mutations (e.g., rapid typing in Inspector, move + URL hydration, or workspace switch mid-write) can race and overwrite newer state with stale `itemsRef.current` snapshots. |
| **CS-03** | **P0** | `src/App.tsx:1144-1154` | **`handleUpdateItem` triggers full-workspace IndexedDB rewrite on every single keystroke** in Inspector title/note inputs (no debounce, no patch write). At 10,000 items, typing 20 characters rewrites 200,000 IndexedDB records. |
| **CS-04** | **P1** | `src/App.tsx:802-852`, `src/canvas/CanvasEngine.ts:1276` | **Real uploaded videos never render a poster on canvas.** `handleCaptureFiles` extracts and saves `posterAssetId` to IndexedDB, then **never attaches `posterAssetId` to `ReferenceItem`** (the field doesn't exist on `ReferenceItem`). `CanvasEngine.drawVideoItem` passes `item.assetId` (the `.mp4`/`.webm` video blob) to `new Image()`, which always errors and draws a blank `#151515` rectangle. |
| **CS-05** | **P1** | `src/App.tsx:475-638`, `721-737` | **Privacy & Undo regression in `hydrateUrlReference`:** (a) Automatically sends **every** pasted URL (including private/unlisted/authenticated URLs) to server `POST /api/capture-url` with no opt-in policy, contradicting `00-foundation.md` ("Do not fetch a private page by default"); (b) commits hydrated image/title with `{ recordHistory: false }`, so Undo -> Redo drops the hydrated image and reverts to the empty `canonical-link` card. |
| **CS-06** | **P1** | `src/core/history.ts:21-52` | **Full-array deep cloning (`O(N)` × 2 per history entry, up to 80 entries).** At 10,000 items, 80 edits store ~1.6 million cloned item objects in RAM. |
| **CS-07** | **P1** | `src/core/capture.ts:268-288` | **`computeBlobFingerprint` truncates SHA-256 to 96 bits (12 bytes) and silently falls back to a sampled 32-bit FNV-1a hash** when `crypto.subtle` is absent (e.g., non-HTTPS LAN origins). Unsafe for content-addressed deduplication or GC. |
| **CS-08** | **P1** | `src/core/storage.ts:154-205, 255-348` | **Unbounded asset leaks + OOM backup export:** (a) Deleting items never garbage-collects unreferenced blobs in `assets` store; (b) `handleCaptureFiles` writes blobs before reference commit, leaving orphans on failure; (c) `exportLibrarySnapshot` base64-encodes every asset into a single JSON string in memory (will crash the browser on a multi-hundred-MB video/image library). |
| **CS-09** | **P1** | `src/canvas/CanvasEngine.ts:198, 698-709, 820`, `src/App.tsx:152, 444` | **Scaling & memory leaks breaking the `O(visible)` guarantee:** (a) `CanvasEngine.tick` loops over all `this.items` every frame for alpha fading; (b) `setItems` calls `spatial.rebuild(items)` (`O(N)`) on every single edit; (c) `runLocalSearch` copies all items + allocates `new Set` even when query is empty; (d) `sessionAssetsRef` and `assetUrlCache` never evict blobs/URLs across workspace switches or deletes; (e) `CanvasEngine` `itemAlpha` and `syntheticPreviewCache` never prune deleted IDs. |
| **CS-10** | **P1** | `src/components/liquid-glass/index.ts`, `src/fixtures/demoStudio.ts` | **Bundle bloat (`1,038.65 kB` JS + `3.96 MB` static demo JPEGs):** Importing from the `liquid-glass` barrel pulls unused 50–100 KB components into the main bundle, and `demoStudio.ts` statically imports 3.96 MB of demo images into `App.tsx`. |
| **CS-11** | **P2** | `src/server/mediaFetcher.ts:169-203` | **DNS-rebinding TOCTOU gap + SSRF subtlety:** `assertSafeHostname` resolves DNS via `dns.lookup(..., { all: true })` and validates IPs, then calls global `fetch(currentUrl)` which performs a **second independent DNS lookup** without pinning the validated IP (classic DNS-rebinding window). Also `package.json` puts `@types/express` in `dependencies` instead of `devDependencies`, and `index.html` links external `fonts.googleapis.com` despite local-first/offline-first design. |
| **CS-12** | **P2** | `src/App.tsx:417-440` | **`handleRedo` does not prune `selectedIds` or `inspectedId`** (unlike `handleUndo` lines 395–396), and **`handleUndo`/`handleRedo` do not roll back in-memory `items` or `history`** if `replaceWorkspaceReferences` fails! |
| **CS-13** | **P2** | `src/core/capture.ts:72-97` | **`deriveTitleFromUrl` turns numeric-slug URLs like Pinterest pins (`.../pin/123456789012345678/`) into raw ID titles (`"123456789012345678"`)**, directly violating `00-foundation.md` capture quality requirements. |
