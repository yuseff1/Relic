# Capability Audit — `03-video-intelligence`

**Source Brief**: [`docs/capabilities/03-video-intelligence.md`](../../capabilities/03-video-intelligence.md)
**Verdict**: **`REQUIRES EXPERIMENT`** *(High architectural value, but splits cleanly across Browser Preview vs. Windows Desktop Sidecar; cannot assume FFmpeg.wasm or universal browser codecs for 4K/VFR/Whisper — must fix `CS-04` video poster bug first and benchmark real codecs + RTX 5060 pipeline on `LOCAL_CHECKS.md`).*

---

## 1. Present Behavior (`reproduced here`)

- **Broken Local Video Poster Rendering (`CS-04`, P1)**: `src/App.tsx:802-852` extracts `posterAssetId` on local video drop and stores it in IndexedDB, then **drops the ID**; `CanvasEngine.ts:1276` passes the video blob `assetId` into `new Image()`, rendering a broken blank rectangle for every real uploaded video. (Only the synthetic Demo Studio `"Light Study 04"` card works because it draws procedural vector shapes instead of a real video blob.)
- **Oracle `03` Verified (`exp-02`)**: VFR microsecond timestamp lookup (`95000 us → 40000 us`) and half-open shot interval `[40000, 140000) → [40000, 100000]` passed `fixtures.json` verification.

---

## 2. Missing Requirements & Mistaken Assumptions

- **Missing**:
  1. **Explicit Web Preview vs. Desktop Sidecar Capability Split (`ADR-08`, `IMPOSSIBLE.md`)**: Browser WebCodecs / `<video>` + `requestVideoFrameCallback` supports short browser-decodable `H.264`/`VP9`/`AV1` files, but fails on `ProRes`, `MKV`, many 10-bit `HEVC` profiles, and fast multi-hour `whisper.cpp` transcription (`RESEARCH.md` §5.1–5.3). Must explicitly scope **Web Preview v1** (browser-native codecs, PTS frame scrubber, manual/keyframe markers, storyboard strip) vs. **Windows Sidecar v2** (`FFmpeg` + `PySceneDetect`/native histogram cuts + `whisper.cpp` CUDA/DirectML on RTX 5060).
  2. **Negative/Non-Zero Stream `start_time` & Audio/Video Drift**: Real camera/screen VFR files often begin at `ptsUs > 0` or have dropped frames (`15–60 fps` swings). Every timestamp must store integer `ptsUs` relative to stream PTS + normalized display offset, never `frameIndex / nominalFps` (`INV-016`).
  3. **Decoded `VideoFrame` Cleanup & VRAM Budget**: Forgetting `frame.close()` in WebCodecs leaks GPU surfaces immediately and stalls Chromium's video decoder pipeline on RTX 5060 (8 GB VRAM).
- **Mistaken Assumptions**:
  1. Assuming `FFmpeg.wasm` can replace native FFmpeg for large local video libraries inside a browser tab (`wasm32` 4 GB limit + 10–30× CPU slowdown).
  2. Assuming HTMLVideoElement `currentTime` seeking is frame-accurate without `requestVideoFrameCallback` / WebCodecs PTS verification.

---

## 3. Design & Data Implications

- **Data (`ARCHITECTURE.md` §4.3)**: `VideoIndexPayload` stores `{ durationUs, startPtsUs, isVfr, codec, shots: [{ startUs, endUs, keyframeSha256 }], transcript: [{ startUs, endUs, text, confidence }], markers: [{ ptsUs, note, frameSha256 }] }`. All keyframes stored as `<= 512 px` deduplicated SHA-256 blobs in `BlobRecord`.
- **UI**: On canvas, a video card displays its real poster frame (`CS-04` fix) + crisp `tabular-nums` duration badge; hovering/scrubbing previews cached storyboard sprites without opening a full NLE timeline. Full frame-accurate scrub, shot strip extraction, and transcript jump open inside the focused Inspector / canvas storyboard board.

---

## 4. Chosen Approach vs. Rejected Alternatives

- **Chosen**:
  - **Phase 03A (Web Preview — Browser-Native)**: Fix `CS-04` in Phase 00A; implement microsecond PTS timeline model (`INV-016`), `<video>` + `requestVideoFrameCallback` frame stepping, explicit codec capability probing (`VideoDecoder.isConfigSupported`), manual & lightweight keyframe extraction to canvas cards (`frame.close()` enforced), and half-open shot interval annotations.
  - **Phase 03B (Windows Sidecar — RTX 5060 Native)**: Native `FFmpeg` demux/transcode/keyframe extraction, deterministic shot boundary detection, and local `whisper.cpp` CUDA/DirectML transcription behind the same `VideoProcessorPort` interface (`LOCAL_CHECKS.md`).
- **Rejected**: `FFmpeg.wasm` for multi-GB video processing; constant-FPS frame math (`frame * 1000 / 30`); cloud transcription by default.

---

## 5. Dependencies, Budgets, Failure Cases & Release Criteria

- **Dependencies**: Phase 00A (`CS-04` poster fix, SHA-256 blob store, `VaultPort`) + Phase 00B (`ImageBitmap` LRU, Worker boundary); optional Phase 01 (visual search across extracted keyframes).
- **Budgets**: `0 kB` boot cost (`INV-024`); max `4` simultaneously open `VideoFrame` objects (strict `try/finally { frame.close() }`); extracted storyboard strip thumbnails `<= 320 px` WebP; zero canvas pan stutter during background indexing.
- **Failure Cases**: Unsupported codec (`ProRes`/`HEVC 10-bit` in browser → honest recovery banner `"Requires Relic Desktop Sidecar for HEVC/ProRes"` instead of broken black frame); VFR seek landing on nearest keyframe (`ptsUs` displayed truthfully, never faked); corrupt/truncated container (clean error, vault intact).

---

## 6. Concrete Replacement Wording (Keyed to Original Headings)

### ## Interaction
Video references display their real persisted poster frame on the canvas with `tabular-nums` duration metadata. Hover-scrubbing previews lightweight storyboard frames when indexed; clicking Inspect opens a focused video review drawer with microsecond-truthful `PTS` playback, frame-by-frame stepping (`requestVideoFrameCallback`/WebCodecs where supported), one-click `"Extract frame to canvas"` (creating a linked image reference preserving source video ID and exact `ptsUs`), half-open shot strips, and clickable transcript jumps. Unsupported desktop codecs in Browser Preview display a clear, non-destructive recovery message pointing to the Windows native sidecar rather than failing silently.

### ## Implementation order
1. Confirm `CS-04` (`posterAssetSha256`) is fixed in Phase 00A and register lazy `03-video-intelligence` `CapabilityModule` (`0 kB` boot cost) + `VideoIndexPayload` schema.
2. Build pure-TS VFR microsecond timeline & half-open interval (`[startUs, endUs)`) core (`INV-016`) handling non-zero `startPtsUs` and zero-gap/zero-overlap shot partitioning.
3. Implement **Browser Preview (`VideoProcessorPort` Web Adapter)**: codec probe (`isConfigSupported`), `requestVideoFrameCallback` / WebCodecs frame capture with strict `VideoFrame.close()` resource guards, storyboard sprite extraction, and `"Extract frame to canvas"` with provenance back-link.
4. Implement **Windows Desktop Sidecar (`VideoProcessorPort` Native Adapter)** on `D:\Relic`: native `FFmpeg` demux/keyframe/scene-cut pipeline + local `whisper.cpp` GPU transcription on RTX 5060 (`LOCAL_CHECKS.md`).

### ## Acceptance tests
- **VFR & Half-Open Invariant (`INV-016` / `fixtures.json` `03`)**: Lookup `95000 us` resolves `40000 us`; interval `[40000, 140000)` includes `40000` and `100000` and excludes `140000`; non-zero `startPtsUs` stream maps accurately with zero gaps/overlaps.
- **Real Video Poster & Frame Extraction (`INV-009`)**: Drop real `.mp4`/`.webm` → reload → poster renders non-blank; extract frame at `ptsUs` → new image card carries source `videoItemId` and exact `ptsUs`, survives reload, and undoes cleanly.
- **Resource & Codec Failure Safety**: Decoding 100 frames via WebCodecs leaks `0` unclosed `VideoFrame`s; unsupported codec fixture surfaces clear recovery copy with `0` uncaught exceptions.
- **Hardware Soak (`LOCAL_CHECKS.md`)**: Benchmark 1080p/4K VFR clip shot-cut + `whisper.cpp` throughput and peak VRAM/RAM (`<= 4 GB` system RAM) on Ryzen 5 5500 + RTX 5060.

### ## Release boundary
Browser Preview v1 ships VFR PTS playback/stepping, poster persistence, storyboard preview, manual/keyframe frame extraction to canvas, and codec honesty for browser-native `H.264/VP9/AV1`. Full local transcoding, HEVC/ProRes, automated scene cuts on large videos, and GPU Whisper transcription ship strictly in Desktop Sidecar v2 after RTX 5060 verification.

### ## Engineering references
- `docs/audit/RESEARCH.md` (§5 WebCodecs, RVFC, VFR, PySceneDetect, whisper.cpp)
- `docs/audit/DECISIONS.md` (`ADR-08`)
- `docs/audit/IMPOSSIBLE.md` (§1 Video & WASM 4 GB Limits)
- `docs/audit/INVARIANTS.md` (`INV-009`, `INV-016`, `INV-024`)
- `docs/audit/LOCAL_CHECKS.md` (Windows FFmpeg + RTX 5060 Whisper checks)
