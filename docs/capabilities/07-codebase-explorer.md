# 07 · Codebase explorer

[Sequence](README.md) · [Build loop](LOOP.md) · [Shared contracts](ENGINEERING.md)

Drop an authorized TypeScript project, select a symbol and trace how one user action reaches storage. Relic itself is the first acceptance project.

## Interaction

Start with a directory overview. Select a file to reveal immediate imports, dependents and a short source excerpt with file and line. Expand one hop at a time. Show unresolved edges separately. Search must work as a list without requiring graph navigation. Save a trace as a view without moving the library.

## Implementation order

1. Accept explicitly selected source files and relative paths. Reject path traversal and duplicate normalized paths. Exclude secrets, environment files, generated directories, vendor trees, binaries and oversized files by default. Preview the import manifest. Record snapshot hash. Never run project code, package scripts, plugins or config executables.
2. Lazy-load TypeScript in a worker. Supply an in-memory CompilerHost restricted to approved paths. Parse tsconfig as data, constrain extends to the snapshot and model resolution mode deliberately. Parse static imports, type-only edges, re-exports and literal dynamic imports. Preserve unresolved expressions as unknown.
3. Give nodes snapshot-relative paths and symbols source spans. Store edges with file, span, kind and confidence. Distinguish an import from a call. Use the checker for resolvable local calls. Leave event-driven dispatch and dynamic targets unresolved unless independently proven.
4. Build forward/reverse adjacency maps. Collapse strongly connected components for overview and use bounded breadth-first traversal for paths. Cap first render at 50 visible nodes and surface hidden counts. Sort deterministically. Keep manual pins across refreshes.
5. On refresh compare hashes. Invalidate affected importers for renames, config and export changes. Verify incremental output against a clean rebuild. Only source excerpts explicitly approved by the user may leave the device.

## Acceptance tests

- Fixture A imports B, B re-exports C, C imports A. Expect three directed edges, one cycle group and no infinite recursion. Add a type-only edge, an alias and a missing file. Report exact kinds and unresolved reasons.
- In Relic at 2599dd5, locate App.tsx → core/storage.ts and the commitMutation use of replaceWorkspaceReferences. In future revisions explain changes from current source. No inferred call path may lack a resolvable span.
- An imported project with an install script, .env, duplicate paths and a nonliteral import causes no execution or outbound requests. Excluded files must have no indexed content.
- Rebuild after a rename. Compare sorted edges with fresh indexing. Time 1,000 and 10,000 synthetic modules, report peak bytes, cancellation latency and input responsiveness.

## Release boundary

Release TypeScript/JavaScript exploration first. Report unsupported languages and unresolved runtime edges. No repository execution, automatic code changes or vulnerability scanning.

## Engineering references

- [TypeScript compiler API](https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API) — Use a program and a controlled host for analysis.
- [TypeScript resolution](https://www.typescriptlang.org/docs/handbook/modules/reference.html) — Follow the project's module semantics rather than guessing by basename.
