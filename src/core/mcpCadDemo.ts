import type { CameraState } from '../types/relic';

/**
 * Triggers a real HTTP JSON-RPC 2.0 `tools/call` (`relic_build_cad_pipeline`)
 * against `/api/mcp`, demonstrating the agent-native 3D CAD workflow:
 * Elevation Sketch + Material Palette + Brutalist Proportions Spec -> Live Parametric 3D CAD Citadel.
 */
export async function executeLiveCadPipeline(
  camera: CameraState,
): Promise<{ ok: boolean; summary: string }> {
  const originX = Math.round(camera.x - 540);
  const originY = Math.round(camera.y - 250);

  const payload = {
    jsonrpc: '2.0',
    id: `cad-demo-${Date.now()}`,
    method: 'tools/call',
    params: {
      name: 'relic_build_cad_pipeline',
      arguments: {
        agentName: 'cad-architect',
        originX,
        originY,
        focusCamera: true,
        sketch: {
          title: 'Arrakis Citadel · Elevation & Batter Study',
          gridStyle: 'blueprint',
          width: 340,
          height: 295,
          viewWidth: 340,
          viewHeight: 270,
          shapes: [
            { kind: 'text', x: 18, y: 24, text: 'SECTION A-A · 16° BATTER' },
            { kind: 'line', x: 18, y: 230, x2: 322, y2: 230 },
            // Stepped plinth
            { kind: 'rect', x: 34, y: 212, w: 272, h: 18, filled: true },
            // Main bastion silhouette
            { kind: 'rect', x: 66, y: 112, w: 208, h: 100, dashed: true },
            // Recessed portal opening
            { kind: 'rect', x: 138, y: 152, w: 64, h: 60, filled: true, text: 'PORTAL' },
            // Ziggurat crown
            { kind: 'rect', x: 112, y: 64, w: 116, h: 48, filled: true, text: 'CROWN' },
            // Sentinel pylons
            { kind: 'rect', x: 46, y: 158, w: 16, h: 54 },
            { kind: 'rect', x: 278, y: 158, w: 16, h: 54 },
            // Sun angle ray
            { kind: 'arrow', x: 282, y: 42, x2: 224, y2: 92, dashed: true },
            { kind: 'text', x: 256, y: 34, text: '32° SUN' },
          ],
          strokes: [
            // Battered outer slope lines
            { points: [[52, 212], [86, 112], [254, 112], [288, 212]], width: 2.2 },
            { points: [[104, 112], [124, 64], [216, 64], [236, 112]], width: 2.0 },
            // Wind-slit vertical rhythm
            { points: [[112, 122], [112, 146]], width: 1.5 },
            { points: [[136, 122], [136, 146]], width: 1.5 },
            { points: [[160, 122], [160, 146]], width: 1.5 },
            { points: [[184, 122], [184, 146]], width: 1.5 },
            { points: [[208, 122], [208, 146]], width: 1.5 },
            { points: [[232, 122], [232, 146]], width: 1.5 },
          ],
        },
        designCards: [
          {
            cardType: 'palette',
            title: 'Arrakis Stone & Brass',
            colors: ['#B59D82', '#C8BCAB', '#474542', '#272625', '#A88C5C'],
            body: 'Weathered desert sandstone, monolithic limestone, dark basalt plinths, obsidian portal shadow, and solar brass crest accents.',
            width: 300,
            height: 170,
            edgeLabel: 'materials',
            tags: ['arrakis', 'materials', 'stone'],
          },
          {
            cardType: 'note',
            title: 'Monumental Scale Rules',
            body: 'Sloped 16°–19° battered walls resist sandstorms and cast knife-edge shadows. Keep the central portal human-framed against a 25m monolithic mass with rhythmic vertical wind-slit buttresses.',
            width: 300,
            height: 184,
            edgeLabel: 'proportions',
            tags: ['dune', 'brutalist', 'proportions'],
          },
        ],
        cadModel: {
          title: 'Arrakis Citadel — Monolith Study',
          preset: 'arrakis-citadel',
          lightingPreset: 'arrakis',
          width: 640,
          height: 500,
          tags: ['3d-cad', 'dune', 'monolith', 'parametric'],
        },
      },
    },
  };

  const res = await fetch('/api/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    result?: { content?: Array<{ text?: string }>; isError?: boolean };
    error?: { message?: string };
  };

  if (!res.ok || data.error || data.result?.isError) {
    return {
      ok: false,
      summary: data.error?.message || data.result?.content?.[0]?.text || '3D CAD pipeline failed.',
    };
  }
  return {
    ok: true,
    summary: data.result?.content?.[0]?.text || 'Built 3D CAD studio pipeline on canvas.',
  };
}

/**
 * Spawns a standalone parametric 3D CAD studio window at a specific world coordinate
 * (used by right-click empty canvas -> "Add 3D CAD studio").
 */
export async function createStandaloneCadStudio(
  worldPos: { x: number; y: number },
): Promise<{ ok: boolean; summary: string }> {
  const payload = {
    jsonrpc: '2.0',
    id: `cad-new-${Date.now()}`,
    method: 'tools/call',
    params: {
      name: 'relic_create_cad',
      arguments: {
        agentName: 'You',
        title: 'Arrakis Citadel — Monolith Study',
        preset: 'arrakis-citadel',
        lightingPreset: 'arrakis',
        x: Math.round(worldPos.x - 310),
        y: Math.round(worldPos.y - 245),
        width: 620,
        height: 490,
      },
    },
  };

  const res = await fetch('/api/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    result?: { content?: Array<{ text?: string }>; isError?: boolean };
    error?: { message?: string };
  };
  if (!res.ok || data.error || data.result?.isError) {
    return {
      ok: false,
      summary: data.error?.message || data.result?.content?.[0]?.text || 'Could not create 3D CAD studio.',
    };
  }
  return {
    ok: true,
    summary: data.result?.content?.[0]?.text || 'Added 3D CAD studio window.',
  };
}
