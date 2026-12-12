# 10 · Software generation

[Sequence](README.md) · [Build loop](LOOP.md) · [Shared contracts](ENGINEERING.md)

Select references and ask for a reusable tool. First proof: generate a live palette comparison tool, save it, reopen with new inputs and revise it without losing a manual selection.

## Interaction

Show the selected input count and requested access above the prompt. Insert a preview beside the selection. The user can try it, inspect sources, change a control or discard it. “Keep tool” saves a versioned definition. “Run on selection” makes a separate instance. Collapse inactive tools to static previews.

## Implementation order

1. Begin with a small declarative format. Example: two image slots → palette extraction → pairwise contrast → accessible swatch table and local export. Reuse 02 operations. A plan chooses among audited components and pure functions. No arbitrary JavaScript, eval, generated HTML, dynamic imports, shell or general URL fetch.
2. Validate shape and semantics separately. Require schemaVersion, allowed operation IDs and versions, typed ports, input bindings, layout, defaults and explicit limits. Close unknown fields, forbid cycles and duplicate IDs, and check type compatibility. Bind opaque handles only to the current authorized selection. Ignore any request for ambient authority.
3. Start with a deterministic local intent mapper. When an authorized model is present request a constrained plan, validate it identically, show the diff before upgrading and keep the last valid version on failure. A handwritten hardcoded demo alone does not count as generation.
4. Execute pure transforms under a host-owned scheduler. Initial limits per run: 32 steps, 50 bound items, 10 MiB structured output and 5 seconds of active compute. Tune from measurements. Check sizes before allocating, terminate runaway workers and enforce limits in the host. A worker is for responsiveness, never a security boundary for arbitrary code.
5. Keep immutable definition versions separate from mutable instance state. Give controls stable IDs and migration rules. Stage revisions against a copy, compare outputs, then accept or roll back atomically. Store operation versions so unsupported versions can open read-only. Revoke handles on cancel, workspace switch or source deletion. Exports require user action.

## Acceptance tests

- Generate comparison and a distinct palette-sorting tool from two requests. Change sort order and add a contrast filter using existing primitives. Test at least one valid unseen composition. Reject “send every file” without granting access.
- Bind new references, duplicate an instance and change one locked swatch. No state leaks between instances. Upgrade, fail migration, roll back and reload offline. Preserve prior IDs, controls and approved output.
- Test unknown operator, cyclic dependencies, giant result, time limit, unauthorized workspace ID, source deletion, malformed model response and remote instructions embedded in a note. Assert zero unexpected network or filesystem requests and no partial mutations.
- Without 02, show a read-only preview and missing dependency. In a separate fixture use 08 scoring with new inputs to prove the runtime is useful beyond palettes.

## Release boundary

Ship composition from trusted operations only. Unrestricted code generation and background automation require separate design, isolation and review. Do not claim arbitrary app support.

## Engineering references

- [JSON Schema](https://json-schema.org/understanding-json-schema/reference/object) — Constrain shape and extra fields.
- [Web Workers](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers) — Host cancellation must end outstanding execution.
- [Web capabilities](https://www.w3.org/TR/permissions/) — Make access specific, revocable and time-bounded.
- [Structured outputs](https://ai.google.dev/gemini-api/docs/structured-output) — Schema-valid output still needs application checks.
