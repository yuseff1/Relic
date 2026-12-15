# Offline Atlas evaluation v1

Freeze before building. Run node --import tsx tools/atlas-eval.ts. Compare 120 engineering triplets against the same palette-only distance. The positive preserves layout under copying, recoloring or subject replacement. The distractor is reflected with the same pixels. Count ties separately as misses. These are development cases. Never count them as human votes.

Blind holdout uses all 30 distinct anchor and unordered candidate pairs of five shipped photographs and graphic designs. Collect one complete human ballot before revealing scores. Overall must win at least 24/30 and strictly beat Color. Always report ties and raw ballot size. Reject cherry-picking. No labels means no release. Keep a second flag gate for comparison against real collections if this small pilot passes.

Check tree coverage, deterministic order, movement isolation, duplicate handling, error counts, non-overlapping nodes and cancellation. Measure release worker on 1,460 distinct cached 32×32 RGBA thumbnails, separate from disk decode and RAM reopen. Report nearest-rank p50/p95, CPU, memory, pixel input count, output coverage and cache state. Targets are p95 under 2,500 ms and under 50 ms respectively, packed signatures under 4,096 bytes each. Keep off by default and record failures in IMPOSSIBLE.md.
