# 01 · Creative intelligence

[Sequence](README.md) · [Build loop](LOOP.md) · [Shared contracts](ENGINEERING.md)

A designer saves a poster for one letter pair and a video for a transition. Preserve exactly which detail mattered and use confirmed preferences to find other examples.

## Interaction

Select an image → Mark detail → drag a crop or adjust with arrow keys. Commit without naming. Optionally add “Only the tight type” or “Avoid this for Brand A”. Selecting the detail later reveals the parent in place. “Find related” temporarily highlights results. Escape restores the original camera, selection and positions.

## Implementation order

1. Add a versioned annotation with source ID, source hash, orientation-correct normalized rectangle or time interval, scope, optional note, and explicit preference (unknown, prefer, avoid). Keep an untouched source. Distinguish the fact of marking from an endorsement. Support manual cross-links.
2. Handle screen → world → rendered media bounds → normalized source, excluding letterboxing. Clamp and reject empty rectangles. If the source changes, flag the anchor for review. Delegate frame timing to 03.
3. Index notes, tags and palette features locally. Rank explicit matches before approximate neighbors. Keep existing kind, tag and archive filters in search.ts. Give each match one verifiable reason. Count related crops from one source once when summarizing taste.
4. Evaluate optional local image/text embeddings in a worker against this baseline. Pin preprocessing and model revision, normalize vectors, compare exact cosine search before introducing approximate indexing. At 100k × 512 float32 values, raw vectors alone need 204.8 MB. Read shards on demand. Check model redistribution and download size first. CPU fallback or lexical search must remain usable.
5. Produce an editable summary from repeated confirmed examples with links and counterexamples. Keep local scopes separate. Revoke a preference and invalidate dependent summaries. Never train from proximity alone.

## Acceptance tests

- At 0.5×, 1× and 2.1× zoom, select the same area of a rotated photo. Round-trip source edges within one source pixel. Undo, duplicate, reload and relink.
- With two conflicting project preferences, query each in turn. No out-of-scope result or rejected trait may be presented as confirmed. Deleting a note removes it from search and explanations.
- Freeze 20 queries with human relevance labels before tuning. Hold out entire source families. Report precision@5 as relevant hits divided by five per query, mean, misses and p95 on identical data. Promote semantic ranking only if mean improves and explicit exact matches stay intact. If labels are missing, ship deterministic retrieval and mark personalization unvalidated.

## Release boundary

The first release ends with detail capture, evidence-linked retrieval and correction. A local model earns its place through the comparison. Do not make a universal taste predictor claim.

## Engineering references

- [W3C selectors](https://www.w3.org/TR/annotation-model/) — Borrow source-relative anchors for regions and time.
- [CLIP research](https://proceedings.mlr.press/v139/radford21a.html) — Image/text matching suggests related material. It cannot establish personal preference.
- [ONNX Runtime Web](https://onnxruntime.ai/docs/get-started/with-javascript/web.html) — Benchmark operator support and CPU fallback on the actual target.
