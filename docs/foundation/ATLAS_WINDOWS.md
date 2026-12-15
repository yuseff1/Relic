# Atlas · Windows 0.1.7 · experimental

**Off by default. Human quality gate failed.** In a local workspace, open Library → Atlas preview. Open an image folder and use Atlas at the upper right. Use the same switch to turn it off. Demo Studio is excluded. No network, model, telemetry or paid service is involved. Nothing was published.

### How to explore

Each image above the lines represents the group below it. A representative may also appear among its children. The count is the number of underlying images. Each image occupies one leaf. Click a child to descend. Click the top image to go back, or use Back. Hover a child to compare it to its parent. On the canvas use arrow keys, Enter and Backspace. Wheel, trackpad and +/− zoom. Fit returns to the branch. Done or Escape exits the read-only dialog. The original engine stays mounted and receives no Atlas camera or layout writes.

Analysis works on direct images in the active folder. Other files and nested folders stay in the library. Missing or undecodable images appear in an unavailable list. Very similar items may still be different files. Where the active signal cannot separate items, pages use stable ID order with a page label. The stable grouping guarantee applies to an unchanged set of IDs and pixels. Adding images can change the tree.

### Measurement model

Relic decodes local image blobs to 32×32 samples in a dedicated WebView2 worker, two decodes at a time. Alpha composites against the canvas. No Rust rewrite. Only the existing canvas, spatial index, IndexedDB and local worker APIs are needed.

- Color measures a 4×4×4 RGB histogram. The swatch number is a bin center.
- Composition compares an 8×8 grid of normalized brightness using a standard deviation floor for flat images. It tolerates exposure shifts. Grid coordinates start at 1.
- Structure uses unsigned gradient directions in 4×4 regions. The displayed fraction counts gradients over 0.15.
- Texture averages the absolute four-neighbor Laplacian per region. Contrast measures regional RMS deviations.
- Overall takes a weighted average of capped L1 distances normalized by 2, 92, 5, 4 and 5. Weights in order are 10%, 39.375%, 22.5%, 11.25%, 16.875%. Lower is closer. This distance is not a probability. Parent distance compares the two displayed representatives. Center spread averages distances to a feature mean.

Offline design review considered whole-image histograms (lose location), global perceptual hashes (weak for recoloring and interpretation), local gradients and spatial pooling. Exhaustive linkage needs a quadratic distance matrix. The implementation uses bounded, divisive farthest-first grouping, up to four pivots per split, starting nearest the centroid. Each group displays the member closest to its center. Stable ordering breaks ties. At depth 12 or zero distinguishable distance, stable pagination guarantees termination. At most six children and one parent are visible per branch. No new external sources were retrieved under the offline constraint.

### Evaluation and decision

The frozen development set uses duplicate, recolored and changed-shape positives against reflected distractors of identical palette. Color scored 0/120 including 40 ties. At 20% color weight the mix scored 119/120. The 5%, 10%, 15%, 20%, 30% and 40% sweep scored 120, 120, 119, 119, 98 and 98. We selected 10% before opening the human test. Each non-color channel alone also scored 120. This deliberately adversarial development set is too simple to predict taste.

One blind human ballot used five bundled originals and all 30 distinct anchor and candidate-pair comparisons. No ties. Overall matched 18/30 (60%), Color 14/30 (46.7%). Composition 17, Structure 12, Texture 14 and Contrast 12 are diagnostic. The five images repeat across questions. This is a pilot with one reviewer, not a population estimate or a test of the user's entire library. Passing needs at least 24 and a win over Color. The executable remains experimental.

An exhaustive ordering of the ten unordered image pairs permits at most 27 agreements for a symmetric distance on this ballot. A retrospective grid of all 10,626 nonnegative mixes in five-point increments peaked at 21. This is an in-sample diagnostic, not a bound on all possible algorithms. The website and poster were often linked despite very different palettes. Future work should test multiscale blocks, text-like stroke runs and alignment, then freeze a new model before collecting independent votes on unseen photos. Do not reuse this ballot as a holdout.

### Windows measurements

Ryzen 5 5500, RTX 5060, 16 GB Windows x64, hidden unsigned release, three independent disposable profiles. Ten runs each after priming, 1,460 distinct generated 32×32 PNG blobs, nearest-rank percentiles. Full tree equality checked every run. Production module 419,571 bytes, below 420,000.

| Worker request to usable tree | p50 | p95 | Worst |
| --- | ---: | ---: | ---: |
| New worker, cached PNGs, signatures bypassed | 407.6 ms | 473 ms | 521.7 ms |
| New worker, IndexedDB snapshot | 21.1 ms | 30.6 ms | 53 ms |
| Same worker, memory hit | 0.1 ms | 0.3 ms | 0.4 ms |

The initial signature-only cache took 102 ms p95 on ten runs. One replaceable snapshot for up to 5,000 members now stores the last successful source list, mode, points and tree. The per-content signature occupies 912 bytes (228 floats). The last snapshot duplicates those 912 bytes plus metadata. These figures exclude IndexedDB implementation overhead. RAM analysis expires after two minutes outside the view. Disabling the feature releases RAM. Derived hashes and signatures remain in local IndexedDB, separate from the backed-up originals.

Times exclude DOM presentation, first full-size file decode and file selection. The memory-hit number is a lookup. It does not certify first paint under 50 ms. Whole verification process tree private commit p50/p95 by run was 511.5/560.3, 453.7/536.8 and 392.0/520.9 MiB. CPU times sampled across processes were 21.91, 20.97 and 19.23 CPU seconds over 14.94, 13.07 and 12.50 seconds. Includes startup, smoke tests, generating thumbnails, decoding five controls and all benchmark repetitions. Sampling may miss short-lived processes. These numbers cannot isolate the cost of Atlas alone.

### Reproduce offline

Use installed dependencies. Keep private photos out of version control. The desktop verifier uses generated files and bundled controls only.

```powershell
node --import tsx tools/atlas-eval.ts
node --import tsx tools/atlas-ballot.ts "$env:TEMP/Atlas-blind.html"
npm test
npm run desktop:test
npm run desktop:build
./tools/verify-desktop.ps1 -Restarts 2
./tools/atlas-windows.ps1
node --import tsx tools/atlas-score.ts "<verification directory>/report.json" "<30 ballot digits>"
node tools/check-relic.mjs
```

The packaged UI check toggles the flag, opens an actual folder image, zooms, exits with Escape and compares the underlying canvas pixels. It also exercises all six modes, keyboard branch selection, Enter, Backspace and unchanged item coordinates on 18 generated images. Automated coverage does not substitute for hands-on visual inspection at different display scales.
