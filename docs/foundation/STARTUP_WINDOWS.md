# Relic 0.1.2 · Windows preview measurements

14 December 2026 · Ryzen 5 5500, RTX 5060, 16 GB, Windows x64. Local unsigned builds. Retain 0.1.1 for comparison. Installer packaged and hashed, installation untested.

| Measurement | 0.1.1 median | 0.1.2 median | Sample |
| --- | ---: | ---: | --- |
| Fresh profile, Rust entry to verifier | 3,807 ms | 782 ms | 3 pairs |
| Reused profile, same checkpoint | 867 ms | 571 ms | 7 pairs |
| Additional heap for 10k search entries | 86.34 MiB | 37.09 MiB | 25 per version |
| Remove 100 entries | 3.48 ms | 4.64 ms | same index runs |
| Idle private commit | 235.12 MiB | 244.57 MiB | 5 pairs |
| Idle summed working set | 401.16 MiB | 405.59 MiB | same 5 pairs |

No demonstrated idle saving. Private commit rose in four pairs, with overlapping ranges of 228.52–252.48 and 239.57–245.20 MiB. Working sets can double-count shared pages. Both counters cover seven processes, sampled 7 s after the idle marker with two saved references before loading the synthetic search benchmark. Use completed idle rounds 1–2 from final and 1–3 from remaining. One interrupted unpaired restart was excluded. Startup figures use the three fresh pairs from final, normal and remaining, plus restarts from normal only.

## What the timers mean

Hidden packaged verification mode, one isolated profile per version per batch. Fresh pairs always ran baseline first, so OS cache effects may favor the candidate. A fresh profile does not simulate a cold boot. Restart order alternated. Timers exclude process creation and end at the verification call following session initialization. They cannot establish first visible frame or first input latency. With nearest-rank p95 at these small sample counts the maximum is the p95. Fresh ranges were 3,327–4,252 vs 711–856 ms. Restart ranges were 643–948 vs 486–653 ms. Use larger samples before setting a regression threshold.

On 0.1.2 the verifier confirmed folder, note, PNG and runtime query by 1,216 ms median fresh and 583 ms on restart. It then observed at least one glass surface by 3,795 ms median fresh and 688 ms on restart. These are upper bounds. The idle test deliberately waits 20 s so its restarts are excluded from these timings. Backup hashes, corruption rejection, restore, 1,000 aborted transactions per fresh profile and restart search exercise separate correctness checks.

## Why this changed

A synchronous shader link check took 2,823 ms in a diagnostic run. A fence alone still let a 3,054 ms stall through. Enabling parallel compile before submitting the links coincided with 3–6 s waits on repeat launches. The selected path submits both programs, flushes a fence and requests parallel completion status after submission. Frames poll before binding uniforms. The existing controls remain while glass initializes. Shader source is unchanged. Drivers without the extension may still block. See [parallel compile](https://developer.mozilla.org/en-US/docs/Web/API/KHR_parallel_shader_compile) and [sync status](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/clientWaitSync).

Search keeps one posting index and regenerates trigrams from saved text on removal. Each Node process used 10,000 synthetic image and note records, one warmup, then five forced-GC samples. Five alternating process pairs. Retained heap ranges were 86.32–86.35 and 37.09–37.19 MiB. The 49.25 MiB saving costs 1.16 ms per 100 deletions. A separate randomized comparison matched 473,950 result IDs in order across 4,200 queries. This heap experiment excludes WebView2 and native processes.

## Open targets

Both readiness medians exceed the 250 ms cold and 100 ms warm goals. Trace process creation, WebView2 initialization, first presented frame and first handled input together. For the 100 MB idle target, capture GPU allocations before and after the first glass draw. A baseline sample attributed 136.47 MiB of private commit to the GPU process and 5.41 MiB to the Rust host. One sample cannot identify which resources are reclaimable.

## Reproduce from the repository root

Use two distinct output directories that do not yet exist. The script creates disposable verification profiles under the system temp directory. Local evidence lives under Relic-Desktop/startup-1214.

```powershell
$root = "$HOME/Documents/Codex/Relic-Desktop"
$versions = @{Baseline="$root/Release-0.1.1/Relic.exe"; Candidate="$root/Release-0.1.2/Relic.exe"}
./tools/compare-startup.ps1 @versions -OutDir "$root/repeat-start" -Pairs 7
./tools/compare-startup.ps1 @versions -OutDir "$root/repeat-idle" -Pairs 5 -Idle
node --expose-gc --import tsx tools/bench-index-memory.ts
```
