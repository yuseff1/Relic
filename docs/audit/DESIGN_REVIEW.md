# Relic — Live Design, Interaction & Accessibility Review

**Scope**: Live rendered audit of the current Relic application (`http://localhost:3000/` and `http://localhost:3000/?demo=1`) plus architectural usability analysis across all 11 capability briefs (`00–10`) at `10`, `1,000`, `100,000`, and `1,000,000` items.
**Aesthetic Baseline Preserved**: Owner-approved darkroom monochrome Liquid Glass (`#101010` canvas, `#f2f2f2` ink, dark neutral glass capsules, zero amber accent). This review fixes real craft, legibility, motion, and accessibility defects **within** that approved aesthetic rather than proposing a stylistic pivot.
**Skills Applied**: `better-ui`, `better-typography`, `better-colors`, `better-accessibility`, `better-layout`, `better-writing`, `better-motion`, `better-interface`, `apple-design`, `emil-design-eng`.
**Evidence File**: [`docs/audit/experiments/results/exp-03-browser-ui.json`](experiments/results/exp-03-browser-ui.json) (`reproduced here` in headless Chromium via `playwright-cli`; `0` console errors, `0` console warnings across all tested flows).

---

## 1. Executive Summary of Rendered Findings

The current Relic interface has a genuinely strong visual identity on desktop (`1920×1080`): the darkroom `#101010` void, quiet monochrome typography, floating Liquid Glass corner capsules, and calm empty state ("Paste a link or drop a file") feel far closer to a studio tool than generic SaaS chrome.

However, live browser testing across `360×800`, `640×360` (200% zoom), `1280×720`, and `1920×1080` exposed **9 concrete interaction, legibility, and accessibility defects** that must be resolved in Phase 00 before adding capability panels (`01–10`):

| ID | Severity | Fundamental | Defect (`reproduced here`) | Root Cause / Location |
| --- | --- | --- | --- | --- |
| **UI-01** | **P1** | `better-layout`, `better-interface` | **Selection Bar bisects item caption**: When a card sits near the top of the viewport (e.g., `Internationale Grafik Ausstellung 1962` at `1280×720`), the Selection Bar flips below the card and sits directly on top of the canvas-drawn title caption, slicing the text horizontally. | `src/components/SelectionBar.tsx` flips to `bottom + 12` without clearing the canvas caption band (`~24 px` below card bottom) drawn by `CanvasEngine.ts`. |
| **UI-02** | **P1** | `better-colors`, `better-ui` | **Inspector backdrop bleeds canvas text through Notes**: At `1280×720`, the right-hand Inspector sheet (`404×562 px`) sits over the `On Spatial Memory` card; its translucent dark surface lacks sufficient opacity/blur, so canvas article copy bleeds visibly behind the `Notes` textarea. | `src/components/InspectorSheet.tsx` surface opacity/backdrop filter is too sheer over high-contrast canvas typography. |
| **UI-03** | **P1** | `better-layout` | **Initial `1280×720` Demo Studio camera (`85%`) overlaps HUD**: Fresh load of `/?demo=1` at `1280×720` starts at `85%` zoom where the top poster clips the top edge, `Demo Studio 8` clips the top-left of `Concrete Atrium`, and the bottom `Ag` and `On Spatial Memory` cards sit behind the PromptBar. | `src/App.tsx` / `src/fixtures/demoStudio.ts` / `src/core/camera.ts` (`computeFitCamera` uses `usableH = vh - 196` and fixed initial zoom rather than fitting within safe chrome margins). |
| **UI-04** | **P1** | `better-accessibility` | **Escape from Inspector drops focus to `<body>` & title `<input>` has no accessible name**: Closing Inspector via `Escape` leaves `document.activeElement === BODY` instead of restoring focus to the triggering control or canvas; Inspector `<aside role="dialog">` lacks `aria-modal` clarity and its Title `<input>` reports `aria-label: null`. | `src/components/InspectorSheet.tsx` does not store/restore `previousFocusRef` on unmount and renders a bare `<input>` without `aria-label` or `<label htmlFor>`. |
| **UI-05** | **P1** | `better-accessibility`, `better-motion` | **Save Popover mode switcher lacks ARIA tab semantics and lags visually**: Link / File / Note / Type buttons render zero `role="tablist"` / `role="tab"` / `aria-selected` attributes (`tabs: []` in DOM audit). On click (`Link → Type`), the sliding indicator pill lags mid-travel straddling `Note` and `Type` at `200 ms`. | `src/components/SavePopover.tsx` uses plain buttons with an uncoupled sliding highlight transition. |
| **UI-06** | **P1** | `better-motion`, `emil-design-eng` | **6 simultaneous live `<canvas>` contexts (5 WebGL Liquid Glass + 1 Canvas 2D)**: Even idle with 5 chrome pills, Liquid Glass mounts 5 WebGL canvases (`191×86`, `159×90`, `105×93`, `177×93`, `576×93`). Wheel-pan `rAF` in headless Chromium (SwiftShader) hit `133.2 ms` p95 / `1,266.6 ms` max (`11/24` frames > `16.7 ms`). Needs hardware verification on RTX 5060 (`LOCAL_CHECKS.md`) plus shared-context or CSS-fallback-while-panning architecture. | `src/components/liquid-glass/glass-layer.tsx` & `engine.ts` allocate per-capsule WebGL layers + backdrop capture. |
| **UI-07** | **P2** | `better-layout`, `better-accessibility` | **200% zoom (`640×360` CSS px) loses canvas items off-screen**: HUD capsules reflow cleanly without overlap (`promptOverlapsSave: false`, `promptOverlapsZoom: false`, `horizontalOverflow: false`), but resizing the viewport does not preserve the camera center/content visibility, leaving a pure `#101010` empty void. | `src/canvas/CanvasEngine.ts` resize handler updates backing store without maintaining world-space viewport center or offering an automatic fit on breakpoint change. |
| **UI-08** | **P2** | `better-typography`, `better-layout` | **Mobile (`360×800`) PromptBar placeholder clips mid-character**: `"Search references, #tags, kind:video, or /fit"` truncates abruptly at `kind:videc` with no responsive short placeholder or horizontal fade. | `src/components/PromptBar.tsx` uses a single 45-character placeholder string across all viewport widths. |
| **UI-09** | **P2** | `better-ui`, `better-writing` | **Inspector tags below fold have zero scroll cue + Demo image cold decode shows `Loading...` for >600 ms**: Because custom scrollbars were intentionally minimized, below-the-fold `Tags` in the `562 px`-tall Inspector are invisible unless the user guesses to scroll; simultaneously, the `~1 MB` full-res Demo JPEGs show plain `Loading...` rectangles on initial paint. | `src/components/InspectorSheet.tsx` lacks a subtle bottom scroll-fade edge mask; `CanvasEngine.ts` decodes full-res JPEGs with no thumbnail mipmap or progressive placeholder. |

> **Verified Already Fixed**: The `Add specimen` button overflow in Save Popover (`Type` tab) reported in an earlier session is **no longer present** (`addBtnRect.right = 376 <= popoverRect.right = 392`, `overflowsRight: false`, `reproduced here`).

---

## 2. Eight-Fundamental Inspection Matrix

### 2.1 `better-ui` — Controls, Optical Alignment, Icon Weight, Radii & States
- **Strengths (`reproduced here`)**:
  - Zero stock icon libraries (`node tools/check-relic.mjs` passed; all icons come from custom `src/icons/RelicIcons.tsx` on a consistent stroke weight).
  - Corner capsules share consistent height (`44 px` for Save and Zoom clusters; `42 px` for PromptBar) and matching darkroom glass rim lighting.
  - Workspace dropdown (`Demo Studio 8`) cleanly separates `Library workspaces` from `Separate fixture canvas`, making Demo Studio's sandboxed role unambiguous.
- **Defects (`reproduced here`)**:
  - **Save Popover segmented pill indicator lag (UI-05)**: Visually verified at `200 ms` after clicking `Type` — the active indicator pill straddles `Note` and `Type` instead of tracking cleanly. Replace with either instant layout-measured `transform` (`140 ms cubic-bezier(0.22, 1, 0.36, 1)`) or an active button surface without an independent delayed runner.
  - **Inspector bottom overflow invisibility (UI-09)**: Keeping skinny/hidden scrollbars aligns with the owner's preference, but a scrollable sheet (`562 px` viewport height on `1280×720`) needs a `16 px` linear-gradient bottom fade mask when `scrollTop + clientHeight < scrollHeight` so `Tags` and metadata are discoverable.
  - **Canvas video rendering broken for real local files (`CS-04`, `reproduced here` in code inspection)**: `CanvasEngine.drawVideoItem` passes the `.mp4`/`.webm` `assetId` into `new Image()`, rendering a dead gray card instead of the extracted poster frame (`posterAssetId` is saved in IndexedDB by `App.tsx:832` and immediately discarded).

### 2.2 `better-typography` — Hierarchy, Baselines, Wrapping, Truncation & Tabular Counts
- **Strengths (`reproduced here`)**:
  - Clean Inter / SF Pro / system sans stack (`rgb(238, 238, 238)` on `rgb(16, 16, 16)`), `14 px` search input, quiet secondary metadata (`Kunsthalle Zürich · Offset Poster`, `Jan 1, 2025 · archive.kunsthallezurich.ch · 900×1200`).
  - Zoom readout (`63%`, `85%`, `90%`) and workspace count (`Demo Studio 8`) stay compact and quiet.
- **Defects (`reproduced here`)**:
  - **Mobile PromptBar placeholder hard clip (UI-08)**: At `360×800`, `"Search references, #tags, kind:video, or /fit"` clips mid-glyph. Use responsive placeholder text (`"Search or /fit"` below `480 px`).
  - **Pinterest numeric URL title degradation (`CS-13`, `reproduced here`)**: Submitting `https://www.pinterest.com/pin/123456789012345678/` saved `title: "123456789012345678"` — an opaque 18-digit integer shown as the primary title. Fallback title formatter must reject pure numeric path segments (`^\d+$`) and fall back to `"Pinterest Pin"` / hostname + readable slug.
  - **External Google Fonts dependency (`index.html`)**: Violates offline-first/local-first independence; if offline, Inter falls back silently to system font with minor metric shift. Self-host `Inter` / `Instrument Serif` / `JetBrains Mono` subset WOFF2 locally or standardize on system stack (`-apple-system`, `Segoe UI`, `Inter`).
  - **Tabular numerals**: Verify `font-variant-numeric: tabular-nums` is enforced on every changing count (workspace badge, zoom percentage, future Phase 03 timecode, Phase 08 MAVT scores, Phase 09 ledger amounts).

### 2.3 `better-colors` — Contrast Over Light and Dark Media
- **Strengths (`reproduced here`)**:
  - Primary darkroom contrast `#f2f2f2` on `#101010` = **`17.13:1`** (far exceeds WCAG AAA `7:1`).
  - Owner-approved monochrome palette eliminates visual competition with colorful user artwork (`Internationale Grafik` vermilion red circle pops naturally against `#101010`).
  - Top-left `Demo Studio 8` capsule remains legible even when floating directly over bright white poster paper (`#eceae2`) thanks to dark glass tinting (`tint={0.72}`).
- **Defects (`reproduced here` & `analytical estimate`)**:
  - **Inspector sheet translucency over canvas text (UI-02)**: Canvas card body text (`#a0a0a0`–`#e5e5e5`) bleeds through behind the Inspector's `Notes` textarea, degrading readability well below WCAG AA `4.5:1` locally where underlying letters intersect foreground strokes. Increase Inspector backing fill to `rgba(18, 18, 18, 0.92)` with `backdrop-filter: blur(20px) saturate(120%)` (or opaque `#151515` under `prefers-reduced-transparency` / software rendering).
  - **Muted metadata & placeholder contrast check**: Verify placeholder text (`are.na/editorial-typography`, `Or press ⌘V anywhere`, and `6 min read · interfaces.dev`) meets `>= 4.5:1` WCAG 2.2 AA (`>= #767676` on `#101010`; note `#777777` on `#ffffff` is `4.4781:1` and fails AA before rounding per `fixtures.json` oracle `02`).
  - **Selection outline over bright white artwork**: On `Internationale Grafik` (cream/white border `#eae6dc`), a `1–2 px` light gray/white selection stroke alone loses contrast against white edges; pair selection border with a `1 px` outer dark halo (`rgba(0,0,0,0.75)`) so selected items stay unmistakable over both pure white and pure black media.

### 2.4 `better-accessibility` — Keyboard Flow, Focus Management, Names, Zoom & Reduced Motion
- **Strengths (`reproduced here`)**:
  - **Focus-visible rings are crisp**: Keyboard `Tab` tour recorded `outline: rgb(242, 242, 242) solid 2px` with dark halo (`rgba(16, 16, 16, 0.9) 0px 0px 0px 4px`) on toolbar and corner controls.
  - **Workspace menu Escape focus return works**: Opening `Demo Studio 8` via `Enter` and pressing `Escape` cleanly returned focus to `<BUTTON> Demo Studio 8`.
  - **`prefers-reduced-motion: reduce` works on CSS controls**: Emulating reduced motion yielded `transitionDuration: "0s"` and `animationDuration: "0s"` across all 6 sampled chrome buttons.
  - **200% zoom (`640×360`) HUD does not overlap or overflow horizontally**: `horizontalOverflow: false`, `promptOverlapsSave: false`, `promptOverlapsZoom: false`.
- **Defects (`reproduced here`)**:
  - **Inspector Escape focus loss (UI-04)**: Closing Inspector via `Escape` dropped focus to `BODY`. Must restore focus to the `Inspect` button (if selection bar remains visible) or the canvas landmark (`tabIndex={0}`).
  - **Inspector Title input missing accessible name (UI-04)**: Title `<input>` had `aria-label: null` and no programmatic `<label>` association. Add `aria-label="Reference title"`.
  - **Save Popover mode switcher missing `tablist` / `tab` / `aria-selected` (UI-05)**: Screen reader users cannot tell which capture mode (`Link`, `File`, `Note`, `Type`) is active or navigate tabs with Arrow keys.
  - **Canvas keyboard selection & panning**: Tab order cycles `Workspace → Tidy → Save → Zoom out → Search → BODY`, skipping disabled Undo/Redo (expected) and offering no focusable canvas landmark (`role="application"` or `role="region"` with `aria-label="Reference canvas"` + arrow-key/spatial-item navigation) to select and inspect items without a pointer.
  - **200% zoom viewport loss (UI-07)**: At `640×360`, canvas content disappeared off-screen until the user manually clicks `Fit` (`/fit` or bottom-right icon).

### 2.5 `better-layout` — Chrome Discipline, Safe Margins & Responsive Breakpoints
- **Viewport Verification Matrix (`reproduced here`)**:
  - **`1920×1080`**: Strongest layout. Generous breathing room around all 8 Demo Studio cards; zero chrome overlap; crisp corner anchoring.
  - **`1280×720`**: Fresh load at `85%` zoom causes top poster edge clip, `Demo Studio 8` slight corner overlap over `Concrete Atrium`, and PromptBar covering the footers of `Ag` and `On Spatial Memory` (UI-03). `computeFitCamera` must subtract explicit chrome safe insets (`top: 76 px`, `bottom: 84 px`, `sides: 32 px`) and cap initial fit zoom so the bounding box fits strictly inside the clear viewport.
  - **`640×360` (200% zoom)**: PromptBar properly elevates above `Save` and `Zoom` (`y=247` vs `y=300`), zero overlap, zero horizontal scroll, but canvas needs resize-center preservation (UI-07).
  - **`360×800` (Mobile)**: PromptBar stacks cleanly above bottom controls (`max-md:mb-[54px]`), zero HUD collision, but placeholder clips mid-word (UI-08).
- **Selection Bar Geometry (UI-01)**: When flipping below a card near the top viewport edge, offset below `itemBottomScreenY + captionHeight + 12` (where `captionHeight = 28 px` when caption is drawn), and clamp within `[topSafe, viewportHeight - bottomSafe]`.

### 2.6 `better-writing` — Microcopy, Empty States, Recovery & Honesty
- **Strengths (`reproduced here`)**:
  - Empty state (`"Paste a link or drop a file"` + `"Save a link or file"`) is calm, direct, and actionable without tutorial bloat.
  - Toast undo (`"Type specimen added [Undo]"`) is concise and immediately reversible.
  - Workspace switcher accurately distinguishes `"Library workspaces"` from `"Separate fixture canvas"`.
- **Defects (`reproduced here` & code inspection)**:
  - **Optimistic commit dishonesty (`CS-01`)**: Toasts and UI confirm actions even when persistence fails or lags, and failed writes leave phantom undo history. Copy and toast emission must fire **only after durable commit** (or label pending vs failed with explicit `"Save failed — Retry"` recovery).
  - **Silent server fetch (`CS-05`)**: Pasting a URL silently posts it to `/api/capture-url` with zero disclosure that the URL left the local browser. Default must be **link-only local save**; if the user clicks `"Fetch preview"` (or opts into preview hydration), copy must state `"Fetches page metadata via local Relic helper"`.
  - **Numeric fallback titles (`CS-13`)**: Displaying `123456789012345678` as a reference title looks broken.

### 2.7 `better-motion` & `emil-design-eng` — Interruption, Latency, Input Responsiveness
- **Strengths (`reproduced here`)**:
  - `prefers-reduced-motion: reduce` zeroes CSS transition and animation durations cleanly (`0s`).
  - Canvas pan/zoom uses direct pointer/wheel input on an uncoupled Canvas 2D engine (no React state re-render per pointermove during pan).
- **Defects (`reproduced here`)**:
  - **Liquid Glass GPU/WebGL tax during pan/zoom (UI-06)**: Mounting 5 independent WebGL canvases that re-sample the main 2D canvas backdrop during motion creates severe frame jitter under software GL (`133.2 ms` p95 / `1,266.6 ms` max in headless Chromium) and mirrors the owner's earlier feedback (*"the liquid glass effects not working, its like they are lagging... dont change the liquid glass i like it how it is now. but its slow"*).
    - **Architectural recommendation (preserving the exact Liquid Glass look)**: Freeze backdrop texture resampling to a throttled cadence (`<= 15–20 Hz` or settle-on-idle + lightweight CSS `backdrop-filter` during active pan/drag) and consolidate the 5 WebGL contexts into a single shared compositor or single atlas pass, rather than 5 separate WebGL contexts competing with the canvas. Verify on RTX 5060 via `LOCAL_CHECKS.md`.
  - **Segmented tab pill desync (UI-05)**: Rapidly switching `Link → File → Note → Type` leaves the sliding pill visibly trailing the selected text.
  - **Undo/Redo/Keystroke full-workspace rewrite stall (`CS-02`, `CS-03`)**: Typing in Inspector triggers full-store IndexedDB replacement on every keystroke, introducing input latency proportional to `O(N)` workspace size.

### 2.8 `apple-design` — Direct Manipulation & Spatial Craft
- **Strengths**: Clean infinite-canvas direct manipulation, minimal floating chrome, darkroom framing that respects user artwork.
- **Gaps to fix**:
  - **Spatial continuity on resize**: Keep the world-space center fixed when resizing the window or zooming browser text (`UI-07`).
  - **Progressive media loading**: Generate and cache `<= 512 px` WebP/JPEG thumbnails on ingest so cards never sit on flat `Loading...` boxes while decoding multi-megabyte originals (`UI-09`).
  - **Direct manipulation of future capability artifacts (`01–10`)**: Keep future capabilities (Color tokens, Video storyboard strips, Research evidence cards, Decision matrices, Financial tables, Generated widgets) as **native spatial objects on the same canvas** with **on-selection contextual drawers**, NEVER adding permanent sidebars, top ribbons, or mode-switching nav bars that destroy the 4-corner chrome discipline.

---

## 3. Canvas Usability Across Scale: `10` → `1,000` → `100,000` → `1,000,000` Items

A design that works at 8 items collapses qualitatively at 1,000+ unless spatial navigation and LOD (Level of Detail) evolve cleanly (`analytical estimate` grounded in `exp-01-scaling-bench.json`):

| Scale | Visual & Interaction Reality | Required UX & Rendering Adaptation |
| --- | --- | --- |
| **10 items** (Current Demo) | All items fit in one glance; individual captions & crisp borders dominate. | Fix initial fit safe margins (`UI-03`), selection bar caption clearance (`UI-01`), and Inspector legibility (`UI-02`). |
| **1,000 items** | Bounding box spans ~10–15 viewports; `Fit all` turns items into tiny `8–20 px` rectangles; linear scrolling through search results slows recall. | **Semantic zoom LOD**: `< 24 px` card width → drop shadows, borders, and captions; draw solid dominant-color swatch / low-res mipmap tile. Add **cluster labels** (frames/sections/boards) that scale inversely with zoom so macro-regions stay readable when zoomed out. Add minimap/jump-to-cluster only on hotkey (`M`) or zoom-out (`< 15%`). |
| **100,000 items** | Current `CanvasEngine` (`tick()` `O(N)` alpha loop = `33.6 ms` median / `229.3 ms` p95; `SpatialIndex.rebuild` = `311.5 ms`; `runLocalSearch('')` = `46.3 ms`) stalls every frame (`reproduced here`). Zooming out to see everything tries to draw `100,000` rectangles in one 2D canvas pass (>500 ms/frame). | **Hard architectural threshold**: Move from full-array JS iteration to active-animation set (`O(animating)`), incremental R-tree/BVH spatial updates, SQLite/OPFS backing store, and **hierarchical spatial tile pyramids / density heat-clusters** when `visibleCount > 1,500`. Search becomes ranked top-K preview + spatial fly-to (never dim-rendering all 100k non-matches one by one). |
| **1,000,000 items** | In-memory JS arrays + `SpatialIndex` (~1.49 GB) + embeddings (~1.95 GB) exceed single browser tab heap (`analytical estimate` from `exp-01`). Canvas 2D cannot draw or cull 1M JS objects per frame. | **Viewport-paged database + GPU instanced renderer (WebGL2/WebGPU) + pre-baked overview tiles**. Only the active viewport frustum (~200–1,500 items) is hydrated in RAM; zoomed-out views render pre-computed spatial cluster tiles (Google Maps / Figma tile pyramid model). |

---

## 4. Chrome Budget & Multi-Capability UI Containment Rules (`01–10`)

To prevent capabilities `01–10` from turning Relic's quiet monochrome canvas into an overcrowded IDE:
1. **Hard 4-Corner Chrome Ceiling**: Never add a permanent left sidebar, top menu ribbon, or bottom status bar. All resting chrome stays inside the existing 4 corner capsules + center PromptBar.
2. **Selection-Revealed Capability Tools**: Capability-specific controls (e.g., `02` Palette/Contrast inspector, `03` Video frame scrubber, `06` Citation verifier, `08` Decision matrix weights, `09` Ledger filters, `10` Widget permission badge) appear **only** inside the Selection Bar or Inspector Drawer when an item of that type is selected—or as an interactive surface inside the focused card itself.
3. **Command-First Invocation**: PromptBar (`/` commands) is the universal entry point for launching capability workflows (`/palette`, `/scene`, `/compare`, `/research`, `/decide`, `/ledger`, `/widget`), avoiding permanent toolbar icon creep.
4. **Liquid Glass Restraint**: Reserve real-time Liquid Glass strictly for the 4–5 floating HUD capsules. Heavy data-bearing capability surfaces (Inspector, Decision Matrix, Financial Table, Code Graph) must use high-opacity dark matte surfaces (`rgba(20, 20, 20, 0.94)`–`#161616`) with `1 px` neutral borders so dense text and numbers never suffer translucency bleed (`UI-02`).

---

## 5. Summary of Applied Skills & Concrete Choices Changed

| Skill Applied | Concrete Choice Changed by This Review |
| --- | --- |
| `better-ui` | Added bottom fade scroll-indicator rule for Inspector and rejected raw `<Image>` fallback for video assets (`CS-04`). |
| `better-typography` | Specified responsive short PromptBar placeholder (`< 480 px`), banned pure-numeric URL fallback titles (`123456789012345678`), and required `tabular-nums` across all numeric capability views. |
| `better-colors` | Diagnosed Inspector translucency text bleed (`UI-02`) and mandated `>= 0.92` opaque matte backing on dense inspectors + dual light/dark selection halo over bright artwork. |
| `better-accessibility` | Caught missing `role="tablist"`/`tab` in Save Popover, missing Title input label, and Inspector `Escape` focus drop to `BODY` (`UI-04`, `UI-05`). |
| `better-layout` | Caught Selection Bar slicing canvas captions (`UI-01`), `1280×720` `85%` initial fit overlapping PromptBar (`UI-03`), and `640×360` 200% zoom off-screen canvas loss (`UI-07`). |
| `better-writing` | Required commit-after-write honesty for toasts and explicit opt-in copy before network URL preview fetches. |
| `better-motion` & `emil-design-eng` | Quantified 5-WebGL-context Liquid Glass overhead (`UI-06`) and segmented pill mid-travel lag (`UI-05`); specified throttled/shared glass compositor during active pan without altering the approved glass aesthetic. |
| `better-interface` & `apple-design` | Established the 4-corner chrome ceiling and selection-revealed capability drawers so phases `01–10` never clutter the canvas. |
