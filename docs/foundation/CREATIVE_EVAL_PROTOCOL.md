# Pre-Registered Creative Direction & Atlas Evaluation Protocol

**Status**: Pre-registered before running any blind human evaluations (Phase 7 deliverable).  
**Owner**: Founder / Human Evaluators (cannot be fabricated or self-graded by an LLM).

---

## 1. Creative Direction Blind Comparison (`>= 80%` Preference Gate)

### Objective
Measure whether Relic's reference-grounded, detail-region-aware, taste-guided Creative Direction workflow produces outputs that working designers prefer over ungrounded generic prompt outputs.

### Experimental Design
- **Sample size**: `N = 30` blind paired comparisons across `6` realistic creative briefs (`5` briefs × `6` or `6` briefs × `5` evaluators/sessions):
  1. Architectural software launch (LinkedIn 4:5 portrait) — Swiss poster + concrete interior + website + industrial audio.
  2. Editorial monograph announcement (Brand card 4:3) — serif print spread + monochrome photography + studio specimen.
  3. Hardware product reveal (Web hero 16:10) — Dieter Rams hardware + darkroom lighting + grid interface.
  4. Design conference identity (LinkedIn 1:1 square) — international typographic style + exhibition space + kinetic video frame.
  5. Quiet productivity app release notes (LinkedIn 4:5 portrait) — monochrome UI + paper print + concrete shadow.
  6. Studio manifesto deck cover (Brand card 4:3) — brutalist concrete + neo-grotesque specimen + editorial website.
- **Conditions (blindly labeled A / B, randomized per trial)**:
  - **Treatment (Relic Grounded)**: Generated from 3–5 selected references + >=2 marked detail regions + confirmed Taste Rules via Relic's `CreativeContextPacket` pipeline.
  - **Control (Ungrounded Baseline)**: Generated from the exact same user prompt string with **zero** selected references, zero detail regions, and zero Taste Rules.
- **Artifact presentation**: Exported high-DPI PNG (`1080×1350` / `1080×1080` / `1200×900` / `1440×900`) rendered identically with `exportDirectionToPngBlob`, stripped of provider/model labels and filenames.
- **Evaluator rubric (forced choice + 3 binary checks)**:
  1. **Overall preference (primary gate)**: *"Which direction better honors the selected reference mood, typographic discipline, and brief?"* (`A` or `B`).
  2. **Restraint check**: Free of generic SaaS clutter/ornament (`Pass` / `Fail`).
  3. **Editability check**: After importing into canvas, can the designer adjust headline, display font, scale, and palette cleanly in under 30 seconds? (`Pass` / `Fail`).
  4. **Attribution audit (unblinded after primary vote)**: Do all cited source references and detail regions genuinely match visible decisions? (`Pass` / `Fail`).

### Decision Threshold (Pre-Registered)
- **Pass**: Treatment preferred in **`>= 24 / 30` (`>= 80.0%`)** blind comparisons AND `>= 90%` attribution audit accuracy.
- **Fail / Iterate**: `< 24 / 30`. Do NOT lower threshold. Record failure clusters (typography scale, framing, palette, copy specificity) and iterate on `contextBuilder.ts` + synthesis prompts before re-running on a fresh 30-pair holdout set.

---

## 2. Experimental Atlas Promotion Gate (`>= 24 / 30` Human Agreement)

### Current Status
- Atlas (`src/atlas/*`) remains **experimental and disabled by default** in Relic UI.
- Deterministic synthetic sanity test (`tools/atlas-eval.ts`) passes `120 / 120` on synthetic geometric clusters, which **does not** validate real-world creative similarity.

### Promotion Protocol
- **Sample size**: `30` real mixed-media design library triplets `(anchor, candidate A, candidate B)` drawn from actual user design libraries (posters, interiors, websites, product photography, typography specimens, video frames — not synthetic color blocks).
- **Task**: Blindly ask human creative directors which candidate (`A` or `B`) sits closer to `anchor` in visual sensibility. Compare against Atlas projection distance.
- **Promotion Gate**: Atlas stays hidden/experimental until human-vs-Atlas agreement reaches **`>= 24 / 30` (`>= 80%`)** on real design libraries AND Windows WebView2 memory/FPS budget holds under `1,000+` items.
