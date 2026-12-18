import type { CameraState } from '../types/relic';

/**
 * Self-contained interactive website prototype built via a real HTTP JSON-RPC 2.0
 * `tools/call` (`relic_build_pipeline`) against `/api/mcp`.
 * Renders cleanly inside `<iframe sandbox="allow-scripts">` with zero external assets.
 */
const STUDIO_WEBSITE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>KINETIC — Spatial Audio Hardware</title>
<style>
  :root {
    --bg: #F6F5F0;
    --surface: #FFFFFF;
    --ink: #0E0E0E;
    --muted: #6E6C66;
    --line: rgba(14,14,14,0.12);
    --accent: #C2410C;
  }
  [data-mode="obsidian"] {
    --bg: #0E0E0E;
    --surface: #171716;
    --ink: #F6F5F0;
    --muted: #9A9890;
    --line: rgba(246,245,240,0.13);
    --accent: #EA580C;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    background: var(--bg);
    color: var(--ink);
    font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Inter, sans-serif;
    -webkit-font-smoothing: antialiased;
    min-height: 100vh;
    transition: background 180ms ease, color 180ms ease;
  }
  .grid-overlay {
    position: fixed; inset: 0; pointer-events: none; z-index: 40;
    display: none;
    grid-template-columns: repeat(12, 1fr);
    gap: 16px; padding: 0 36px;
  }
  .grid-overlay.on { display: grid; }
  .grid-overlay span { background: rgba(194, 65, 12, 0.08); border-inline: 1px solid rgba(194, 65, 12, 0.16); }
  header {
    display: flex; align-items: center; justify-content: space-between;
    padding: 20px 36px; border-bottom: 1px solid var(--line);
  }
  .brand { font-size: 13px; letter-spacing: 0.14em; font-weight: 700; display: flex; align-items: center; gap: 10px; }
  .brand-dot { width: 8px; height: 8px; border-radius: 99px; background: var(--accent); }
  nav { display: flex; align-items: center; gap: 22px; font-size: 13px; color: var(--muted); }
  nav button {
    background: none; border: 0; color: inherit; font: inherit; cursor: pointer;
    padding: 5px 10px; border-radius: 99px; transition: all 140ms ease;
  }
  nav button.active { color: var(--ink); background: var(--line); font-weight: 600; }
  .controls { display: flex; align-items: center; gap: 8px; }
  .pill {
    border: 1px solid var(--line); background: var(--surface); color: var(--ink);
    font-size: 12px; font-weight: 500; padding: 6px 12px; border-radius: 99px; cursor: pointer;
  }
  .pill:hover { border-color: var(--ink); }
  .cta {
    background: var(--ink); color: var(--bg); border: 1px solid var(--ink);
    font-size: 12px; font-weight: 600; padding: 7px 14px; border-radius: 99px; cursor: pointer;
  }
  main { padding: 42px 36px 48px; display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 36px; align-items: start; }
  .eyebrow { font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--accent); font-weight: 600; margin-bottom: 14px; }
  h1 {
    font-family: Georgia, "Times New Roman", serif;
    font-size: 54px; line-height: 0.98; letter-spacing: -0.03em; font-weight: 400;
    margin-bottom: 18px;
  }
  .lead { font-size: 15px; line-height: 1.55; color: var(--muted); max-width: 440px; margin-bottom: 28px; }
  .actions { display: flex; align-items: center; gap: 12px; margin-bottom: 34px; }
  .primary-btn {
    background: var(--accent); color: #FFF; border: 0; padding: 12px 22px;
    border-radius: 99px; font-size: 13px; font-weight: 600; cursor: pointer;
  }
  .ghost-btn {
    background: transparent; color: var(--ink); border: 1px solid var(--line);
    padding: 12px 18px; border-radius: 99px; font-size: 13px; font-weight: 500; cursor: pointer;
  }
  .metrics {
    display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px;
    padding-top: 22px; border-top: 1px solid var(--line);
  }
  .metric-val { font-size: 24px; font-weight: 600; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
  .metric-lbl { font-size: 11.5px; color: var(--muted); margin-top: 3px; }
  .device-card {
    background: var(--surface); border: 1px solid var(--line); border-radius: 18px;
    padding: 24px; display: flex; flex-direction: column; gap: 18px;
  }
  .device-stage {
    height: 228px; border-radius: 12px; background: var(--bg);
    border: 1px solid var(--line); position: relative;
    display: flex; align-items: center; justify-content: center; overflow: hidden;
  }
  .chassis {
    width: 248px; height: 146px; border-radius: 14px;
    background: linear-gradient(145deg, #272725, #141413);
    box-shadow: 0 22px 40px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.14);
    padding: 16px; display: flex; flex-direction: column; justify-content: space-between;
    color: #F6F5F0; transition: transform 220ms ease;
  }
  .chassis.silver {
    background: linear-gradient(145deg, #ECEAE2, #D5D2C8);
    color: #141413;
    box-shadow: 0 22px 40px rgba(0,0,0,0.12), inset 0 1px 0 rgba(255,255,255,0.8);
  }
  .chassis-top { display: flex; justify-content: space-between; align-items: center; font-size: 10px; letter-spacing: 0.12em; opacity: 0.72; }
  .wave-bars { display: flex; align-items: end; gap: 5px; height: 54px; }
  .wave-bars i { display: block; flex: 1; border-radius: 3px; background: var(--accent); opacity: 0.88; transition: height 220ms ease; }
  .dial-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .finish-group { display: flex; gap: 6px; }
  .swatch {
    width: 22px; height: 22px; border-radius: 99px; border: 2px solid transparent; cursor: pointer;
  }
  .swatch.active { border-color: var(--accent); }
  .spec-strip {
    display: flex; justify-content: space-between; align-items: center;
    font-size: 12px; color: var(--muted); padding-top: 12px; border-top: 1px solid var(--line);
  }
  .price { font-size: 18px; font-weight: 600; color: var(--ink); font-variant-numeric: tabular-nums; }
  .toast {
    position: fixed; bottom: 18px; right: 24px; background: var(--ink); color: var(--bg);
    padding: 9px 14px; border-radius: 99px; font-size: 12px; opacity: 0; transform: translateY(8px);
    transition: all 180ms ease; pointer-events: none;
  }
  .toast.show { opacity: 1; transform: translateY(0); }
</style>
</head>
<body>
  <div class="grid-overlay" id="gridOverlay">
    <span></span><span></span><span></span><span></span><span></span><span></span>
    <span></span><span></span><span></span><span></span><span></span><span></span>
  </div>
  <header>
    <div class="brand"><span class="brand-dot"></span>KINETIC LABS</div>
    <nav id="tabs">
      <button class="active" data-tab="monitor">M-01 Monitor</button>
      <button data-tab="dac">DAC Core</button>
      <button data-tab="acoustics">Acoustics</button>
    </nav>
    <div class="controls">
      <button class="pill" id="gridBtn" type="button">12-Col Grid</button>
      <button class="pill" id="themeBtn" type="button">Obsidian</button>
      <button class="cta" id="reserveBtn" type="button">Reserve — $890</button>
    </div>
  </header>

  <main>
    <section>
      <div class="eyebrow" id="eyebrow">01 / REFERENCE FIELD MONITOR</div>
      <h1 id="headline">Precision sound, machined for quiet desks.</h1>
      <p class="lead" id="lead">
        Milled from solid bead-blasted aluminum with a zero-latency FPGA crossover and tactile stepped attenuation. Built for studios that refuse visual noise.
      </p>
      <div class="actions">
        <button class="primary-btn" id="orderBtn" type="button">Configure Edition</button>
        <button class="ghost-btn" id="pulseBtn" type="button">Audition Response Curve</button>
      </div>
      <div class="metrics">
        <div>
          <div class="metric-val" id="m1">118 dB</div>
          <div class="metric-lbl" id="l1">Dynamic range</div>
        </div>
        <div>
          <div class="metric-val" id="m2">0.12 ms</div>
          <div class="metric-lbl" id="l2">Phase latency</div>
        </div>
        <div>
          <div class="metric-val" id="m3">38 Hz</div>
          <div class="metric-lbl" id="l3">Low extension</div>
        </div>
      </div>
    </section>

    <aside class="device-card">
      <div class="device-stage">
        <div class="chassis" id="chassis">
          <div class="chassis-top"><span>KINETIC M-01</span><span id="dbReadout">-14.0 dB</span></div>
          <div class="wave-bars" id="bars">
            <i style="height:26%"></i><i style="height:52%"></i><i style="height:74%"></i>
            <i style="height:64%"></i><i style="height:90%"></i><i style="height:56%"></i>
            <i style="height:40%"></i><i style="height:68%"></i><i style="height:46%"></i>
            <i style="height:30%"></i>
          </div>
          <div class="chassis-top"><span>BALANCED XLR / USB-C</span><span>48 kHz</span></div>
        </div>
      </div>
      <div class="dial-row">
        <div class="finish-group">
          <button class="swatch active" data-finish="graphite" style="background:#1F1F1D" title="Graphite Anodized"></button>
          <button class="swatch" data-finish="silver" style="background:#DCD9CF" title="Raw Silver"></button>
        </div>
        <div class="price" id="price">$890</div>
      </div>
      <div class="spec-strip">
        <span id="finishLabel">Graphite Anodized · Batch 04</span>
        <span>Ships in 2 weeks</span>
      </div>
    </aside>
  </main>

  <div class="toast" id="toast">Batch 04 reservation added</div>

  <script>
    const copy = {
      monitor: {
        eyebrow: '01 / REFERENCE FIELD MONITOR',
        headline: 'Precision sound, machined for quiet desks.',
        lead: 'Milled from solid bead-blasted aluminum with a zero-latency FPGA crossover and tactile stepped attenuation. Built for studios that refuse visual noise.',
        m: ['118 dB', '0.12 ms', '38 Hz'],
        l: ['Dynamic range', 'Phase latency', 'Low extension'],
        price: '$890',
        db: '-14.0 dB'
      },
      dac: {
        eyebrow: '02 / R-2R LADDER CONVERTER',
        headline: 'Discrete ladder conversion, zero harshness.',
        lead: 'Matched 0.01% thin-film resistor arrays paired with an ultra-low-jitter femtosecond clock for effortless spatial depth.',
        m: ['32-bit', '0.0004%', '384 kHz'],
        l: ['Ladder depth', 'THD+N floor', 'Native PCM'],
        price: '$640',
        db: '-18.5 dB'
      },
      acoustics: {
        eyebrow: '03 / ROOM CALIBRATION',
        headline: 'Tuned to your architecture in 12 seconds.',
        lead: 'Integrated boundary microphone measures near-field desk reflections and writes correction filters directly to onboard DSP.',
        m: ['±0.8 dB', '12 sec', '24-band'],
        l: ['Target flatness', 'Sweep time', 'Parametric EQ'],
        price: '$1,040',
        db: '-12.0 dB'
      }
    };

    const toast = (msg) => {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(window.__t);
      window.__t = setTimeout(() => el.classList.remove('show'), 2000);
    };

    document.querySelectorAll('#tabs button').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#tabs button').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const c = copy[btn.dataset.tab];
        document.getElementById('eyebrow').textContent = c.eyebrow;
        document.getElementById('headline').textContent = c.headline;
        document.getElementById('lead').textContent = c.lead;
        document.getElementById('m1').textContent = c.m[0];
        document.getElementById('m2').textContent = c.m[1];
        document.getElementById('m3').textContent = c.m[2];
        document.getElementById('l1').textContent = c.l[0];
        document.getElementById('l2').textContent = c.l[1];
        document.getElementById('l3').textContent = c.l[2];
        document.getElementById('price').textContent = c.price;
        document.getElementById('reserveBtn').textContent = 'Reserve — ' + c.price;
        document.getElementById('dbReadout').textContent = c.db;
        pulseBars();
      });
    });

    function pulseBars() {
      const bars = document.querySelectorAll('#bars i');
      bars.forEach((bar) => {
        bar.style.height = Math.round(22 + Math.random() * 72) + '%';
      });
    }

    document.getElementById('pulseBtn').addEventListener('click', () => {
      pulseBars();
      toast('Auditioning near-field response curve');
    });

    document.getElementById('themeBtn').addEventListener('click', (e) => {
      const dark = document.documentElement.dataset.mode === 'obsidian';
      document.documentElement.dataset.mode = dark ? 'paper' : 'obsidian';
      e.target.textContent = dark ? 'Obsidian' : 'Warm Paper';
    });

    document.getElementById('gridBtn').addEventListener('click', () => {
      document.getElementById('gridOverlay').classList.toggle('on');
    });

    document.querySelectorAll('.swatch').forEach((sw) => {
      sw.addEventListener('click', () => {
        document.querySelectorAll('.swatch').forEach((s) => s.classList.remove('active'));
        sw.classList.add('active');
        const silver = sw.dataset.finish === 'silver';
        document.getElementById('chassis').classList.toggle('silver', silver);
        document.getElementById('finishLabel').textContent = silver
          ? 'Raw Silver Aluminum · Batch 04'
          : 'Graphite Anodized · Batch 04';
      });
    });

    document.getElementById('reserveBtn').addEventListener('click', () => toast('Batch 04 reservation added'));
    document.getElementById('orderBtn').addEventListener('click', () => toast('Opened M-01 studio configurator'));
  </script>
</body>
</html>`;

export async function executeLiveMcpPipeline(
  camera: CameraState,
): Promise<{ ok: boolean; error?: string }> {
  const originX = Math.round(camera.x - 620);
  const originY = Math.round(camera.y - 280);

  const rpcPayload = {
    jsonrpc: '2.0',
    id: `pipeline-${Date.now()}`,
    method: 'tools/call',
    params: {
      name: 'relic_build_pipeline',
      arguments: {
        originX,
        originY,
        focusCamera: true,
        sketch: {
          title: 'Hero Wireframe Sketch',
          gridStyle: 'dot',
          width: 340,
          height: 360,
          viewWidth: 340,
          viewHeight: 334,
          shapes: [
            { kind: 'rect', x: 18, y: 18, w: 304, h: 30, text: 'NAV · 3 TABS · CTA', filled: true },
            { kind: 'rect', x: 18, y: 64, w: 170, h: 88, text: 'SERIF DISPLAY HERO' },
            { kind: 'rect', x: 202, y: 64, w: 120, h: 176, text: 'M-01 STAGE', filled: true },
            { kind: 'rect', x: 18, y: 168, w: 80, h: 28, text: 'CONFIGURE', filled: true },
            { kind: 'rect', x: 108, y: 168, w: 80, h: 28, text: 'AUDITION', dashed: true },
            { kind: 'line', x: 18, y: 214, x2: 188, y2: 214, dashed: true },
            { kind: 'rect', x: 18, y: 230, w: 50, h: 42, text: '118 dB' },
            { kind: 'rect', x: 78, y: 230, w: 50, h: 42, text: '0.12 ms' },
            { kind: 'rect', x: 138, y: 230, w: 50, h: 42, text: '38 Hz' },
            { kind: 'arrow', x: 190, y: 112, x2: 200, y2: 112 },
            { kind: 'text', x: 18, y: 304, text: '12-COL SWISS GRID · 58/42 SPLIT' },
          ],
          strokes: [
            {
              width: 1.8,
              opacity: 0.78,
              points: [
                [218, 178],
                [234, 152],
                [250, 188],
                [268, 142],
                [286, 172],
                [304, 158],
              ],
            },
          ],
        },
        designCards: [
          {
            cardType: 'palette',
            title: 'Swiss Warm Paper Palette',
            colors: ['#0E0E0E', '#F6F5F0', '#C2410C', '#6E6C66'],
            edgeLabel: 'palette',
          },
          {
            cardType: 'typography',
            title: 'Editorial Display + Mono',
            fontFamily: 'Editorial Serif · Inter',
            specimenGlyph: 'Aa',
            specimenLine: 'Precision sound, machined for quiet desks.',
            styleVariant: 'serif',
            edgeLabel: 'type scale',
          },
          {
            cardType: 'spec',
            title: 'Layout & Interaction Spec',
            body:
              '12-column Swiss grid with toggleable guides.\nInteractive mode tabs (Monitor / DAC / Acoustics), finish swatches, live paper-obsidian theme switch, and audio bar response pulse.',
            edgeLabel: 'spec',
          },
        ],
        finalWebsite: {
          title: 'Kinetic Labs — M-01 Product Page',
          windowLabel: 'Interactive HTML · Live',
          width: 680,
          height: 490,
          viewportWidth: 1120,
          html: STUDIO_WEBSITE_HTML,
        },
      },
    },
  };

  const response = await fetch('/api/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Relic-Agent': 'relic-mcp-studio',
    },
    body: JSON.stringify(rpcPayload),
  });

  if (!response.ok) {
    return { ok: false, error: `MCP server responded with HTTP ${response.status}` };
  }
  const data = (await response.json()) as { error?: { message?: string }; result?: { isError?: boolean } };
  if (data.error) {
    return { ok: false, error: data.error.message || 'MCP JSON-RPC error' };
  }
  if (data.result?.isError) {
    return { ok: false, error: 'MCP tool returned an error' };
  }
  return { ok: true };
}
