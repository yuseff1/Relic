# 04 · Content studio

[Sequence](README.md) · [Build loop](LOOP.md) · [Shared contracts](ENGINEERING.md)

Turn a LinkedIn draft and selected references into three editable visual arguments. The author should be able to change a headline, replace an image and export without starting over.

## Interaction

Select a note and two marked details. Ask for directions. Show three compositions next to the selection at equal scale, each with a one-sentence rationale on inspection. Use different visual ideas such as repetition, contradiction and isolation. A chosen direction opens inline layer editing. Show sources on demand and offer “Export PNG”. Never post automatically.

## Implementation order

1. Parse an explicit brief with message, audience, required words, output dimensions, exclusions and permitted source IDs. Separate inspiration-only items from licensed artwork the user elects to place. Reference 01 preferences and 02 tokens by revision.
2. Define a versioned scene with artboard, ordered text, image and shape layers, bounds, alignment, typography and crop. Keep edits semantic. Share the layout engine between canvas preview and full-resolution export. Use existing placement logic on creation only.
3. Build a local composer for the three operations with constrained slots and fit rules. Never label templates as generated reasoning. If an authorized model is used, request validated scene proposals referencing approved inputs. Reject unknown IDs, fabricated quotes, invalid numbers and unsupported layers.
4. Wait for fonts, measure actual ink and break at safe boundaries. Keep a minimum readable size. Offer a copy edit or overflow warning instead of endless shrinking. Check contrast against the real crop. Cache previews outside the main navigation loop.
5. Render a separate origin-clean export from approved blobs. Reopen exported pixels for dimensions and image comparison. Track parent IDs and brief revision. Preserve a manual edit when regenerating other layers. Treat similarity scores as review cues only.

## Acceptance tests

- Fixture brief “Everyone has the same idea” with a circle and a square. Compare all three silhouettes in grayscale. Require different geometry or hierarchy and an explanation of how each communicates the message. A hue swap fails.
- Round-trip a 1080 × 1350 artboard and 1200 × 1200 variant. Assert dimensions, line breaks after font load, no cropped required words and no original media mutation.
- Exercise a long unbreakable URL, accented names, Arabic, missing image, denied export and an inspiration-only image. Verify blocked exports identify the affected layer and retain edits.
- Undo the three created results as one operation. Reload an edited result offline. Confirm zero publishing requests.

## Release boundary

Ship editing and export before scheduler integration. Require human selection for subjective quality. If references are unavailable, preserve the draft and support manual composition.

## Engineering references

- [Canvas export](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/toBlob) — Check the origin-clean guarantee before starting export.
- [TextMetrics](https://developer.mozilla.org/en-US/docs/Web/API/TextMetrics) — Measure visible ink as well as advance width.
- [Unicode line breaking](https://www.unicode.org/reports/tr14/) — Respect language-sensitive break opportunities.
