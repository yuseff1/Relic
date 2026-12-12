# 03 · Video intelligence

[Sequence](README.md) · [Build loop](LOOP.md) · [Shared contracts](ENGINEERING.md)

From an owned clip, locate a cut, save the exact visible moment and compare the pacing of two edits. Preserve the source and let the user reopen the marked time.

## Interaction

Expand the selected video into a filmstrip anchored below it. A focused playhead owns arrow keys until Escape. Add in/out handles, direct time entry, step controls and “Save frame”. Selecting a cut displays its measured duration and source. Mark approximate capture clearly when exact stepping is unavailable.

## Implementation order

1. Inspect InspectorSheet.tsx media seeking and extraction, App.tsx handleQuickExtractFromSelection and handleExtractFrame, videoSynthesizer.ts and VideoMeta. Preserve demo tests but use real encoded clips for acceptance. Keep links separate from decodable bytes.
2. Start with a media element and requestVideoFrameCallback where available. Sequence seeks and discard outdated frames. Save actual presentation time. For verified stepping, demux a supported container, seek to a preceding keyframe and decode into presentation order using WebCodecs when supported. Do not equate currentTime or index/fps with exact VFR frame identity.
3. Represent times as integer microseconds with original timebase and sample identity where needed. Define clips as [start,end). Decode on demand. Bound queue depth, downsample for analysis and close VideoFrame resources even on cancellation. Cache by source hash, decoder settings and time. Never persist all frames by default.
4. Compare neighboring downscaled frame histograms against a rolling baseline. Coarse sampling can miss brief cuts, so refine candidates at source rate. Preserve manual cut edits as overrides. Derive shot count, median duration and a duration strip. Report uncertainty for flashes and fades.
5. Optional local transcription runs as a cancellable offline job after model consent. Link words or segments to time ranges. Expose measured segment precision. No silent remote fallback.

## Acceptance tests

- Generate test-only numbered clips with presentation timestamps logged independently. One 4 s clip at 24 fps has 96 frames, hard cuts at 1 s and 3 s, durations 1/2/1 s. The exact path must return frame 24 at 1 s and frame 23 on step back. Compare decoded frame labels plus timestamps.
- For VFR presentation times 0, 40, 100, 140 ms, a point at 95 ms resolves to 40 ms under the last-presented rule. A [40,140) selection includes 40 and 100. Verify at boundaries and after rapid reverse seeking.
- Test long static scenes, a one-frame flash, camera motion, muted video, orientation metadata, unsupported codec, source deletion and cancellation. Report false cuts and missed cuts within one-frame tolerance on a held-out labeled set.
- Repeat open/scrub/close 20 times. Verify bounded cache bytes, no accumulating live decoders and no late writes after workspace switch.

## Release boundary

Release accurate stepping only for verified codecs and containers. Keep approximate preview and local import available elsewhere. Record runtime support and any licensing review before bundling native codecs.

## Engineering references

- [WebCodecs](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API) — WebCodecs handles codecs separately from container demuxing.
- [Frame callbacks](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback) — Presented frame metadata gives better timing evidence than a slider.
- [PySceneDetect](https://www.scenedetect.com/docs/latest/api/detectors.html) — Use adaptive change detection as a comparator for difficult scenes.
