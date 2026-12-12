# Capability Audit — `08-decisions`

**Source Brief**: [`docs/capabilities/08-decisions.md`](../../capabilities/08-decisions.md)
**Verdict**: **`APPROVED`** *(Mathematically soundest brief in the entire roadmap; fixed-anchor MAVT + interval propagation + crossover sensitivity + decoy invariance are all verified in `exp-02` oracle `08`. Only needs clean Phase 00A patch-storage foundation, swing-weighting UI guidance, and strict matte legibility).*

---

## 1. Present Behavior (`reproduced here`)

- **Present in `src/`**: Not yet implemented.
- **Oracle `08` Verified (`exp-02`)**: Fixed-anchor MAVT normalization, interval uncertainty bounds (`[minScore, maxScore]`), analytical weight crossover threshold, and decoy alternative rank invariance all passed `fixtures.json` verification (`reproduced here`).

---

## 2. Missing Requirements & Mistaken Assumptions

- **Missing (Minor Polish Additions)**:
  1. **Explicit Swing-Weighting Framing (`ADR-10`, `RESEARCH.md` §9.2)**: Users routinely assign weights emotionally ("Price = 50%, Latency = 50%") without checking whether the anchor range is `$10–$20` or `$10–$10,000`. The weight UI must display each criterion's exact `[worstAnchor → bestAnchor]` span right next to its weight slider so weights reflect *swing across the anchor range*.
  2. **Out-of-Anchor Value Policy**: Define explicit deterministic behavior when a real alternative exceeds a criterion's `[minAnchor, maxAnchor]` (e.g., flag `outOfRange: true` + prompt to widen the anchor explicitly, rather than silently clamping or dynamically rescaling all other options and reintroducing rank reversal!).
  3. **Provenance Links to Canvas Evidence**: Allow any cell measurement in the decision matrix to link back to a `VaultItem` (e.g., benchmark screenshot, PDF quote from `06-research`, pricing page from `05-website-studio`) so decisions stay auditable months later.
  4. **Coalesced Slider Commits (`INV-003`)**: Dragging weight sliders must recompute live in memory (`< 1 ms`) and flush `1` coalesced `OpLogEntry` on pointerup (preventing `CS-03` write storms).
- **Mistaken Assumptions**: None major in the math — this brief avoided the classic AHP / dynamic-normalization rank-reversal trap completely.

---

## 3. Design & Data Implications

- **Data (`ARCHITECTURE.md` §4.3)**: `DecisionModelPayload` (`title`, `criteria: [{ id, name, unit, worstAnchor, bestAnchor, weight, higherIsBetter }]`, `alternatives: [{ id, name, values: Record<criterionId, { low: number, high: number, evidenceItemId?: string }> }]`, `decisionLog: [{ decidedAt, chosenId, rationale, snapshot }]`).
- **UI**: Renders as a high-opacity dark matte **Decision Board** (`#151515`, `1 px` neutral borders, `tabular-nums`, zero translucency bleed) showing ranked alternatives with horizontal uncertainty interval bars and a one-line sensitivity headline (e.g., `"Option A leads unless Latency weight drops below 28%"`).

---

## 4. Chosen Approach vs. Rejected Alternatives

- **Chosen**: Pure-TS zero-dependency **Fixed-Anchor MAVT + Interval Arithmetic + Exact 1D Sensitivity Crossover Engine** (`src/capabilities/08-decisions/core/mavt.ts`), lazy-loaded (`<= 20 kB` gzip, `0 kB` boot cost), 100% offline in Browser Preview with zero AI required.
- **Rejected**: Pairwise AHP or dynamic option-relative min/max normalization (proven vulnerable to Belton & Gear rank reversal, `ADR-10`); hidden black-box AI "pick a winner for me" scoring.

---

## 5. Dependencies, Budgets, Failure Cases & Release Criteria

- **Dependencies**: Phase 00A (`VaultPort`, `OpLogEntry` coalesced undo, `INV-001`–`INV-003`). Zero native sidecar or Phase 00B dependency — ideal early capability ship alongside `02-design-playground`!
- **Budgets**: Lazy chunk `<= 20 kB` gzip (`0 kB` boot cost, `INV-024`); recalculating `50 alternatives × 20 criteria` + sensitivity crossovers `<= 2 ms`; `1` undo entry per slider drag.
- **Failure Cases**: Zero-width anchor (`worstAnchor === bestAnchor` → rejected with inline validation); negative or zero-sum weights (normalized cleanly with explicit warning if all weights `0`); measurement with `low > high` (swapped or rejected explicitly); measurement outside `[worstAnchor, bestAnchor]` (explicit out-of-range flag without silently rescaling other options).

---

## 6. Concrete Replacement Wording (Keyed to Original Headings)

### ## Interaction
Invoke `/decide` or create a Decision Board on the canvas to compare alternatives across explicitly anchored criteria without leaving your spatial workspace. Each criterion displays its fixed `[worstAnchor → bestAnchor]` swing span directly beside its weight control so trade-offs stay grounded in real magnitudes. Cells accept point values or `[low, high]` uncertainty intervals and can link directly to canvas evidence cards (screenshots, research highlights, pricing references). The board renders crisp `tabular-nums` interval rankings and exact sensitivity headlines (`"A beats B unless criterion X weight exceeds 62%"`) on an opaque matte darkroom surface, with coalesced undo on slider release and an immutable Decision Log snapshot when finalized.

### ## Implementation order
1. Register lazy `08-decisions` `CapabilityModule` (`<= 20 kB` gzip, `0 kB` boot cost) and versioned `DecisionModelPayload` storage.
2. Implement pure-TS **Fixed-Anchor MAVT kernel** (`INV-021`): anchored `[0, 1]` value mapping, explicit `outOfRange` flagging (never dynamic re-normalization), interval uncertainty propagation `[minTotal, maxTotal]`, and exact pairwise weight-crossover sensitivity solver.
3. Build the matte canvas **Decision Board** & Inspector controls (`tabular-nums`, visible swing-weight anchor spans, evidence back-links, coalesced slider `OpLogEntry` commits, and Decision Log snapshots).
4. Add deterministic Markdown/JSON decision brief export preserving anchors, weights, intervals, sensitivity thresholds, and linked provenance IDs.

### ## Acceptance tests
- **Fixed-Anchor Decoy Invariance (`INV-021` / `fixtures.json` `08`)**: Inject 100 random dominated or extreme decoy alternatives → assert existing alternatives' value scores and relative ranking remain bit-identical (`0` rank reversals).
- **Interval & Crossover Accuracy (`fixtures.json` `08`)**: Verify analytical `[low, high]` bounds and exact pairwise weight-crossover threshold against closed-form linear equations.
- **Validation & Out-of-Range Honesty**: `worstAnchor === bestAnchor`, `low > high`, and out-of-anchor measurements produce deterministic explicit flags/errors without `NaN` or silent rescaling.
- **Coalesced Undo & Reload (`INV-001`, `INV-003`)**: Drag weight slider 30 steps → release → assert `1` storage transaction (`<= 5` writes), exact survival across reload, and single-step Undo back to prior weight.

### ## Release boundary
Ships 100% inside Browser Preview v1 right after Phase 00A with zero cloud APIs or desktop sidecar dependencies once `INV-021` and `INV-024` pass. Monte Carlo multi-parameter simulation stays optional post-v1.

### ## Engineering references
- `docs/audit/RESEARCH.md` (§9 MAVT, Keeney & Raiffa, Belton & Gear Rank Reversal, Swing Weighting)
- `docs/audit/DECISIONS.md` (`ADR-10`)
- `docs/audit/INVARIANTS.md` (`INV-003`, `INV-021`, `INV-024`)
- `docs/audit/experiments/results/exp-02-fixtures-verify.json` (Oracle `08`)
