#!/usr/bin/env node
/**
 * Relic Desktop Shell Comparison Benchmark & Workload Generator (for Codex on Windows + RTX 5060).
 *
 * Compares candidate desktop shells WITHOUT prematurely locking a framework:
 *   1. tauri2-webview2      (Tauri 2 + native WebView2 child webviews)
 *   2. electron-standard    (Electron + WebContentsView)
 *   3. electron-osr         (Electron + Off-Screen Rendering useSharedTexture: true)
 *   4. cef-wgpu-custom      (Reference rubric if WebView2 & Electron OSR both fail airspace/RAM gates)
 *
 * Usage:
 *   node tools/codex-spikes/desktop-benchmark.mjs --emit-workload
 *   node tools/codex-spikes/desktop-benchmark.mjs --evaluate <results-dir>
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const DESKTOP_ACCEPTANCE_GATES = {
  idleRamMB_max: 400,
  activeBudgetRamMB_max: 2048,
  panZoomP95FrameMs_max: 16.6,
  panZoomTarget120HzP95Ms: 8.3,
  airspaceHudOverlapOk: true,
  liquidGlassWebgl2ParityOk: true,
  folderSwitchRamReclaimPct_min: 40,
};

function buildWorkloadHtml() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Relic Desktop Shell Benchmark Workload (Spatial Folder · 2,000 Cards + 2 Surfaces)</title>
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #101010; color: #F2F2F2; font-family: system-ui, -apple-system, sans-serif; }
  canvas { position: fixed; inset: 0; width: 100%; height: 100%; display: block; }
  .hud { position: fixed; z-index: 50; padding: 10px 14px; border-radius: 999px; background: rgba(24,24,24,0.72); border: 1px solid rgba(255,255,255,0.12); backdrop-filter: blur(16px); font-size: 13px; cursor: pointer; user-select: none; }
  #hud-tl { top: 16px; left: 16px; }
  #hud-tr { top: 16px; right: 16px; }
  #hud-bl { bottom: 16px; left: 16px; }
  #hud-br { bottom: 16px; right: 16px; font-variant-numeric: tabular-nums; }
  #hud-results { position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); z-index: 60; padding: 10px 16px; border-radius: 14px; background: rgba(20,20,20,0.88); border: 1px solid rgba(255,255,255,0.14); font-size: 12px; font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
<canvas id="stage"></canvas>
<button id="hud-tl" class="hud" type="button">Library / Spike Folder</button>
<button id="hud-tr" class="hud" type="button">Run 10s Pan/Zoom Sweep</button>
<button id="hud-bl" class="hud" type="button">Save</button>
<div id="hud-br" class="hud">100%</div>
<div id="hud-results">Ready · 2,000 spatial cards · Click top-right or call window.__runRelicBench()</div>
<script>
(() => {
  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');
  const hudBr = document.getElementById('hud-br');
  const hudRes = document.getElementById('hud-results');
  const cards = [];
  for (let i = 0; i < 2000; i++) {
    const col = i % 50, row = Math.floor(i / 50);
    cards.push({ x: col * 340 - 8500, y: row * 240 - 4800, w: 300, h: 200, title: 'Ref #' + i, kind: i % 5 === 0 ? 'folder' : 'card' });
  }
  const cam = { x: 0, y: 0, z: 0.7 };
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  function draw() {
    const w = window.innerWidth, h = window.innerHeight;
    ctx.fillStyle = '#101010';
    ctx.fillRect(0, 0, w, h);
    const halfW = w / 2, halfH = h / 2;
    let drawn = 0;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const sx = (c.x - cam.x) * cam.z + halfW;
      const sy = (c.y - cam.y) * cam.z + halfH;
      const sw = c.w * cam.z, sh = c.h * cam.z;
      if (sx + sw < 0 || sy + sh < 0 || sx > w || sy > h) continue;
      drawn++;
      ctx.fillStyle = c.kind === 'folder' ? '#1A1A1A' : '#151515';
      ctx.fillRect(sx, sy, sw, sh);
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.strokeRect(sx + 0.5, sy + 0.5, Math.max(0, sw - 1), Math.max(0, sh - 1));
      if (sw > 70) {
        ctx.fillStyle = '#F2F2F2';
        ctx.font = '500 12px system-ui, sans-serif';
        ctx.fillText(c.title, sx + 12, sy + 24);
      }
    }
    hudBr.textContent = Math.round(cam.z * 100) + '% · ' + drawn + ' vis';
  }
  draw();

  window.__runRelicBench = (durationMs = 10000) => new Promise((resolve) => {
    const deltas = [];
    let last = performance.now();
    const start = last;
    function step(now) {
      const dt = now - last;
      last = now;
      deltas.push(dt);
      const t = (now - start) / 1000;
      cam.x = Math.sin(t * 1.4) * 2400;
      cam.y = Math.cos(t * 1.1) * 1600;
      cam.z = 0.45 + 0.45 * (0.5 + 0.5 * Math.sin(t * 0.9));
      draw();
      if (now - start < durationMs) {
        requestAnimationFrame(step);
      } else {
        deltas.sort((a, b) => a - b);
        const pct = (p) => Number((deltas[Math.min(deltas.length - 1, Math.floor(deltas.length * p))] || 0).toFixed(2));
        const report = {
          frames: deltas.length,
          p50Ms: pct(0.50),
          p95Ms: pct(0.95),
          p99Ms: pct(0.99),
          droppedOver16_6ms: deltas.filter((d) => d > 16.67).length,
          droppedOver8_3ms: deltas.filter((d) => d > 8.34).length,
          webgl2Supported: Boolean(document.createElement('canvas').getContext('webgl2')),
        };
        hudRes.textContent = JSON.stringify(report);
        resolve(report);
      }
    }
    requestAnimationFrame(step);
  });

  const run = document.getElementById('hud-tr');
  run.addEventListener('click', async () => {
    run.disabled = true;
    try { await window.__runRelicBench(10000); } finally { run.disabled = false; }
  });
  const mount = window.setSurfaces || (window.__TAURI__ && (active => window.__TAURI__.core.invoke('surfaces', { active })));
  if (mount) {
    const toggle = document.getElementById('hud-bl');
    let active = false;
    toggle.textContent = 'Mount surfaces';
    toggle.onclick = async () => {
      toggle.disabled = true;
      const start = performance.now();
      try {
        if (!active && window.setSurfaces) {
          for (const i of [0, 1]) {
            const slot = document.createElement('canvas');
            slot.id = 'slot' + i;
            slot.width = 400;
            slot.height = 300;
            slot.style.cssText = 'left:' + (440*i) + 'px;top:0;width:400px;height:300px;pointer-events:none';
            document.body.append(slot);
          }
        }
        await mount(!active);
        active = !active;
        if (!active) document.querySelectorAll('canvas[id^=slot]').forEach(s => s.remove());
        toggle.textContent = active ? 'Release surfaces' : 'Mount surfaces';
        hudRes.textContent = 'Host command returned in ' + (performance.now()-start).toFixed(1) + ' ms';
      } catch (e) {
        hudRes.textContent = 'INVALID RUN: ' + e;
        return;
      }
      toggle.disabled = false;
    };
    document.getElementById('hud-tl').onclick = () => { hudRes.textContent = 'HUD hit'; };
  }
})();
</script>
</body>
</html>`;
}

export function evaluateShellResult(r) {
  const positive = n => Number.isFinite(n) && n > 0;
  const checks = {
    measured: [r.idleRamMB, r.activeBudgetRamMB, r.panZoomP95FrameMs, r.panZoomP99FrameMs].every(positive)
      && r.panZoomP99FrameMs >= r.panZoomP95FrameMs && Number.isFinite(r.folderSwitchRamReclaimPct)
      && r.folderSwitchRamReclaimPct <= 100 && Boolean(r.gpu && r.windowsBuild && r.windowsBuild !== 'FILL_FROM_VER'),
    idleRam: r.idleRamMB <= DESKTOP_ACCEPTANCE_GATES.idleRamMB_max,
    activeBudgetRam: r.activeBudgetRamMB <= DESKTOP_ACCEPTANCE_GATES.activeBudgetRamMB_max,
    panZoomP95_60Hz: r.panZoomP95FrameMs <= DESKTOP_ACCEPTANCE_GATES.panZoomP95FrameMs_max,
    panZoomP95_120HzStretch: r.panZoomP95FrameMs <= DESKTOP_ACCEPTANCE_GATES.panZoomTarget120HzP95Ms,
    airspaceHudOverlap: r.airspaceHudOverlapOk === true,
    liquidGlassWebgl2: r.liquidGlassWebgl2ParityOk === true,
    folderReclaim: r.folderSwitchRamReclaimPct >= DESKTOP_ACCEPTANCE_GATES.folderSwitchRamReclaimPct_min,
  };
  const mandatoryPassed = checks.measured && checks.idleRam && checks.activeBudgetRam && checks.panZoomP95_60Hz && checks.airspaceHudOverlap && checks.liquidGlassWebgl2 && checks.folderReclaim;
  return { framework: r.framework, mandatoryPassed, checks, metrics: r };
}

const args = process.argv.slice(2);
const outDir = resolve(process.env.RELIC_RESULTS || 'tools/codex-spikes/results');
mkdirSync(outDir, { recursive: true });

if (args.includes('--emit-workload')) {
  const workloadPath = join(outDir, 'workload.html');
  writeFileSync(workloadPath, buildWorkloadHtml(), 'utf8');
  const templatePath = join(outDir, 'shell-result-template.json');
  writeFileSync(
    templatePath,
    JSON.stringify({
      framework: 'tauri2-webview2 | electron-standard | electron-osr',
      gpu: 'NVIDIA GeForce RTX 5060',
      windowsBuild: 'FILL_FROM_VER',
      idleRamMB: 0,
      activeBudgetRamMB: 0,
      panZoomP95FrameMs: 0,
      panZoomP99FrameMs: 0,
      airspaceHudOverlapOk: false,
      liquidGlassWebgl2ParityOk: false,
      folderSwitchRamReclaimPct: 0,
      notes: 'Fill with measured Windows values and run --evaluate tools/codex-spikes/results',
    }, null, 2),
    'utf8',
  );
  console.log(JSON.stringify({ ok: true, workloadPath, templatePath, gates: DESKTOP_ACCEPTANCE_GATES }, null, 2));
} else if (args.includes('--evaluate')) {
  const dir = resolve(args[args.indexOf('--evaluate') + 1] || outDir);
  const files = readdirSync(dir).filter((f) => f.startsWith('shell-') && f.endsWith('.json') && !f.includes('template'));
  const evaluated = files.map((f) => evaluateShellResult(JSON.parse(readFileSync(join(dir, f), 'utf8'))));
  const missing = ['tauri2-webview2', 'electron-standard', 'electron-osr'].filter(name => !evaluated.some(e => e.framework === name));
  console.log(JSON.stringify({ gates: DESKTOP_ACCEPTANCE_GATES, missing, evaluated }, null, 2));
  if (evaluated.some(e => !e.mandatoryPassed)) process.exitCode = 1;
  else if (missing.length) process.exitCode = 2;
} else {
  console.log(JSON.stringify({ usage: ['--emit-workload', '--evaluate <dir>'], gates: DESKTOP_ACCEPTANCE_GATES }, null, 2));
}
