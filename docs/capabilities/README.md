# Relic · capability builds

One agent, one verified capability at a time. This directory plans future work against the existing Relic app. It does not activate any feature.

## Start in AI Studio

Open the latest checkout of yuseff1/Relic. Confirm this directory and the existing .agents/skills files are visible. An older imported project may need a fresh import. Preserve any unsynced edits first.

Copy this instruction for the first run and each subsequent run.

> Read docs/capabilities/LOOP.md and execute it now. Resume the active brief or start the earliest unfinished one in docs/capabilities/PROGRESS.md. Implement, run, visually inspect, repair and verify that one brief in the existing Relic app. Update the evidence and stop at its release boundary. Preserve the current Liquid Glass canvas. No mock completion, paid calls or publishing.

If the host cannot follow a link, open [the complete build prompt](LOOP.md) and paste its contents. Keep [the engineering contract](ENGINEERING.md) and [progress](PROGRESS.md) in the same project. Commit progress with the corresponding code after review so the next session sees both.

## Delivery order

| Brief | Proof the owner can try | Depends on |
| --- | --- | --- |
| [00 · Trust the save](00-foundation.md) | Save, retry and restore a Pinterest link and local preview | Existing app |
| [01 · Creative intelligence](01-creative-intelligence.md) | Mark a detail and recover its source on a new search | 00 core |
| [02 · Design playground](02-design-playground.md) | Derive an editable palette and export CSS | 00, 01 anchors |
| [03 · Video intelligence](03-video-intelligence.md) | Extract the verified frame at a cut | 00, 01 anchors |
| [04 · Content studio](04-content-studio.md) | Make three editable directions from one draft | 01, 02 |
| [05 · Website studio](05-website-studio.md) | Rework a captured section at two widths | 00 capture, 02 |
| [06 · Research workspace](06-research.md) | Trace a claim back to a highlighted passage | 00, 01 anchors |
| [07 · Codebase explorer](07-codebase-explorer.md) | Trace one action from UI to storage | 00 |
| [08 · Decision workspace](08-decisions.md) | Explain how a change of priorities flips the result | 00 |
| [09 · Private finance](09-finance.md) | Reconcile an offline statement to the cent | 00 and private isolation |
| [10 · Software generation](10-software-generation.md) | Compose a tool, change it and restore a previous version | 02 and 08 operations |

00 is an enabling step. Its extension integration can be verified separately. Rows 01–10 are the ten requested capabilities. Follow this order unless the owner chooses a different one. Dependencies refer to working behavior, not a requirement to install every tool together. Keep the existing app usable after every increment.

Each brief separates interaction, implementation, acceptance tests, release boundary and primary sources. The linked standards and documentation explain relevant constraints. Proposed designs, thresholds and architecture are Relic decisions, not vendor guarantees. [Synthetic inputs](fixtures.json) provide small deterministic examples for regression tests. Generate larger and encoded fixtures locally. Never feed personal data into a public test suite.
