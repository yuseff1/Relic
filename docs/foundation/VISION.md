# Relic Foundation · Vision & Scope

## What Relic Is Today

Relic is a private, local-first spatial creative library on an infinite dark canvas (`#101010`). Users capture, arrange, search, inspect, and persist visual references, videos, articles, websites, typography specimens, and notes locally with zero cloud requirement and zero paid inference on the core path.

Phase 00A and Phase 00B already addressed the major P0/P1 defects recorded in `docs/audit/`:
- Transactional patch-based IndexedDB persistence (`WorkspaceMutationController` + `commitWorkspacePatch`),
- Full 256-bit SHA-256 asset hashing,
- Server-side IP-pinned media fetching (`src/server/mediaFetcher.ts`),
- Incremental R-tree spatial indexing (`src/core/spatialIndex.ts`),
- Off-main-thread Web Worker search (`src/core/search.worker.ts`),
- Bounded LRU thumbnail caching (`src/core/thumbnailCache.ts`),
- Streaming NDJSON v2 backup export/import, and
- Modular UI (`src/App.tsx` at 214 lines; production main bundle ~356 kB raw / ~111 kB gzip).

## What Relic Is Becoming

Relic is evolving from a static reference board into a **programmable spatial computing environment where humans and AI agents collaborate on the same infinite canvas**.

On a single workspace, a user can place and connect:
- Static and media references (`reference`, `media`: images, typography, videos, audio),
- Structured documents and notes (`document`: articles, specs, briefs, notes),
- Live external or local web surfaces (`web-preview`: websites, tutorials, staging apps),
- Interactive developer tools (`terminal`: PTY sessions, build logs),
- Structured AI agent sessions (`agent-session`: Claude Code, Codex, OpenCode, or custom agents working through structured protocols), and
- User-generated personal software (`generated-app`: sandboxed interactive micro-apps created via natural language).

Humans select objects on the canvas, link relationships between them, grant bounded capabilities to agents, observe execution live, interrupt or undo any action, and resume across restarts without losing state.

## Non-Negotiable Preservation Rules

Foundational engineering must **not** redesign the existing product:
1. **Visual identity preserved**: Infinite `#101010` darkroom canvas, monochrome Liquid Glass (`#f2f2f2` primary ink, zero decorative blue/amber accents), continuous corner radii, existing `PromptBar` (`GooeyInput` + `PromptInput` + `ModelPicker`), minimal four-corner floating HUD, and zero permanent sidebars.
2. **Offline & local-first core**: Capture → place → inspect → undo/redo → restart → find works with zero cloud database, zero account login, and zero LLM calls.
3. **Existing user data preserved**: Every existing IndexedDB workspace, reference, asset, and v1/v2 backup loads and migrates safely without data loss.
4. **Bundle discipline**: Main browser JS stays `<= 450 kB` raw / `<= 140 kB` gzip; CSS stays `<= 60 kB` raw; zero demo JPEGs in the boot chunk; zero stock icon packages (`node tools/check-relic.mjs` passes).

## Explicit Non-Goals of This Foundation Phase

To avoid speculative abstractions and premature complexity, this foundation phase explicitly does **not**:
- Build full production UIs for embedded terminals, code editors, or multi-agent chat panes;
- Ship unverified native shell execution or arbitrary host filesystem access inside the browser runtime;
- Add a cloud database, SaaS backend, telemetry, or mandatory AI inference;
- Write uncompiled Rust files in this container (where `rustc`/`cargo` are absent) and present them as verified production code.

Instead, we build the **smallest complete, verified Relic Runtime** — shared identically by the React UI and a real headless programmatic interface — backed by both browser IndexedDB and real WAL-mode SQLite (`node:sqlite`), proving every architectural contract before the native Windows shell and rich interactive object views are layered on top.
