# Capability Audit — `07-codebase-explorer`

**Source Brief**: [`docs/capabilities/07-codebase-explorer.md`](../../capabilities/07-codebase-explorer.md)
**Verdict**: **`APPROVED WITH CONDITIONS`** *(High-craft technical capability with strong oracle `07` Tarjan SCC foundation; requires explicit TS Compiler API vs. Tree-sitter engine split, browser-snapshot vs. Windows-sidecar repo-watch boundary, and visual aggregation rules so 5,000-file repos don't explode into unreadable hairballs).*

---

## 1. Present Behavior (`reproduced here`)

- **Present in `src/`**: Not yet implemented.
- **Oracle `07` Verified (`exp-02`)**: Barrel re-export resolution (`export * from`) + deterministic **Tarjan Strongly Connected Components (SCC)** circular dependency detection passed `fixtures.json` verification.

---

## 2. Missing Requirements & Mistaken Assumptions

- **Missing**:
  1. **Semantic vs. Syntactic Engine Split (`ADR-09`, `RESEARCH.md` §8.2)**: Tree-sitter alone cannot resolve TypeScript `tsconfig.json` `paths`, `baseUrl`, `package.json` `exports`, or barrel re-exports accurately; regex import scraping breaks on comments and multiline imports. Must use the **TypeScript Compiler API** (for TS/JS module resolution) + **Tree-sitter** (for multi-language Python/Rust/Go/C++ syntax graphs), both off-main-thread.
  2. **Browser Preview vs. Windows Sidecar Input Boundary (`IMPOSSIBLE.md`)**: Browser tabs cannot reliably run recursive `ReadDirectoryChangesW` filesystem watches or spawn `git` across a `100k`-file monorepo. Scope **Browser Preview v1** to folder drop (`webkitdirectory` / File System Access snapshot) or `.zip` repo archive up to `<= 2,500` files; route live filesystem watching, `git blame`/history, and `> 2,500`-file monorepos to the **Windows Desktop Sidecar (`D:\Relic`)**.
  3. **Graph Visual Aggregation (Anti-Hairball Rule)**: Dropping 1,500 file nodes and 8,000 raw edges directly onto the canvas creates an unusable node-link spaghetti mess and blows the `1,500`-visible-item Canvas 2D budget (`PERFORMANCE.md`). Must default to **directory/module-level collapsed clusters** with interactive progressive drill-down, highlighting SCC cycles and blast-radius paths on selection rather than rendering every edge simultaneously.
  4. **Deterministic Graph Identity**: Key every `CodeGraphPayload` to `{ repoName, commitShaOrContentHash, parserVersion }` so snapshots can be diffed cleanly and never mix stale symbols across branches.
- **Mistaken Assumptions**:
  1. Treating Tree-sitter syntactic imports as equivalent to real TypeScript module resolution.
  2. Rendering full raw file-to-file dependency graphs for large repos without hierarchical clustering.

---

## 3. Design & Data Implications

- **Data (`ARCHITECTURE.md` §4.3)**: `CodeGraphPayload` (`snapshotHash`, `languageSet`, `modules: [{ id, path, kind, loc, exportCount }]`, `edges: [{ from, to, kind: 'import'|'reexport'|'type-only' }]`, `sccs: string[][]`, `unresolvedImports: string[]`). Never store raw full-repo source text inside `VaultItem` JSON.
- **UI**: A codebase snapshot appears as a clean spatial **Architecture Board** on the canvas showing top-level module clusters + cycle count badge (`tabular-nums`). Selecting a module reveals its incoming/outgoing blast radius, SCC cycle path, and source excerpt in the focused matte Inspector.

---

## 4. Chosen Approach vs. Rejected Alternatives

- **Chosen**:
  - **Worker-hosted Indexing Engine**: TypeScript Compiler API (in-memory virtual `CompilerHost` inside a dedicated Worker for TS/JS) + Tree-sitter WASM (for non-TS languages) + exact **Tarjan SCC** (`INV-020`, order-invariant).
  - **Hierarchical Cluster-First Canvas View**: Group by directory/package boundary by default; render edges strictly for selected/hovered module or highlighted SCC cycles; lazy-load source files on inspect.
  - **Dual Runtime**: Folder-drop / `.zip` snapshot in Browser Preview v1 (`<= 2,500` files); live local watcher + git diff blast-radius in Windows Desktop Sidecar v2.
- **Rejected**: Regex import parsing; rendering 10,000+ raw edges simultaneously on Canvas 2D; bundling TypeScript compiler (`~3 MB`) into the initial Relic boot chunk (`INV-024` requires strict lazy worker loading!).

---

## 5. Dependencies, Budgets, Failure Cases & Release Criteria

- **Dependencies**: Phase 00A (`VaultPort`, `OpLogEntry`, `INV-024` lazy splitting) + Phase 00B (Worker architecture).
- **Budgets**: **`0 kB` boot chunk impact** (TS Compiler API / Tree-sitter WASM live exclusively in lazy Worker); indexing `1,000` TS files `<= 3 s` in Worker with `0` main-thread pan stutter; Tarjan SCC over `10,000` nodes / `50,000` edges `<= 25 ms`.
- **Failure Cases**: Broken/missing `tsconfig.json` (graceful fallback to relative/Node resolution with explicit `unresolvedImports` count); binary/minified `node_modules` or `dist` folders inside dropped directory (auto-ignored via default `.gitignore` / ignore-list before reading bytes); circular `export *` re-export loops (caught cleanly without stack overflow via iterative Tarjan SCC).

---

## 6. Concrete Replacement Wording (Keyed to Original Headings)

### ## Interaction
Drop a project folder or `.zip` archive onto Relic (or attach a local repository via the Windows Desktop Sidecar) to place a spatial Architecture Board on the canvas. To prevent node-link hairballs, boards default to collapsed directory/module clusters showing file counts, lines of code (`tabular-nums`), and circular-dependency badges. Selecting any module highlights its exact incoming/outgoing blast radius and any strongly connected dependency cycle (including cycles hidden behind `index.ts` barrel re-exports), while clicking Inspect opens a quiet read-only source preview and symbol outline without turning Relic into an IDE.

### ## Implementation order
1. Register lazy `07-codebase-explorer` `CapabilityModule` (`0 kB` boot cost; all parser dependencies isolated inside an on-demand Worker) and `CodeGraphPayload` schema.
2. Implement default ignore filtering (`node_modules`, `.git`, `dist`, binary files) and pure-TS **iterative Tarjan SCC** (`INV-020`) guaranteed deterministic regardless of file traversal order.
3. Implement **TS/JS Semantic Resolver** (lazy Worker virtual `CompilerHost` handling `tsconfig.json` `paths` and `export *` barrel re-exports) plus **Tree-sitter WASM** syntactic adapter for Python/Rust/Go/C++.
4. Build the **Cluster-First Architecture Board** on the canvas (directory aggregation, selection-revealed blast-radius edges, cycle isolator, and read-only Inspector source viewer).
5. Define the `RepoWatchPort` sidecar interface for Windows live filesystem watching, git commit diffing, and `> 2,500`-file monorepos (`LOCAL_CHECKS.md`).

### ## Acceptance tests
- **Barrel Re-Export & Tarjan SCC (`INV-020` / `fixtures.json` `07`)**: Resolve cycle `A → index.ts (export * from './B') → B → A` accurately across 20 shuffled file-order permutations, producing identical sorted SCC sets with zero stack overflow.
- **Ignore-List & Unresolved Honesty**: Dropping a repo containing `node_modules/` and broken import paths ignores `node_modules` automatically and surfaces unresolved imports transparently in metadata without crashing.
- **Zero Boot Bloat & Worker Isolation (`INV-024`)**: Initial boot bundle adds `0 kB` from TypeScript/Tree-sitter; indexing Relic's own codebase completes in `< 2 s` in Worker with `0` dropped canvas pan frames.
- **Cluster Legibility**: A 1,000-file synthetic fixture renders `<= 40` top-level cluster nodes by default and displays focused edges cleanly on selection.

### ## Release boundary
Browser Preview v1 ships offline folder-drop / `.zip` indexing (`<= 2,500` files), TS/JS barrel-aware module graphs, Tree-sitter multi-language syntax graphs, iterative Tarjan SCC cycle detection, and cluster-first canvas exploration. Live filesystem watching, `git` history overlays, and `> 2,500`-file monorepos ship strictly in Windows Desktop Sidecar v2.

### ## Engineering references
- `docs/audit/RESEARCH.md` (§8 Tarjan SCC, TS Compiler API vs Tree-sitter)
- `docs/audit/DECISIONS.md` (`ADR-09`)
- `docs/audit/IMPOSSIBLE.md` (§1 Live Monorepo Watch Limits)
- `docs/audit/INVARIANTS.md` (`INV-020`, `INV-024`)
- `docs/audit/experiments/results/exp-02-fixtures-verify.json` (Oracle `07`)
