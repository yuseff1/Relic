# Capability Audit — `10-software-generation`

**Source Brief**: [`docs/capabilities/10-software-generation.md`](../../capabilities/10-software-generation.md)
**Verdict**: **`DEFER` *(to Final Phase — Two-Tier Redesign: Ship Declarative Reactive Lenses first, then OCAP Opaque-Origin Sandboxed Widgets; NEVER ship unconstrained arbitrary JS/same-origin codegen)***

---

## 1. Present Behavior (`reproduced here`)

- **Present in `src/`**: Not yet implemented.
- **Oracle `10` Verified (`exp-02`)**: Default-deny Object-Capability (OCAP) permission policy evaluation passed `fixtures.json` verification (`reproduced here`).
- **Context from Owner's Vision**: The owner explicitly articulated the generational north star: *"turn an open canvas to everything; personal software powered with agentic features, where u do whatever u want."* That vision is compelling and achievable—**if and only if** built on rock-solid typed data primitives (`00–09`), declarative reactive views, and mathematically sound OCAP sandboxing rather than fragile `eval()` code generation.

---

## 2. Missing Requirements & Mistaken Assumptions

- **Missing**:
  1. **Two-Tier Malleable Software Architecture (`ADR-12`, `RESEARCH.md` §12.1)**: Jumping straight to unconstrained AI-generated React/JS apps produces brittle, un-undoable, un-migratable code with catastrophic security risk. Following HyperCard and Ink & Switch (*Potluck*, *Cambria*), split Phase 10 into:
     - **Tier 1 (Default — Zero Arbitrary Code Execution)**: **Declarative Canvas Lenses / Personal Views** (JSON/DSL specs binding typed queries over `VaultItem` + `CapabilityPayload` into interactive filters, Kanban/gallery/timeline/metric views, computed columns, and user-confirmed patch actions). 100% safe, instant undo, version-migratable, zero iframe overhead!
     - **Tier 2 (Opt-In Custom Interactive Widgets)**: Custom HTML/JS/CSS micro-tools running strictly inside an **opaque-origin `<iframe sandbox="allow-scripts">`** (**NEVER** `allow-same-origin`, `RESEARCH.md` §12.2) with CSP `connect-src 'none'` by default, talking to Relic exclusively over a typed **OCAP `MessageChannel` broker** (`INV-023`).
  2. **Explicit Write Preview & Transactional Containment**: Any Tier 2 widget granted scoped write capability (`write:workspace:<id>`) must submit typed `PatchOp[]` proposals through the broker so **every write is undoable in Relic's `OpLogEntry` (`INV-001`)** and respects revision monotonicity (`INV-002`) — widgets can NEVER mutate IndexedDB/OPFS directly.
  3. **Resource Quotas & Kill Switch**: Opaque iframes can still infinite-loop CPU or spam `postMessage`. Broker must enforce per-widget `postMessage` rate limits, response timeouts, watchdog termination (`Terminate widget` button), and strict suspension when off-screen on the canvas (render static snapshot when zoomed out or unselected!).
- **Mistaken Assumptions**:
  1. Assuming `sandbox="allow-scripts allow-same-origin"` isolates untrusted generated code (it completely defeats sandboxing — `RESEARCH.md` §12.2, `IMPOSSIBLE.md`).
  2. Assuming Phase 10 can be built cleanly before normalized `VaultItem`, `CapabilityPayload`, `OpLogEntry`, and `CapabilityModule` exist (`00A` + `00B` + at least 2–3 real typed capabilities like `02`, `08`, `09`).

---

## 3. Design & Data Implications

- **Data (`ARCHITECTURE.md` §4.3)**: `WidgetManifestPayload` (`tier: 'declarative-lens' | 'sandboxed-widget'`, `schemaVersion`, `specOrBundleSha256`, `grants: OcapGrant[]`, `auditLog: [{ timestamp, action, scope, decision: 'allow'|'deny' }]`).
- **UI**: Every generated Lens or Widget carries a quiet, honest permission badge in its header/Inspector (`Read: 12 items · Write: None · Network: Blocked`) with one-click revoke and kill-switch. Off-screen or zoomed-out widgets pause execution and show cached snapshots so 20 widgets on a canvas never drain CPU/battery.

---

## 4. Chosen Approach vs. Rejected Alternatives

- **Chosen**:
  - **Defer execution until after Phase 00A/00B and core typed capabilities (`02`, `04`, `08`, `09`) stabilize**, so personal software actually has rich typed objects to compose!
  - **Tier 1 Declarative Lenses** first (covers ~80% of personal software workflows with zero security surface and full undo/migration safety).
  - **Tier 2 OCAP Opaque-Origin Widgets** second, verified against adversarial escape probes (`INV-023`).
- **Rejected**: `eval()` / `new Function()` inside host window; `sandbox="allow-scripts allow-same-origin"`; ambient network access (`fetch` enabled by default) inside generated widgets; unconstrained full-stack app generation before typed primitives exist.

---

## 5. Dependencies, Budgets, Failure Cases & Release Criteria

- **Dependencies**: Hard dependency on Phase 00A (`VaultPort`, `OpLogEntry`, `INV-001`–`INV-003`), Phase 00B (`CapabilityModule`, normalized `CapabilityPayload`), and at least 2–3 typed capabilities (`02`, `08`, `09`) to validate cross-domain composition.
- **Budgets**: `0 kB` boot cost (`INV-024`); max `1` active live Tier 2 iframe per focused viewport by default (others suspended to snapshot); broker IPC message validation `<= 1 ms`; default `0` network permissions.
- **Failure Cases**: Generated widget attempts `window.parent.indexedDB` / `localStorage` / `fetch('https://evil.example')` (blocked by opaque origin + CSP + OCAP `DENY` with audit log entry); infinite `while(true){}` loop in widget (host UI stays responsive or user terminates iframe cleanly); invalid `PatchOp` proposed by widget (rejected by `VaultPort` schema validator with zero vault corruption).

---

## 6. Concrete Replacement Wording (Keyed to Original Headings)

### ## Interaction
Turn any set of typed canvas items (references, design tokens, research evidence, decisions, ledger rows) into personal software directly on the canvas—starting with **Tier 1 Declarative Lenses** (safe, instant, schema-validated reactive views, calculators, timelines, and filtered boards with zero arbitrary code execution) and extending to **Tier 2 Sandboxed Widgets** when custom interaction is needed. Every widget displays a transparent permission summary (`Read scope`, `Write scope`, `Network: Blocked`), defaults to zero ambient access, proposes any vault edit as a reviewable undoable patch (`OpLogEntry`), pauses automatically when off-screen, and can be revoked or terminated in one click.

### ## Implementation order
1. **Prerequisite Gate**: Complete Phase 00A/00B (`VaultPort`, `OpLogEntry`, `CapabilityModule`) and at least two typed domain capabilities (`02`, `08`, or `09`) so generated views compose real typed records.
2. **Tier 1 — Declarative Reactive Lenses**: Register lazy `10-software-generation` `CapabilityModule` (`0 kB` boot cost), define the versioned declarative Lens schema (typed query → projection/aggregation → matte darkroom view components → user-confirmed `PatchOp` actions), and ship deterministic Lens templates + export/import.
3. **Tier 2 — OCAP Permission Broker & Opaque-Origin Sandbox**: Implement default-deny `OcapBroker` (`INV-023`), opaque-origin `<iframe sandbox="allow-scripts">` host (lint-enforcing prohibition of `allow-same-origin`), strict offline CSP (`connect-src 'none'`), `MessageChannel` RPC with rate-limiting/timeouts, off-screen suspension, and permission audit log UI.
4. **Opt-In Generation Flow**: Connect optional local/BYOK agentic authoring strictly targeting the Tier 1 Lens schema first, escalating to Tier 2 sandboxed bundles only with explicit user permission approval and pre-execution manifest diff.

### ## Acceptance tests
- **OCAP Default-Deny Policy (`INV-023` / `fixtures.json` `10`)**: Undeclared read, write, cross-workspace, or network requests return `DENY` deterministically and record an audit event; revoking a grant takes effect immediately on the next IPC call.
- **Adversarial Sandbox Escape Probe (`INV-023`)**: Run Playwright harness loading an adversarial Tier 2 widget attempting `window.parent.indexedDB`, `window.top.localStorage`, `document.cookie`, and `fetch('https://exfil.invalid')` → assert `SecurityError` / CSP block, `0` outbound requests, and `0` host state changes.
- **Transactional Write Safety (`INV-001`)**: Authorized widget submits a scoped write proposal → user approves → commits as `1` `OpLogEntry` → single-step Undo reverts widget mutation cleanly; malformed proposal is rejected with `0` partial writes.
- **Kill Switch & Off-Screen Suspension**: Infinite-loop or message-flooding widget is throttled/terminated cleanly without freezing host vault persistence.

### ## Release boundary
Deferred until Phase 00A/00B and foundational typed capabilities are proven. v1 ships **Tier 1 Declarative Lenses** (100% browser-safe, zero arbitrary JS). v2 ships **Tier 2 Opaque-Origin OCAP Sandboxed Widgets** only after all adversarial escape and broker tests pass (`INV-023`). Unconstrained same-origin codegen is permanently out of scope.

### ## Engineering references
- `docs/audit/RESEARCH.md` (§12 HyperCard, Ink & Switch Potluck/Cambria, OCAP, MDN Iframe Sandbox Escape)
- `docs/audit/DECISIONS.md` (`ADR-12`)
- `docs/audit/IMPOSSIBLE.md` (§3 Same-Origin Codegen Security Ceiling)
- `docs/audit/INVARIANTS.md` (`INV-001`, `INV-002`, `INV-023`, `INV-024`)
- `docs/audit/experiments/results/exp-02-fixtures-verify.json` (Oracle `10`)
