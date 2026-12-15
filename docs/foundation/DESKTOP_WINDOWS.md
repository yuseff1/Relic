# Relic Desktop 0.1.0 for Windows x64

Unsigned private preview, 13 December 2026. No publication or automatic updates.

## Start and recover

Launch Relic.exe directly or use Relic_0.1.0_x64-setup.exe to install for the current Windows user. Use one instance at a time. Both use the same local Windows app identity, studio.relic.desktop. The standalone executable also saves state in your user profile. Copying that executable alone does not move your data. The embedded frontend requires WebView2, already present on the test PC. On a PC missing it, setup may need internet to fetch the runtime. No Node, Cargo, development server, sign-in or model key is required to use the app.

1. For migration, export from the original browser library using **Library → Export library backup**. Keep the original browser profile and a second copy of the NDJSON file. Never clear browser or WebView2 storage as a troubleshooting step.
2. Before adding anything to the empty desktop library, choose **Library → Import backup**. Use a current Relic NDJSON v2 export. Desktop rejects legacy JSON, inconsistent media hashes, missing linked assets and a populated destination. Desktop migration validates and stages the data in memory before a single strict IndexedDB transaction. Large archives may require substantial free memory and disk. V2 has no signed manifest or end marker, so a valid prefix missing whole unrelated records can escape detection. Compare counts and spot-check important files.
3. Drop a local image, save a note, move between folders, reopen Relic and find the item again. A saved URL alone retains a link. Network preview fetching is unavailable on desktop. Privileged shell execution and model integrations remain disabled.
4. Export regularly. Desktop places Relic-<time>-<hash prefix>.ndjson in Windows Downloads. These files contain private originals in clear text. Keep a second copy somewhere protected. Compare Get-FileHash results before restoring. Do not rely on an incomplete temporary file.
5. For recovery from a damaged or populated library, close the app, preserve the original profile, and restore the last verified export into a clean Windows user account. If the import fails, retain both copies and record the error. No destructive reset or merge tool is included.

## Reproduce

From the repository root in PowerShell 7, use stable Rust MSVC, Visual Studio C++ Build Tools, Windows SDK, WebView2, Node 24, npm and Bun. The tested toolchain used Rust 1.100.1, Node 24.13.0 and Bun 1.3.14. Dependency and NSIS downloads require network on first build.

```powershell
pwsh -NoProfile -File tools/release-windows.ps1 -OutDir .\release-0.1.0
```

Choose a fresh output directory. With dependencies installed and Cargo on PATH, `npm run desktop:build` alone builds the executable and NSIS installer. Cargo.lock and bun.lock pin dependencies. This is a repeatable workflow without a guarantee of byte-identical rebuilds. Check the delivered files against SHA256SUMS.txt. The installed executable has the three-byte Tauri bundle identifier NSS where the standalone has UNK.

```powershell
npm run desktop:test
cargo clippy --manifest-path src-tauri/Cargo.toml --release --all-targets --locked -- -D warnings
pwsh -NoProfile -File tools/desktop-fuzz.ps1 -Runs 96
pwsh -NoProfile -File tools/verify-desktop.ps1 -Restarts 12
pwsh -NoProfile -File tools/measure-desktop.ps1
pwsh -NoProfile -File tools/codex-spikes/run-all.ps1 -OutDir .\local-perf
pwsh -NoProfile -File tools/verify-desktop.ps1 -Hours 24
```

Verification runs hidden in a new temporary WebView2 data directory per invocation, reusing it for restarts. It invokes actual session and capture handlers, checks folder-scoped search and persisted bytes, and compares each Rust export with an independent Windows hash. It also checks a separate restore database, two corruption cases, overwrite refusal and 1,000 explicit aborts after write requests. The last command is a restart soak with a 30-second pause. It retains synthetic reports in the printed temporary directory. A full day of continuous open-window memory retention needs its own test.

## Engineering choices

The packaged asset protocol serves the existing React canvas. IndexedDB remains the sole authoritative workspace store, separate from browser preview. The SQLite runtime is a differential and performance reference. No automatic import, second database writer, or background agent runs. Rust owns Windows window creation, application profile selection and backup output. It accepts at most eight streams of 2 MiB maximum per message, hashes raw chunks, syncs a temporary file and publishes without overwriting existing exports. The exporter still builds the NDJSON Blob in the renderer. The IPC bound does not bound total export memory.

The release uses portable Cargo release defaults with symbol stripping. No unsafe Rust was introduced in application code. The comparison path measures the complete 17 MiB + 1 byte digest with IPC and the independent TS implementation. Only backup output uses the native transfer in normal operation. Avoiding the IPC copy for ordinary capture preserves the reference implementation. Per-CPU tuning, PGO, thin LTO, alternative codegen units, native SQLite, GPU thumbnails and Rust search remain experiments. Require a measured end-to-end benefit against identical data and durability before adopting one. See [Cargo profiles](https://doc.rust-lang.org/cargo/reference/profiles.html), [Tauri Windows packaging](https://v2.tauri.app/distribute/windows-installer/) and [Tauri command transport](https://v2.tauri.app/develop/calling-rust/).

## Acceptance

Initial proposed preview budgets on the test PC are under 1.5 s warm host-ready p95, under 400 MiB idle private commit across the entire tree, and zero missing items, bad digests or partial restores. The existing performance and isolation gates still apply independently. Test presented 60 Hz frames at 16.67 ms before claiming a higher refresh rate. User-facing latency, live UI and GPU parity require visible instrumentation. See [open experiments](../../IMPOSSIBLE.md) and [previous Windows measurements](WINDOWS_PERFORMANCE.md).
