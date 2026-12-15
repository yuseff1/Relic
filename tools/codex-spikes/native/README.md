# Isolated Windows surface experiments

These are local experimental hosts for the same generated workload. They are outside the app build. They have not been run on this PC. Do not start a graphical host without permission.

## Prepare

Use a disposable copy of this folder and its parent desktop-benchmark.mjs. Run `pwsh -File prepare.ps1` from this folder. FFmpeg generates a ten-second muted test video and a placeholder process icon. The root workload is synthetic 2D canvas with 2,000 cards. No external pages or private library data are loaded.

- Tauri 2 requires Cargo, Windows MSVC build tools, WebView2 and the unstable multiwebview API. Use `cargo build --release`. Save Cargo.lock and toolchain details with the run. The executable is target/release/relic-surface-probe.exe.
- Electron requires an isolated, reviewed Electron distribution with WebContentsView. Use `electron electron.cjs` for standard child views. Use `electron electron.cjs --osr` with a release supporting sharedTexture in sandboxed preload for the shared-texture experiment. Preserve the sandbox. An unavailable receiver, texture error, blank slot or stopped video invalidates the run.
- Pin and record exact resolved versions before comparing machines. No Rust toolchain or Electron binary was provided here. Only the JS syntax, synthetic workload generation and measurement helper were checked.

## Measure after authorization

Use the same monitor, scale and power mode. Start each process separately. Record process launch to first usable frame via external capture, then sample the root PID with `pwsh -File measure.ps1 -RootProcessId <pid> -Phase idle`. Repeat cold and warm runs. Summed working sets may double count shared pages. Record private commit and GPU allocation separately.

Choose Mount surfaces. Confirm two live children, one updating timer and one playing video. Verify HUD hit testing at top left while overlapping the first surface. The command timer measures host response only. Run the ten-second sweep at top right, record the frame distribution and sample active memory. Choose Release surfaces and measure again five seconds later with phase released. Calculate 100 × (active − released) / (active − idle) only when active exceeds idle. Record multiple runs and worst behavior.

The two child rectangles are fixed during the canvas sweep. OSR draws VideoFrames into 2D canvases. No input forwarding or real Liquid Glass shader parity test is present. A visible test HUD or WebGL2 support flag alone cannot satisfy that gate. Never mark a full desktop comparison passed from these experiments alone. Use the generated template for measured results only.
