# Capability Audit — `04-content-studio`

**Source Brief**: [`docs/capabilities/04-content-studio.md`](../../capabilities/04-content-studio.md)
**Verdict**: **`APPROVED WITH CONDITIONS`** *(Cleanest spatial-to-document bridge on the roadmap; requires non-destructive citation linkage with orphan handling, deterministic offline export without cloud AI dependency, and strict undo coalescing).*

---

## 1. Present Behavior (`reproduced here`)

- **Present in `src/`**: Relic supports standalone `note` and `article` cards (`CanvasEngine.ts` renders text excerpts; `InspectorSheet.tsx` edits `note` on every keystroke without debounce — `CS-03`). There is no multi-card synthesis draft, citation graph, storyboard-to-script composer, or deterministic Markdown/HTML export.

---

## 2. Missing Requirements & Mistaken Assumptions

- **Missing**:
  1. **Orphan-Safe Bidirectional Source Linkage (`INV-017`)**: When a draft block cites a canvas `VaultItem` (image, video timestamp, article excerpt), hard-deleting that source item must NOT crash the draft or silently erase context; drafts must retain a lightweight immutable snapshot snippet (`{ sourceItemId, snapshotTitle, snapshotQuote, snapshotPtsUs, status: 'linked' | 'orphaned' }`) and flag broken links cleanly.
  2. **Zero-Cloud-AI Baseline**: Content Studio must be 100% valuable purely locally (spatial cluster → structured outline / shot list / essay draft with dragged citations, live word/reading-time counters, and clean Markdown/HTML/plain-text export) without requiring paid LLM calls (`AGENTS.md` / `GEMINI.md`). Any future AI drafting aid stays strictly opt-in and never overwrites user prose silently.
  3. **Debounced Patch Persistence**: Editing long-form prose must reuse Phase 00A coalesced patch commits (`INV-003`) rather than `CS-03`'s keystroke-per-full-rewrite pattern.
- **Mistaken Assumptions**:
  1. Treating Content Studio as a separate full-screen rich-text IDE that fights the canvas rather than a **spatial document node + focused reading/writing sheet** grounded in canvas selections.
  2. Allowing generated/exported Markdown to emit raw unescaped HTML or broken local `blob:` URLs (exports must resolve asset references to relative bundle paths or explicit canonical URLs).

---

## 3. Design & Data Implications

- **Data (`ARCHITECTURE.md` §4.3)**: Store `ContentDraftPayload` (`blocks: [{ id, kind: 'heading'|'paragraph'|'quote'|'shot'|'embed', text, citations: CitationRef[] }]`, `exportPreset`) in `capability_payloads`, linked from a spatial `Draft` canvas card.
- **UI**: Select `N` canvas references → Selection Bar / PromptBar `/draft` creates a linked spatial Draft node with ordered citation blocks. Editing opens a focused high-opacity darkroom writing sheet (`rgba(18, 18, 18, 0.96)`, `max-width: 68ch`, zero canvas text bleed) with click-to-fly-to-source on any citation chip.

---

## 4. Chosen Approach vs. Rejected Alternatives

- **Chosen**: Block-structured local document model (`ContentDraftPayload`) with immutable citation snapshots, spatial-order ingestion (top-to-bottom, left-to-right reading order of selected canvas items), coalesced `OpLogEntry` undo, and deterministic Markdown + ZIP-with-referenced-assets export.
- **Rejected**: Heavy WYSIWYG editor frameworks bundled into the initial boot chunk; cloud LLM auto-generation as the default path; mutating source `VaultItem` notes when editing a draft.

---

## 5. Dependencies, Budgets, Failure Cases & Release Criteria

- **Dependencies**: Phase 00A (`VaultPort`, coalesced patch undo, streaming asset bundle export, `INV-001`–`INV-003`). Optionally consumes Phase `03` (`ptsUs` video markers) and Phase `06` (W3C Web Annotation citations).
- **Budgets**: Lazy chunk `<= 35 kB` gzip (`0 kB` boot cost, `INV-024`); typing input latency `<= 16 ms` on a 10,000-word draft; export of 50-block draft with 20 linked assets completes in `< 500 ms` without main-thread OOM.
- **Failure Cases**: Cited item deleted (renders explicit `Source removed — snapshot preserved` badge, export succeeds); cyclic draft-citing-draft reference (rejected or flattened at depth 1 during export); browser crash mid-typing (max `350 ms` debounce window + `visibilitychange` flush).

---

## 6. Concrete Replacement Wording (Keyed to Original Headings)

### ## Interaction
Select any set of references on the canvas (images, notes, articles, or video frame markers) and invoke `"Create draft"` from the Selection Bar or `/draft` in PromptBar. Relic places a linked Draft card on the canvas seeded in deterministic spatial reading order, and opens a focused, high-opacity darkroom writing sheet (`<= 68ch` measure) where every cited card remains one click away (flying the camera to the source). Editing a draft never mutates source references, works 100% offline with zero cloud AI required, coalesces typing into clean undo checkpoints, and exports deterministic Markdown or a self-contained asset bundle with zero broken `blob:` links.

### ## Implementation order
1. Register lazy `04-content-studio` `CapabilityModule` (`<= 35 kB` gzip, `0 kB` boot cost) and `ContentDraftPayload` schema with immutable citation snapshots (`INV-017`).
2. Implement deterministic spatial-reading-order ingestion (`y`-band then `x` sort), block editing with `350 ms` coalesced `OpLogEntry` undo + `visibilitychange`/`blur` flush, and orphan detection when a cited `VaultItem` is deleted.
3. Build the focused writing sheet UI (opaque matte darkroom backing, citation chips with camera fly-to, `tabular-nums` word/duration counts, keyboard navigation).
4. Implement deterministic exporters: clean Markdown (resolving canonical URLs or relative exported asset filenames) and streaming local asset bundle (reusing Phase 00A streaming ZIP/archive writer).

### ## Acceptance tests
- **Non-Destructive Linkage & Orphan Safety (`INV-017`)**: Link 3 canvas references into a draft → edit draft prose → verify all 3 source items remain byte-identical; delete 1 source item → reload → verify draft preserves snapshot text, displays explicit `orphaned` indicator, and exports cleanly without crashing.
- **Spatial Order & Undo Coalescing (`INV-003`)**: Select 6 cards in 2 rows → `/draft` orders blocks predictably; typing 40 characters creates `1` coalesced undo transaction (`<= 5` storage writes), and `Escape`/close restores focus (`INV-012`).
- **Deterministic Export**: Export Markdown + bundle twice from identical state → assert byte-identical Markdown output and `0` dangling `blob:` URLs.
- **Offline Integrity**: Run full capture → draft → edit → reload → export flow with network disabled (`0` outbound requests).

### ## Release boundary
Ships fully in Browser Preview v1 once `INV-017` and `INV-024` pass, with zero external API keys or desktop sidecar required. Optional opt-in local/BYOK writing assistance and CMS direct-publish connectors remain out of scope for v1.

### ## Engineering references
- `docs/audit/ARCHITECTURE.md` (§4.3 `CapabilityPayload`, §8 `CapabilityModule`)
- `docs/audit/INVARIANTS.md` (`INV-003`, `INV-012`, `INV-017`, `INV-024`)
- `docs/audit/DESIGN_REVIEW.md` (§2.3 Inspector matte backing rule, §4 Chrome containment)
