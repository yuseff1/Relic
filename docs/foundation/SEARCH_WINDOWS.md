# Relic Desktop 0.1.1 • 14 December 2026

This unsigned Windows x64 preview keeps the current storage format and desktop architecture. Both builds use the same application profile. Back up your library before switching versions. Close the other version before opening this one. The earlier 0.1.0 files remain available.

## Search while typing

The React session now sends references to the index only when the folder contents change. Search still runs on both text and data changes. The index scans the smallest matching set and checks each candidate against the actual fields. It preserves ranking and tie order. For the word “design” in a 10,000-item folder, a separate diagnostic counted 40,004 Set.add calls in the old query and 4 in the new one. Broad searches still score, sort and return every match.

## Measurements on the Ryzen 5 5500

Five alternating cycles ran the original search schedule, the schedule change alone and both changes in hidden Windows release builds. Each launch used the same disposable WebView2 profile. The benchmark invoked WorkerSearchClient with the corresponding synchronization schedule. It checked the full ranked array and membership set against independent expectations. Each measured run followed eight warmup queries with 40 queries over 10,000 synthetic references and returned 101,820 IDs. All 600 measured queries passed.

| Query to result | Original | Schedule only | Both |
| --- | ---: | ---: | ---: |
| Narrow median | 0.8 ms | 0.1 ms | 0.1 ms |
| Narrow p95 | 1.3 ms | 0.4 ms | 0.2 ms |
| Broad median | 5.7 ms | 4.9 ms | 3.3 ms |
| Broad p95 | 6.6 ms | 5.5 ms | 3.6 ms |

Each cell is the median of five run statistics. The five broad medians ranged from 5.7 to 5.9 ms before and 3.1 to 3.4 ms after. Narrow medians rounded to 0.8 and 0.1 ms respectively across all five runs. The timer resolves about 0.1 ms here. Treat submillisecond ratios cautiously. The independent differential run checked 4,200 queries across edits and deletions, with 473,950 returned IDs in identical order.

This measures a warm index from the client call through ranked results. It excludes React scheduling, initial indexing, storage reads and screen presentation. It cannot certify 10 ms visible search, 250k SQLite search, startup, GPU frame time or idle memory. The next measurement should trace actual typing through the displayed frame.

## Repeat the checks

From the repository root in PowerShell, run the following against the release build.

```powershell
node --import tsx --test src/core/searchClient.test.ts
node --import tsx tools/bench-search.ts
pwsh -NoProfile -File tools/verify-desktop.ps1 -Restarts 5
```

The Node benchmark compares the old and new scheduling policy with the current index in fallback mode. The packaged verification command prints its profile path and includes search results in each restart report. Only isolated verification profiles run this benchmark. Regular use loads no benchmark data. The full verification elapsed time now includes this extra work on restarts.
