# Relic · visual rules

The canvas owns the window. References carry the color. Keep the controls quiet enough to disappear while browsing and obvious enough to find without instruction. Dark by default. These initial numeric decisions are working defaults, open to refinement after rendered review.

## Composition

- No persistent sidebar, dashboard header, hero, permanent inspector or decorative grid. Keep workspace access top left, secondary actions top right, capture bottom left, zoom bottom right. Reveal properties at selection. Keep the prompt centered on the bottom edge in screen coordinates. No permanent chat column.
- Start at 24 px from desktop edges, 16 px on compact screens plus safe areas. Reserve the actual corner tool widths on both sides of the prompt. Cap the prompt at 560 px. When the remaining width drops below 280 px, move the prompt to its own row and collapse secondary tools. Verify hit regions never overlap and keyboard focus stays visible.
- Keep canvas content in world coordinates. Preserve each image's aspect ratio. Reserve media bounds before decoding. Show video time on inspection, article title and source in an editorial hierarchy, and an accurate website preview. Avoid repeating a bordered card and three labels around each object. Reveal metadata on focus as well as hover.
- Empty state gets one actionable hint such as “Paste a link or drop a file”. Once the first item arrives, get the hint out of the way. No fake sample library.

## Spacing and type

Use named spacing tokens with values 4, 8, 12, 16, 20, 24, 32, 48 px. Use 4 for tightly paired details, 8 for icon to label, 12 for compact insets, 16 for panel interiors and 24 or 32 between groups. Inside gaps must read smaller than between-group gaps. Set spacing on the parent. Shared edges and baselines must line up. Document optical corrections of 1–2 px inside the glyph or component. Do not scatter one-off margins.

Use a system sans stack with native rendering. Start with metadata 12/16, controls 14/20, reading 16/24 and titles 20/26 px. Use regular and medium weights first. Align numbers with tabular figures for time, zoom and counts. Check two-line labels, Arabic, long filenames, missing glyphs, 200% zoom and enlarged text. Keep the full label accessible when truncated.

## Night palette

| Semantic role | Starting value |
| --- | --- |
| Canvas | #101010 |
| Controls | #191919 |
| Raised and hover | #1F1F1F |
| Primary text | #F2F2F2 |
| Secondary text | #A8A8A8 |
| Essential outline | #8C8C8C |
| Focus and selection | #F2F2F2 |
| Ink on primary fill | #111111 |
| Error | #F87171 |

Define colors once as semantic tokens. Keep the interface strictly achromatic monochrome so user artwork carries all color; reserve coral-red (`#F87171`) solely for destructive actions and validation errors. Use solid `#F2F2F2` with `#111111` ink (16.9:1 contrast) for the single primary filled action per view. Check contrast on final composited pixels over white, saturated and near-black imagery. Aim for at least 4.5:1 for normal text, 3:1 for large text and meaningful control edges. Use a dark underlay beneath the focus ring on unpredictable media. Give selected and error states a shape, icon or words as well as color. Never tint original media to make a theme work.

## Original icon family

Draw each icon as a first-party SVG in one shared Relic library. No Lucide, Heroicons, Material, Phosphor, other stock glyph packs, traced Apple artwork, icon fonts or emoji substitutes. Apple-like precision comes from optical balance, restrained curves and consistent weight.

Use a 20 × 20 viewBox, 16 × 16 nominal live area, 1.5 px default rendered stroke at 20 px, rounded caps and joins, currentColor and simple silhouettes. Inspect actual 16, 20 and 24 px renders at 1× and 2×. Tune small-size geometry separately where needed. Compare circles, diagonals and squares for perceived weight. Center the ink by eye. Keep the hit box stable.

Relic's distinctive detail is a small displaced fragment, like a chip returning to its original shape. Use it selectively for domain actions.

- Capture can show a detached corner settling into an open frame.
- Extract frame can show a single offset cell leaving a filmstrip.
- Related references can use two offset outlines sharing a single corner.
- Keep close, play, zoom and undo immediately recognizable. Do not decorate every control. If a custom action is ambiguous, add a short visible label and test comprehension.

Review a contact sheet of all icons at real size before expanding the set. Outline at rest, selective fill when active. Use at least 44 × 44 CSS px for touch targets. Give every icon button an accessible name, focus indicator and tooltip that works on focus. Mirror only reading-direction symbols.

## Interaction

Provide immediate press feedback and activate on valid release. Preserve the grab offset. Drag 1:1, anchor zoom under the pointer, and allow Escape to cancel. Popovers open from their trigger, restore focus on close and reverse from the current frame. Begin with 120–180 ms for small transitions. Never delay frequent commands or animate every save across the screen. Reduced motion removes travel, inertia and scaling.

Check 360 × 800, 1280 × 720 and 1920 × 1080 with the same library. Test 100%, 125% and 200% scaling. Inspect the first save, rapid saves, keyboard navigation, extreme zoom, long text and failed media. Verify the canvas does not shift when controls or previews load.

## Confirmed feedback

- Dark default, full canvas, no permanent sidebar, corner controls, centered bottom prompt, original icons and deliberate spacing are user decisions.
- **Achromatic darkroom monochrome palette (no blue accent)** (scope: all chrome, focus/selection frames, primary buttons, active icons, video scrubber, snap guides): User rejected blue accents (`#00BCFF`/`#00A6F4`). Use pure graphite surfaces (`#101010` canvas, `rgba(24, 24, 24, 0.80)` Liquid Glass cards), crisp `#F2F2F2` primary ink, `#A8A8A8` secondary ink, solid `#F2F2F2` primary buttons with `#111111` ink (16.9:1 contrast), and `#F87171` strictly for delete/errors. Regression check: verify zero blue tokens (`#00BCFF`, `#00A6F4`, `#0088ff`) remain in app styles or canvas renders.
- **Liquid Glass floating controls & concentric `better-ui` cards** (scope: corner controls, prompt bar, popovers, selection bar, inspector sheet, video scrubber, and toasts): Combines `liquidglass.onemorethink.dev` WebGL2 refractive capsules (`GlassButton`, `GlassButtonGroup`, `RangeSlider` with `setGlassTempo('quick')`) and unified `glisse` (`Glass variant="regular"`, `Button`, `SegmentedControl`) cards using exact concentric radii (`28px` outer card = `12px` inner controls + `16px` padding; `9px` segmented thumb = `12px` track - `3px` pad), structural `1px` input borders, and 2× between-group vs within-group spacing (`16px` vs `6px`). Regression check: zoom-inspect the capture card and inspector at 2× to confirm concentric corners, single clean focus ring, >= 16:1 primary CTA legibility, and zero chalky outer double borders.


