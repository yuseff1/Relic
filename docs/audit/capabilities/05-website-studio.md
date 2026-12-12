# Capability Audit — `05-website-studio`

**Source Brief**: [`docs/capabilities/05-website-studio.md`](../../capabilities/05-website-studio.md)
**Verdict**: **`REQUIRES REDESIGN`** *(Strong creative utility for capturing and studying web design systems, but the current brief under-specifies three hard security/platform constraints: opaque-origin iframe sandboxing, CORS/auth-walled capture reality, and SSRF IP pinning).*

---

## 1. Present Behavior (`reproduced here`)

- **Present in `src/`**: `src/server/mediaFetcher.ts` performs basic HTML `<meta>` / OpenGraph scraping and image fetching via `/api/capture-url`.
- **Two Defects Already Reproduced**:
  1. `CS-05`: Every pasted URL fires `/api/capture-url` silently without opt-in; Pinterest returned empty metadata (`exp-03`).
  2. `CS-11`: `mediaFetcher.ts:169-203` checks DNS via `dns.lookup` before calling `fetch(url)` without IP pinning (DNS-rebinding TOCTOU vulnerability).
- No DOM/CSS snapshot viewer, responsive viewport comparator, or sandboxed HTML preview exists yet.

---

## 2. Missing Requirements & Mistaken Assumptions

- **Missing**:
  1. **Strict Opaque-Origin Iframe Isolation (`INV-018`, `RESEARCH.md` §12.2)**: Rendering captured third-party HTML/CSS/JS inside a same-origin iframe with `sandbox="allow-scripts allow-same-origin"` allows trivial sandbox escape and complete theft/deletion of Relic's IndexedDB/OPFS vault. Captured web snapshots MUST render inside `sandbox=""` (static DOM/CSS mode, **default**) or opaque-origin `sandbox="allow-scripts"` (**NEVER** `allow-same-origin`) with a strict `Content-Security-Policy` (`default-src 'none'; img-src blob: data:; style-src 'unsafe-inline'; connect-src 'none';`) blocking live tracking beacons.
  2. **Honest Capture Boundaries (`IMPOSSIBLE.md`)**: Server-side fetching cannot reliably capture Cloudflare-protected, SPA-hydrated, or auth-walled websites. Web Studio must cleanly support three honest capture sources: (a) **Static public URL snapshot** (explicit opt-in via IP-pinned helper), (b) **User-dropped `.mhtml` / SingleFile `.html` / local HTML+CSS folder**, and (c) **Windows MV3 Browser Clipper Extension** (captures the already-rendered DOM from the user's own tab without bot-bypass hacks).
  3. **Canonical Provenance & Size Caps (`INV-005`)**: Archived HTML/CSS/images must be stored as deduplicated SHA-256 blobs capped (e.g., `<= 25 MB` per snapshot) while preserving `canonicalUrl` verbatim.
- **Mistaken Assumptions**:
  1. Assuming `/api/capture-url` can render arbitrary modern JS SPAs or bypass anti-bot walls reliably from a lightweight Express route.
  2. Assuming third-party CSS/HTML is safe to mount inline in React (`dangerouslySetInnerHTML`) or in a permissive iframe.

---

## 3. Design & Data Implications

- **Data (`ARCHITECTURE.md` §4.3)**: `WebSnapshotPayload` stores `{ canonicalUrl, capturedAt, captureMethod: 'singlefile' | 'helper-static' | 'clipper', viewportPresets: [{ label, w, h }], htmlAssetSha256, extractedFonts: string[], extractedColors: string[], byteSize }`.
- **UI**: On the canvas, a website reference renders its lightweight crisp poster thumbnail (generated once, never running live iframes on the canvas!). Clicking Inspect or `"Open Viewport Studio"` opens an isolated multi-breakpoint preview (`360px`, `768px`, `1280px`) using **static CSS-only sandboxed iframes by default**, with an explicit `"Allow sandboxed scripts (offline, zero network)"` toggle if ever needed.

---

## 4. Chosen Approach vs. Rejected Alternatives

- **Chosen**:
  - **Static-First Sandboxed Preview (`sandbox=""` + strict offline CSP)** for studying layouts, typography, spacing, and responsive breakpoints with zero script execution and zero outbound tracker requests.
  - **First-class SingleFile `.html` / `.mhtml` / local folder import** (works 100% offline in Browser Preview without bot-blocking or server scraping), paired with opt-in IP-pinned static fetch (`INV-007`) and future MV3 Clipper extension (`LOCAL_CHECKS.md`).
  - **Bridge to `02-design-playground`**: One-click `"Extract colors & type tokens"` parses archived CSS deterministically into OKLab swatches and typography specs.
- **Rejected**: Embedding live third-party `<iframe>` URLs on the canvas (breaks offline-first, leaks user IP/cookies, blocked by `X-Frame-Options`/`frame-ancestors`); running headless Puppeteer inside AI Studio container; `sandbox="allow-scripts allow-same-origin"`.

---

## 5. Dependencies, Budgets, Failure Cases & Release Criteria

- **Dependencies**: Phase 00A (`INV-005`, `INV-006`, `INV-007`, `INV-008`, `BlobRecord` SHA-256). Integrates smoothly with Phase `02` (token extraction).
- **Budgets**: `0 kB` boot cost (`INV-024`); `0` live iframes mounted on the infinite canvas (thumbnails only); max `25 MB` per archived snapshot; `0` outbound network requests when viewing any archived snapshot (`connect-src 'none'`).
- **Failure Cases**: Site returns `403`/Cloudflare challenge (saves canonical link cleanly + prompts `"Import SingleFile HTML or clip via browser extension"`); malicious `<script>` or `<meta http-equiv="refresh">` inside archived HTML (neutralized by `sandbox=""` + CSP); massive `100 MB` page archive (rejected cleanly with byte-cap message before writing partial blobs).

---

## 6. Concrete Replacement Wording (Keyed to Original Headings)

### ## Interaction
Website Studio lets you capture, archive, and inspect web interfaces across responsive viewports (`360`, `768`, `1280`, `1440 px`) without live trackers, layout breakage, or canvas slowdown. On the canvas, websites render strictly as static poster thumbnails (never live iframes). Opening a snapshot in Website Studio renders an offline, script-disabled (`sandbox=""`) preview with strict zero-network CSP, responsive frame toggles, computed CSS token extraction (handing off directly to Design Playground), and preserved canonical URL provenance. When public sites block automated fetches, Relic preserves the canonical link cleanly and accepts dropped SingleFile `.html` archives or local MV3 Browser Clipper captures.

### ## Implementation order
1. Register lazy `05-website-studio` `CapabilityModule` (`0 kB` boot cost) and `WebSnapshotPayload` schema backed by deduplicated SHA-256 blobs (`<= 25 MB` cap).
2. Build the **Offline Snapshot Renderer**: opaque-origin `<iframe sandbox="">` with strict zero-network CSP (`default-src 'none'; img-src blob: data:; style-src 'unsafe-inline'; connect-src 'none'`), explicit forbidden-attribute linter blocking `allow-scripts allow-same-origin` (`INV-018`), and multi-viewport switcher.
3. Implement **Honest Capture Inputs**: (a) drag-and-drop SingleFile `.html` / local HTML+CSS folder importer (100% offline), (b) explicit opt-in IP-pinned static URL archiver (`INV-007`) with `403`/anti-bot fallback copy, and (c) deterministic CSS color/font/spacing token extractor feeding `02-design-playground`.
4. Define the localhost IPC contract for the optional Windows MV3 Browser Clipper extension (`LOCAL_CHECKS.md`) to capture authenticated/JS-rendered tabs directly from the user's browser.

### ## Acceptance tests
- **Sandbox Escape & Zero-Beacon Security (`INV-018`)**: Load adversarial HTML fixture containing `<script>window.parent.indexedDB</script>`, `<img src="https://tracker.invalid/p.gif">`, and `<meta http-equiv="refresh">` inside Website Studio → assert `0` script execution, `SecurityError` even if opaque `allow-scripts` is toggled, and `0` outbound network requests.
- **SSRF & Privacy (`INV-006`, `INV-007`)**: Pasting a URL performs `0` network calls until user clicks `"Archive snapshot"`; opt-in fetch rejects localhost/RFC-1918 and DNS-rebinding redirects with `403`.
- **SingleFile Offline Round-Trip**: Drop a self-contained `.html` archive → view at `360px` & `1280px` → reload offline → assert identical render, preserved `canonicalUrl`, and clean undo/blob GC on delete.
- **Anti-Bot Honesty**: Opt-in archive against a `403` / Pinterest-style blocked response preserves canonical link and offers SingleFile/Clipper guidance without corrupting title or crashing.

### ## Release boundary
Browser Preview v1 ships offline SingleFile `.html` archive import, opt-in IP-pinned static public HTML archival, static `sandbox=""` multi-viewport inspection, and deterministic CSS token extraction. Authenticated/SPA live-tab capture via MV3 Browser Clipper ships in Windows PC Local Verification (`LOCAL_CHECKS.md`). Headless browser scraping farms are permanently out of scope.

### ## Engineering references
- `docs/audit/RESEARCH.md` (§12.2 MDN Iframe Sandbox Escape)
- `docs/audit/IMPOSSIBLE.md` (§1 CORS/Auth-Walled Scraping Limits)
- `docs/audit/INVARIANTS.md` (`INV-005`, `INV-006`, `INV-007`, `INV-018`, `INV-024`)
- `docs/audit/CURRENT_SYSTEM.md` (`CS-05`, `CS-11`, `CS-13`)
