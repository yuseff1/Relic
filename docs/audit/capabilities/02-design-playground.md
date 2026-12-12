# Capability Audit — `02-design-playground`

**Source Brief**: [`docs/capabilities/02-design-playground.md`](../../capabilities/02-design-playground.md)
**Verdict**: **`APPROVED WITH CONDITIONS`** *(High-value, 100% deterministic browser-native capability; requires strict pre-rounding WCAG 2.2 compliance, APCA marked advisory-only, CSS Color 4 OKLCH gamut mapping, and W3C DTCG token export discipline).*

---

## 1. Present Behavior (`reproduced here`)

- **Present in `src/`**: Relic currently has a basic `typography` specimen card (`SavePopover` Type tab + `CanvasEngine` `Ag` specimen card) and monochrome CSS variables in `src/index.css`. There is no OKLCH token engine, contrast matrix, gamut mapper, or DTCG JSON/CSS exporter.
- **Oracle `02` Verified (`exp-02`)**: Exact pre-rounding WCAG 2.2 relative luminance contrast verified: `#777777` on `#ffffff` = **`4.478126...:1`**, which **FAILS AA `4.5:1`** (confirming why rounding to 1 decimal `4.5` before threshold check is a critical bug).

---

## 2. Missing Requirements & Mistaken Assumptions

- **Missing**:
  1. **Normative vs. Advisory Contrast Separation (`ADR-07`, `INV-015`)**: Must establish **WCAG 2.2 strict pre-rounding** as the sole normative compliance badge (`AA 4.5`, `AA Large 3.0`, `AAA 7.0`) and label **APCA (`Lc`)** explicitly as **advisory/experimental** because WCAG 3.0 remains a W3C Working Draft (`RESEARCH.md` §4.2).
  2. **CSS Color 4 OKLCH-to-sRGB Gamut Mapping**: Naive per-channel RGB clamping shifts hue severely on saturated OKLCH colors (e.g., bright greens/blues turning cyan/purple). Must implement **CSS Color 4 binary chroma reduction in OKLCH** (preserving Lightness `L` and Hue `H` within `ΔEOK <= 0.02`) and visibly flag out-of-sRGB colors (Display-P3 vs sRGB) (`RESEARCH.md` §4.1).
  3. **W3C Design Tokens Community Group (DTCG) Format**: Export tokens in standard DTCG JSON (`$value`, `$type`, `$description`) alongside CSS Custom Properties (`@theme` / `:root`) and Tailwind v4 tokens so outputs drop directly into production codebases.
  4. **Deterministic Contrast Over Mixed/Translucent Surfaces**: Support compositing alpha-blended foreground/surface tokens over explicit light/dark test backdrops before running contrast math (directly preventing `UI-02` translucency errors).
- **Mistaken Assumptions**:
  1. Treating APCA `Lc` as a drop-in legal replacement for WCAG 2.2.
  2. Assuming OKLCH sliders produce valid sRGB hex codes without explicit gamut indicators.

---

## 3. Design & Data Implications

- **Data (`ARCHITECTURE.md` §4.3)**: Store `DesignSystemPayload` (`tokens`, `ramps`, `typeScale`, `contrastPairs`, `gamutWarnings`) in `capability_payloads`, linked from a spatial `Design Board` artifact node on the canvas.
- **UI**: Interactive OKLCH ramp cards, specimen scale boards, and `N×N` contrast audit matrices live **as spatial canvas boards + selection-revealed Inspector controls**, preserving Relic's `#101010` darkroom so the user's own colors are evaluated without Relic's UI chrome polluting color perception.

---

## 4. Chosen Approach vs. Rejected Alternatives

- **Chosen**: Pure-TypeScript zero-dependency color science kernel (`src/capabilities/02-design-playground/core/color.ts`) implementing sRGB ↔ Linear RGB ↔ XYZ-D65 ↔ OKLab ↔ OKLCH, CSS Color 4 gamut mapping, unrounded WCAG 2.2 contrast, advisory APCA `Lc`, modular typography scale calculator, and W3C DTCG + CSS Variables exporters. Runs 100% locally in browser with `< 15 kB` gzip lazy chunk.
- **Rejected**: Pulling heavy color-picker UI frameworks into the boot bundle; rounding contrast ratios before pass/fail evaluation; clamping out-of-gamut sRGB channels naively.

---

## 5. Dependencies, Budgets, Failure Cases & Release Criteria

- **Dependencies**: Phase 00A (`VaultPort`, `OpLogEntry` undo/redo, `INV-012`/`INV-013`). Does **not** require Phase 00B scale engine or native sidecar — strong candidate to ship early right after Phase 00A!
- **Budgets**: Lazy chunk `<= 25 kB` gzip (`0 kB` boot cost, `INV-024`); `20×20` contrast matrix recomputation `<= 2 ms` on drag; `tabular-nums` on every numeric readout.
- **Failure Cases**: Out-of-sRGB OKLCH color exported to hex (must show both Display-P3 CSS `oklch(...)` and gamut-mapped sRGB `#hex` fallback); translucent token evaluated without background (must require explicit composite backdrop); non-monotonic lightness steps in ramp generation.

---

## 6. Concrete Replacement Wording (Keyed to Original Headings)

### ## Interaction
Design Playground turns selected image references, OKLab swatches, or `/palette` commands into live spatial Design System boards on Relic's `#101010` canvas—without adding permanent sidebars or colorful Relic chrome that biases color judgment. Users adjust OKLCH lightness/chroma/hue ramps, modular typography specimens, and spacing scales via selection-revealed controls; every adjustment uses coalesced undoable patches. Each foreground/background pair displays its exact unrounded WCAG 2.2 compliance badge (`AA` / `AA Large` / `AAA` / `Fail`) alongside an explicitly labeled advisory APCA `Lc` score, and flags any OKLCH color outside sRGB gamut with its CSS Color 4 chroma-mapped sRGB fallback. One click exports standard W3C DTCG JSON and CSS Custom Properties.

### ## Implementation order
1. Register lazy `02-design-playground` `CapabilityModule` (`<= 25 kB` gzip, `0 kB` boot cost) with versioned `DesignSystemPayload` storage.
2. Implement pure-TS color science kernel: exact sRGB/XYZ-D65/OKLab/OKLCH conversions, CSS Color 4 binary chroma-reduction gamut mapping, pre-rounding WCAG 2.2 contrast (`INV-015`), alpha-over-backdrop compositing, and advisory APCA `Lc`.
3. Build spatial canvas boards for Color Ramps, Type Scales (extending existing specimen cards), and Contrast Matrices with `tabular-nums` alignment and Undo/Redo patch coalescing.
4. Add deterministic W3C DTCG JSON + CSS `@theme`/`:root` export with gamut-fallback comments (`@supports (color: oklch(...))`).

### ## Acceptance tests
- **Pre-Rounding WCAG 2.2 (`INV-015` / `fixtures.json` `02`)**: `#777777` on `#ffffff` computes `4.4781...` and strictly FAILS AA (`4.5:1`); `#767676` on `#ffffff` (`4.542...`) PASSES AA.
- **OKLCH Gamut Mapping (`INV-015`)**: Out-of-sRGB OKLCH input (e.g. `oklch(0.75 0.25 145)`) flags `outOfSrgbGamut: true`, maps into sRGB via binary chroma reduction preserving `L` and `H` within tolerance, and never clamps raw RGB channels silently.
- **Alpha Compositing & APCA Labeling**: Translucent foregrounds composite over explicit backdrop before scoring; UI and JSON export clearly separate normative `wcag22` from `apcaAdvisory`.
- **DTCG Round-Trip & Perf**: Exported DTCG JSON validates against schema and re-imports losslessly; dragging ramp sliders recomputes `20×20` contrast matrix in `<= 2 ms` with `1` coalesced undo op on release.

### ## Release boundary
Ships completely inside Browser Preview v1 with zero cloud or desktop sidecar dependencies once `INV-015` and `INV-024` pass. Export targets CSS Custom Properties and W3C DTCG JSON; Figma REST API write-back stays out of scope for v1.

### ## Engineering references
- `docs/audit/RESEARCH.md` (§4 OKLab/OKLCH, CSS Color 4 Gamut Mapping, WCAG 2.2 vs APCA)
- `docs/audit/DECISIONS.md` (`ADR-07`)
- `docs/audit/INVARIANTS.md` (`INV-015`, `INV-024`)
- `docs/audit/experiments/results/exp-02-fixtures-verify.json` (Oracle `02`)
