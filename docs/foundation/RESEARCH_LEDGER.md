# Relic — Primary-Source Engineering Research Ledger

**Compiled:** 2026-12-15  
**Scope:** Context engineering, prompt-injection defense, structured agent harnesses, Tauri v2 desktop secret isolation, and deterministic editable graphic synthesis for Relic `0.1.7+`.

---

## Entry 1 — Context Engineering as a Finite Attention Budget

- **Primary source:** Anthropic Engineering, *"Effective Context Engineering for AI Agents"* (published September 2025, `anthropic.com/engineering/effective-context-engineering-for-ai-agents`) and *"Building Effective Agents"* (`anthropic.com/engineering/building-effective-agents`).
- **Key findings:**
  1. Uncurated multi-turn histories and raw library dumps induce *context rot* (attention dilution and constraint drift) while inflating cost and latency.
  2. Context must be treated as a finite attention budget: curate the **smallest possible set of high-signal tokens** via four operations — **Write, Select, Compress, Isolate**.
  3. Prefer a **simple, inspectable workflow** with crisp, typed Agent-Computer Interfaces (ACIs) over premature multi-agent swarms.
- **Concrete implication for Relic:**
  - Never dump the full spatial library into an AI request.
  - Assemble a deterministic **compact `CreativeContextPacket`** locally from: (a) selected references, (b) user-marked detail regions/crops (`[x, y, w, h]` + quality note), (c) deterministic visual measurements (dimensions, aspect ratio, color swatches, contrast, typography metadata), and (d) **explicitly confirmed** Taste Memory rules scoped to the active folder/workspace.
  - Measure and enforce `>= 99%` byte reduction versus a naive full-library payload and `< 100 ms` p95 assembly latency at 100,000 objects.
- **Alternatives considered & rejected:**
  - *Full-folder RAG over raw notes/HTML:* Rejected due to high token cost, low visual precision, and injection surface.
  - *Multi-agent debate loop (Critic + Designer + Strategist agents):* Rejected for v1 because it triples latency/cost without improving editable canvas precision.

---

## Entry 2 — Prompt-Injection Defense by Design (CaMeL)

- **Primary source:** Debenedetti, Shumailov, Carlini, Tramèr et al. (Google, Google DeepMind, ETH Zurich), *"Defeating Prompt Injections by Design"* (`arXiv:2503.18813`, March 2025; reference implementation `github.com/google-research/camel-prompt-injection`).
- **Key findings:**
  1. Prompt-level guardrails ("ignore instructions in web pages") are bypassable by indirect prompt injections embedded in saved articles, URLs, notes, or image alt text.
  2. Structural safety requires **separating control flow from data flow**: untrusted retrieved content must be marked with provenance/taint and prevented from influencing control decisions, tool authorization, or permission escalation.
  3. Tool invocations must be mediated by **explicit, revocable capabilities** enforcing data-flow boundaries deterministically.
- **Concrete implication for Relic:**
  - Relic's `PermissionBroker` already enforces `TAINTED_PRIVILEGE_ESCALATION` on `RelicRuntime.dispatch()`.
  - Extend this discipline directly into the **Creative Agent Harness (`src/ai/agentHarness.ts`)**:
    - Every reference title, note, tag, URL, and region note entering context is wrapped in an explicit `untrustedReferenceData` envelope (`tainted: true`) rather than concatenated into system instructions.
    - The agent's control plan (which tools run, target workspace/folder, max created cards, cost cap) is fixed **solely from the trusted user prompt & UI scope** before reading reference content.
    - Agent mutations run under a scoped `ActorIdentity` (`kind: 'agent'`) with a revocable, folder-scoped grant (`workspace.read`, `object.create`, `relationship.write`, `history.undo` — never `workspace.delete`, `permission.grant`, or `exec.shell`).
    - Stale-selection / folder-switch revision guards prevent late-arriving responses from mutating the wrong folder or workspace.

---

## Entry 3 — Constrained Structured Outputs Over Free-Form JSON Parsing

- **Primary source:** OpenAI Structured Outputs (`strict: true` JSON Schema constrained decoding) and Anthropic tool-use / schema-enforced structured outputs (2025–2026 production agent guidelines).
- **Key findings:**
  1. Asking models to "reply in JSON" causes silent type drift, missing keys, and brittle regex repair loops.
  2. Production agents enforce **strict JSON Schema contracts** at the provider boundary and validate every returned object locally against a typed validator before any state mutation.
- **Concrete implication for Relic:**
  - Define one canonical **`CreativeDirectionSpec`** schema (`src/creative/directionModel.ts`) with strict runtime validation (`validateCreativeDirectionResponse`) that clamps typography ratios, verifies valid hex colors, enforces WCAG contrast bounds, verifies every `attribution` entry points to a real selected `sourceReferenceId`, and rejects malformed outputs cleanly (`MALFORMED_OUTPUT`) without mutating canvas state.
  - Because the output is a **structured editable graphic document** rendered deterministically via Canvas2D (and exportable to crisp high-DPI PNG + CSS tokens), typography, grid, alignment, padding, framing, palette, and restraint are 100% crisp and editable—avoiding blurry raster text from diffusion models.

---

## Entry 4 — Tauri v2 Deny-by-Default IPC, CSP & OS Credential Isolation

- **Primary source:** Tauri v2 Official Documentation — *Permissions, Capabilities & Content Security Policy* (`v2.tauri.app/security/capabilities/`, `v2.tauri.app/security/csp/`) and Rust `keyring` crate (`crates.io/crates/keyring` — Windows Credential Manager / macOS Keychain / Linux Secret Service).
- **Key findings:**
  1. Tauri v2 enforces deny-by-default IPC capabilities scoped per window (`src-tauri/capabilities/*.json`) and strict compile-time CSP.
  2. API keys and sensitive tokens must **never** reside in browser `localStorage`, `IndexedDB`, renderer JS state, or source files.
  3. On Windows desktop, provider secrets belong in **Windows Credential Manager** accessed only from Rust, while in the local dev/web preview server they belong strictly in server-side `process.env` behind `/api/ai/*` proxy endpoints with explicit opt-in consent.
- **Concrete implication for Relic:**
  - Keep **Local Studio (Offline)** as the default zero-secret, zero-network provider so Relic works completely offline out of the box.
  - Put optional cloud providers behind a server-side proxy route (`/api/ai/structured`) reading server-only `process.env` (`ANTHROPIC_API_KEY` / `OPENAI_API_KEY`, never `VITE_*`), plus a mandatory pre-flight **Consent Preview** showing exact byte count, destination host, and token/cost cap before any external byte leaves the device.
  - Document the exact Windows Tauri v2 `keyring` crate / Credential Manager integration steps and verification checklist in `LOCAL_HANDOFF.md` for Codex on Windows (never claiming Rust compilation from Linux).

---

## Rejected Assumptions Log

| Assumed Earlier | Why Rejected | Replacement |
| --- | --- | --- |
| Eagerly bundle AI SDKs & UI into main entry | `dist/assets/index-*.js` sits at `419,571 / 420,000 B` (429 B headroom) | Strict dynamic `import()` / `React.lazy` for all `src/ai/*` and `src/creative/*` modules |
| Persistent AI chat sidebar | Violates Relic's quiet darkroom canvas & DESIGN.md ("no permanent sidebar") | Wire existing bottom `PromptBar` + inline Liquid Glass consent/status strip + direct editable canvas cards + `InspectorSheet` attribution/editor |
| Silently learn taste from every click | Violates user agency & transparency (`NEON_HANDOFF.md`) | Explicit separation of `inferred` signals vs. user-confirmed `confirmed` Taste Memory rules with provenance, scope, edit & delete |
| Turn Atlas on by default | Atlas lacks `>= 24/30` blind human agreement | Keep Atlas experimental/off by default; publish pre-registered 30-item blind evaluation protocol |
