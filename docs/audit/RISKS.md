# Relic — Risk Matrix & Cross-Capability Failure Interaction Map

This register separates **severity** (impact if triggered) from **likelihood** (probability under realistic usage), and maps **cross-capability failure cascades** where a defect in one phase corrupts or disables another.

---

## 1. Prioritized Risk Register (P0 – P3)

| ID | Priority | Severity | Likelihood | Risk | Evidence | Mitigation & Owner |
| --- | --- | --- | --- | --- | --- | --- |
| **RSK-01** | **P0** | Critical (Silent data loss / ghost state) | High (on quota pressure or storage error) | **Optimistic history corruption & failed-save resurrection (`CS-01`)**: `commitMutation` pushes history before storage resolves and fails to roll back history on error; Undo → Redo resurrects uncommitted data. | `reproduced here` (`exp-00`) | Enforce `INV-001` (commit-before-history) + fault-injection gate in Phase 00A. |
| **RSK-02** | **P0** | Critical (Vault corruption / lost writes) | High (as soon as async hydration/indexing overlaps editing) | **Unqueued full-workspace rewrites (`CS-02`, `CS-03`)**: Concurrent edits or Inspector keystrokes overwrite all `N` rows without revision checks (`10,500.7×` write amp at 10k). | `reproduced here` (`exp-00`, `exp-01`) | Enforce `INV-002` + `INV-003` (serialized write queue, revision check, patch writes, typing debounce). |
| **RSK-03** | **P0** | Critical (Privacy breach / credential leak) | Certain (every URL paste today) | **Ambient outbound URL exfiltration (`CS-05`) + DNS-rebinding SSRF (`CS-11`)**: Pasting any private/intranet/auth-token URL silently hits `/api/capture-url`; server validates DNS before `fetch()` without IP pinning. | `reproduced here` (`exp-03`) + code inspection | Enforce `INV-006` (zero ambient fetch; explicit opt-in) + `INV-007` (IP-pinned fetch + redirect re-check). |
| **RSK-04** | **P0** | Critical (Complete vault takeover) | Medium (if Cap 05/10 ships naive iframes) | **Same-origin iframe sandbox escape (`05`, `10`)**: Using `sandbox="allow-scripts allow-same-origin"` on same origin lets captured web pages or generated widgets strip their own sandbox and read/wipe IndexedDB & OPFS. | `externally supported` (`RESEARCH.md` §12.2) | Enforce `INV-018` + `INV-023` (opaque-origin `sandbox="allow-scripts"` only + OCAP `MessageChannel`). |
| **RSK-05** | **P1** | High (Permanent data loss) | Medium (browser storage pressure) | **Browser origin eviction & uncollected blob bloat (`CS-08`)**: IndexedDB/OPFS is best-effort unless persistent storage is granted; deleted items orphan blobs forever, pushing Relic over quota and triggering silent browser eviction; base64 JSON export crashes on large libraries. | `externally supported` (`RESEARCH.md` §1.2) + code inspection | Implement blob refcount GC + streaming export (`INV-008`), request `navigator.storage.persist()`, and move >15k / large media libraries to native Windows vault. |
| **RSK-06** | **P1** | High (Tab crash / OOM) | High (at 10k–100k items or multi-model AI) | **Memory cliff from `history` clones (`778 MB` @ 10k, `7.8 GB` @ 100k), `SpatialIndex` (`149 MB` @ 100k), unbounded bitmap caches, and `wasm32` 4 GB ceiling**. | `reproduced here` (`exp-01`) + `externally supported` (`RESEARCH.md` §3.3) | Inverse patch log (`ADR-02`), incremental R-tree, `256 MB` `ImageBitmap` LRU, unload idle AI models after `60 s`, offload heavy ML/video to desktop sidecar. |
| **RSK-07** | **P1** | High (Silent media dedup corruption) | Medium (non-HTTPS contexts / large vaults) | **96-bit SHA-256 truncation & colliding 32-bit FNV fallback (`CS-07`)**: Two distinct 64 KB files produced identical key `65536-26f8edc5`, silently overwriting one asset with another. | `reproduced here` (`exp-00`) | Enforce `INV-004` (full 256-bit SHA-256 + pure-TS RFC 6234 fallback). |
| **RSK-08** | **P1** | High (Broken core media flow) | Certain (every real local video upload) | **Local videos render blank gray boxes (`CS-04`)**: `posterAssetId` is saved to IndexedDB then discarded; `CanvasEngine` feeds `.mp4`/`.webm` blobs to `new Image()`. | `reproduced here` (code inspection) | Persist `posterAssetSha256` on `VaultItem` and enforce `INV-009`. |
| **RSK-09** | **P1** | High (Unusable UI polish / accessibility failure) | Certain (observed live) | **Live UI regressions (`UI-01`–`UI-06`)**: Selection Bar slices captions, Inspector bleeds canvas text through Notes, `1280×720` `85%` fit overlaps PromptBar, Escape drops Inspector focus to `BODY`, 5 WebGL Liquid Glass canvases cause software-GL stutter (`133 ms` p95). | `reproduced here` (`exp-03`) | Enforce `INV-012`, `INV-013`, throttled/shared Liquid Glass compositor + RTX 5060 profiling (`LOCAL_CHECKS.md`). |
| **RSK-10** | **P1** | High (Financial / decision error) | Medium (if Cap 08/09 shortcuts math) | **Silent domain math corruption**: Float cents / `×100` assumption corrupting `JPY`/`KWD` (`09`), OWASP CSV formula injection (`09`), dynamic min-max rank reversal (`08`), pre-rounding WCAG false pass (`02`), constant-FPS VFR drift (`03`). | `reproduced here` (`exp-02`) + `externally supported` (`RESEARCH.md`) | Enforce `INV-015`, `INV-016`, `INV-021`, `INV-022` via expanded `fixtures.json` oracle CI. |
| **RSK-11** | **P2** | Medium (Agent prompt hijack) | Medium (Cap 06 Research / Cap 05 Web) | **Indirect Prompt Injection**: Malicious instructions embedded inside a clipped webpage or PDF hijack a future research/agentic synthesis step. | `externally supported` (`RESEARCH.md` §7.4) | Tag external content strictly as `untrusted_data`; require explicit user confirmation before any write/export action (`INV-019`). |
| **RSK-12** | **P2** | Medium (Slow cold load) | Certain (today) | **Bundle bloat (`CS-10`)**: `1,038.65 kB` main JS (+37% over `2599dd5`) + `3.96 MB` static Demo JPEGs loaded on every cold start. | `reproduced here` (`npm run build`) | Remove barrel imports from `liquid-glass/`, lazy-load Demo Studio assets, enforce `INV-024` (`<= 450 kB` raw JS). |
| **RSK-13** | **P2** | Medium (Architecture sprawl) | High (across 11 capabilities) | **`ReferenceItem` & `App.tsx` god-object explosion**: `App.tsx` is already 1,246 lines; adding 10 capabilities directly into `App.tsx` and `ReferenceItem` will stall iteration and break regression isolation. | `reproduced here` (`CURRENT_SYSTEM.md`) | Enforce normalized `VaultItem` + `CapabilityPayload` + lazy `CapabilityModule` registry (`ARCHITECTURE.md` §4, §8). |
| **RSK-14** | **P3** | Low-Medium (False process confidence) | High | **Verification theater in `LOOP.md` / `check-relic.mjs`**: `check-relic.mjs` checks skill file presence, not application; `PROGRESS.md` baseline `2599dd5` is already stale; zero automated UI/perf gates exist. | `reproduced here` (`AGENT_WORKFLOW.md`) | Upgrade `LOOP.md` & `VERIFICATION.md` with hard automated invariants and bundle/perf/browser gates. |

---

## 2. Cross-Capability Failure Interaction Map

Capabilities `00–10` do **not** fail independently. The six highest-leverage cross-capability failure chains are:

```
[Cap 00: CS-01/02/03] Full-rewrite unqueued storage + phantom history
   ├──► [Cap 09 Finance] Partial ledger update / rollback failure corrupts reconciliation balance
   ├──► [Cap 08 Decisions] Keystroke weight editing triggers O(N) rewrites across 10k items
   └──► [Cap 01/03/06 Workers] Background indexing writes race with foreground canvas drags -> silent data loss

[Cap 00: CS-05] Auto-fetch pasted URLs on /api/capture-url
   ├──► [Cap 06 Research] Private Google Docs / Notion / pre-signed PDF URLs leaked outbound
   ├──► [Cap 07 Codebase] Internal GitHub Enterprise / localhost repo links leaked outbound
   └──► [Cap 09 Finance] Bank portal / invoice URLs with auth tokens leaked outbound

[Cap 00: CS-09 + UI-06] 5 WebGL Liquid Glass canvases + O(N) Canvas tick() + unbounded Bitmap cache
   ├──► [Cap 01 Creative Intel] ONNX WebGPU/WASM model competes for 8 GB VRAM + 4 GB WASM heap -> context lost / tab crash
   └──► [Cap 03 Video Intel] Decoded VideoFrames + GPU textures exhaust VRAM on RTX 5060 during scrubbing

[Cap 05 Website Studio & Cap 10 Software Gen] Misconfigured iframe sandbox ("allow-scripts allow-same-origin")
   └──► [Cap 00 Vault + Cap 09 Finance + Cap 06 Research] Untrusted HTML/generated widget reads/exfiltrates entire IndexedDB/OPFS vault

[Cap 01 Creative Intel] Unversioned embedding model upgrade (e.g. CLIP ViT-B/32 → SigLIP)
   ├──► [Cap 03 Video Intel] Keyframe visual search returns nonsense cosine scores across mixed vectors
   └──► [Cap 06 Research] Hybrid RRF fusion silently degrades recall with zero runtime error

[Cap 04 Content Studio] Hard-deleting a VaultItem in Cap 00 without tombstone/reference tracking
   ├──► [Cap 04 Drafts] Citations break silently or corrupt Markdown/PDF exports
   └──► [Cap 06 Research] Provenance evidence graph loses source document backing a verified claim
```

**Strategic Implication**: Fixing `00-foundation` (`RSK-01` through `RSK-09`, `RSK-12`, `RSK-13`) neutralizes **over 70% of downstream failure modes** across Capabilities `01–10`. Starting `01–10` before closing Phase 00 P0/P1 items compounds every single bug exponentially.
