# 02 · Design playground

[Sequence](README.md) · [Build loop](LOOP.md) · [Shared contracts](ENGINEERING.md)

Select three posters and a type specimen. Produce an editable palette and type scale, try a change on the same composition and export usable CSS without altering the references.

## Interaction

Open one compact working surface beside the selection. Show which sampled region supplied each swatch. Provide keyboard-operable controls to lock colors, change the type ratio and swap foreground/background. Original and preview share dimensions. Collapse to an ordinary canvas snapshot with a reopen affordance.

## Implementation order

1. Read local asset IDs or detail anchors from 01. Decode bounded thumbnails in a worker. Ignore fully transparent pixels and composite partial alpha onto a stated backdrop. Limit influence per source so one large poster cannot dominate.
2. Start with a deterministic histogram, then compare seeded clustering in a perceptual space. Merge near-duplicates and sort stably. Retain origin, original color and mapped sRGB result. Store locked swatches explicitly. Keep artwork colors out of the monochrome controls.
3. Build a pure token document with semantic role, value, origin, type family, base size, ratio and overrides. Never report an exact typeface from pixels alone. Use a user-chosen local family, await load and indicate fallback. Derive line heights and render text with actual metrics.
4. Calculate contrast from the final sRGB pair using linearized channels. A rating belongs to a foreground/background pair. Provide compliant alternatives without silently changing locked colors. Export validated CSS property names and escaped family values plus versioned JSON.
5. Update drag previews in memory. Persist one undo step on release. Mount the editor only while active. Reuse its token document in 04 and 05.

## Acceptance tests

- Solid, transparent, grayscale and equal-area red/blue fixtures produce stable outputs across runs and input order. A transparent image alone yields an explanation, never invented black.
- Black/white contrast is 21:1. #777777 on white is about 4.478:1 and fails normal 4.5:1 text before rounding. Flip the role mapping and verify the result.
- With a 16 px base and 1.25 ratio, steps 1 and 2 give 20 and 25 px. Test absent fonts and long Arabic labels. Round-trip JSON and apply exported CSS in an isolated fixture.
- Run 100 slider events in a gesture. Expect one history entry, unchanged sources and stable swatches after reload.

## Release boundary

Ship the working editor and export. Leave generic tool generation for 10. Avoid downloading fonts or claiming font rights.

## Engineering references

- [CSS Color 4](https://www.w3.org/TR/css-color-4/) — Use a defined mapping to displayable colors.
- [WCAG contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) — Check unrounded pair thresholds and the intended text size.
- [Font Loading](https://developer.mozilla.org/en-US/docs/Web/API/CSS_Font_Loading_API) — Wait for the actual face before measuring or exporting.
