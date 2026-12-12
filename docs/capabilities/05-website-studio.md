# 05 · Website studio

[Sequence](README.md) · [Build loop](LOOP.md) · [Shared contracts](ENGINEERING.md)

Save a page, isolate a navigation detail and redesign it as an editable responsive section. Keep the captured evidence alongside the reconstruction.

## Interaction

Present the original as a frozen preview. A small source label distinguishes link, viewport capture and imported artwork. “Rework selection” opens a paired comparison. Resize only the reconstruction. A breakpoint control, keyboard focus order and actual editable text demonstrate the result.

## Implementation order

1. Reuse 00. Accept URL-only save, dropped screenshot or an explicit browser action. Record capture date, URL, viewport, pixel ratio and scroll offset. Keep metadata preview, screenshot and source archive distinct. Never show a generic social image as a verified page render.
2. For extension capture, verify active tab identity immediately before and after the operation. Let users crop or redact locally. A webpage may deny framing or resource access. Do not bypass these restrictions. Use file import if the host lacks extensions.
3. A screenshot is flat. Allow region annotations and user-verified labels. From an authorized structured selection, extract only sanitized roles, text, bounds and selected computed styles. Discard scripts, credentials, forms and hidden data. Record inferred layout separately from observed values.
4. Build a small layout tree with stack, row, text, image and link. Use intrinsic sizing, constraints and tokens from 02. Render controlled components with inert external actions in preview. Preserve direct edits when the original changes. No page HTML injected into the app.
5. Export a dependency-light HTML/CSS section using escaped text, approved local assets and safe links. Review keyboard, reduced motion and responsive flow. Avoid a new full-site framework.

## Acceptance tests

- Test on a local fixture page with sticky navigation, nested scrolling, off-origin artwork and an unavailable font. Verify captured viewport versus full page and accurate crop coordinates at 1× and 2×.
- Test a numeric social URL with no metadata, a tab switch during capture and blocked permissions. No wrong-tab pixels, fabricated previews or unexpected network traffic.
- At 360, 768 and 1440 px, test long translated links and 200% zoom. Check reading order, no unintended horizontal scroll, usable navigation and visible focus. Reopen exported markup offline with scripts disabled.
- Confirm editing the reconstruction leaves the source hash unchanged. Undo and redo the new object.

## Release boundary

Begin with a single responsive section. No arbitrary site mirroring, credential capture, live form submission or claim of pixel-perfect reconstruction from a URL.

## Engineering references

- [Open Graph](https://ogp.me/) — A representative image has limited evidentiary value.
- [Chrome capture](https://developer.chrome.com/docs/extensions/reference/api/tabs) — Visible-tab capture requires a capable host and permissions.
- [Canvas origin rules](https://developer.mozilla.org/en-US/docs/Web/HTML/How_to/CORS_enabled_image) — Cross-origin resources can block pixel reads.
