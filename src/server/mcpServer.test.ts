import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MCP_PROTOCOL_VERSION,
  RelicMcpHub,
  prepareSandboxedHtml,
  verifyMcpAuthHeader,
  type McpCanvasBatchEvent,
} from './mcpServer';

test('MCP initialize, tools/list, and resources/list return valid JSON-RPC 2.0 responses', () => {
  const hub = new RelicMcpHub();

  const init = hub.handleJsonRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.ok(init && !init.error);
  const res = init.result as { protocolVersion: string; serverInfo: { name: string } };
  assert.equal(res.protocolVersion, MCP_PROTOCOL_VERSION);
  assert.equal(res.serverInfo.name, 'relic-canvas');

  const tools = hub.handleJsonRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const toolList = (tools?.result as { tools: Array<{ name: string }> }).tools;
  assert.ok(toolList.some((t) => t.name === 'relic_create_website_window'));
  assert.ok(toolList.some((t) => t.name === 'relic_create_design_card'));
  assert.ok(toolList.some((t) => t.name === 'relic_create_sketch'));
  assert.ok(toolList.some((t) => t.name === 'relic_connect'));
  assert.ok(toolList.some((t) => t.name === 'relic_build_pipeline'));

  const notif = hub.handleJsonRpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(notif, null);
});

test('prepareSandboxedHtml wraps fragments with strict CSP and neutralizes javascript: hrefs', () => {
  const res = prepareSandboxedHtml('<a href="javascript:alert(1)">Hi</a><h1>Live</h1>');
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.ok(res.html.includes('Content-Security-Policy'));
    assert.ok(!res.html.includes('javascript:alert'));
  }
  const empty = prepareSandboxedHtml('   ');
  assert.equal(empty.ok, false);
});

test('relic_build_pipeline creates sketch, separated design cards, live website window, and connecting lines atomically', () => {
  const hub = new RelicMcpHub();
  const events: McpCanvasBatchEvent[] = [];
  const unsub = hub.subscribe((ev) => events.push(ev));

  const call = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 10,
    method: 'tools/call',
    params: {
      name: 'relic_build_pipeline',
      arguments: {
        agentName: 'claude-code',
        sketch: {
          title: 'Hero Wireframe',
          shapes: [
            { kind: 'rect', x: 20, y: 20, w: 280, h: 40 },
            { kind: 'text', x: 32, y: 44, text: 'HEADER' },
          ],
          strokes: [{ points: [[20, 90], [160, 92], [300, 88]] }],
        },
        designCards: [
          { cardType: 'palette', title: 'Core Palette', colors: ['#101010', '#F5F4F0', '#C2410C'] },
          { cardType: 'typography', title: 'Display Scale', fontFamily: 'Plus Jakarta Sans', specimenGlyph: 'Ag' },
          { cardType: 'spec', title: 'Hero Spec', body: 'Two-column asymmetric grid with 1px hairlines.' },
        ],
        finalWebsite: {
          title: 'Atelier Landing Page',
          windowLabel: 'Final product window',
          html: '<main><h1>Atelier</h1><button>Start</button></main>',
        },
      },
    },
  });

  unsub();
  assert.ok(call && !call.error);
  const result = call.result as { isError: boolean; structuredContent: { sketchId: string; designCardIds: string[]; finalWebsiteId: string; connectionIds: string[] } };
  assert.equal(result.isError, false);
  assert.ok(result.structuredContent.sketchId);
  assert.equal(result.structuredContent.designCardIds.length, 3);
  assert.ok(result.structuredContent.finalWebsiteId);
  // 3 sketch->card lines + 3 card->website lines = 6 lines
  assert.equal(result.structuredContent.connectionIds.length, 6);
  assert.equal(events.length, 1);
  assert.equal(hub.getSnapshot().items.length, 5);
  assert.equal(hub.getSnapshot().connections.length, 6);

  // Hot-swap update website HTML in place without losing lines — auto-creates v2 revision
  const upd = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 11,
    method: 'tools/call',
    params: {
      name: 'relic_update_item',
      arguments: {
        id: result.structuredContent.finalWebsiteId,
        html: '<main><h1>Atelier v2</h1></main>',
        revisionLabel: 'Tighter hero',
      },
    },
  });
  assert.equal((upd?.result as { isError: boolean }).isError, false);
  const updatedWeb = hub.getSnapshot().items.find((it) => it.id === result.structuredContent.finalWebsiteId);
  assert.ok(updatedWeb?.liveArtifact?.html.includes('Atelier v2'));
  assert.equal(updatedWeb?.liveArtifact?.activeVersion, 2);
  assert.equal(updatedWeb?.liveArtifact?.revisions?.length, 2);
  assert.equal(updatedWeb?.liveArtifact?.revisions?.[1].label, 'Tighter hero');
  assert.equal(hub.getSnapshot().connections.length, 6);

  // Reading taste-kit resource includes our palette & typography
  const taste = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 12,
    method: 'resources/read',
    params: { uri: 'relic://canvas/taste-kit' },
  });
  const text = ((taste?.result as { contents: Array<{ text: string }> }).contents[0]).text;
  assert.ok(text.includes('#101010'));
  assert.ok(text.includes('Plus Jakarta Sans'));

  // Spatial critique pin loop: add -> read -> resource -> resolve
  const addPin = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 13,
    method: 'tools/call',
    params: {
      name: 'relic_add_comment',
      arguments: {
        itemId: result.structuredContent.finalWebsiteId,
        rx: 0.35,
        ry: 0.16,
        body: 'Make hero headline tighter and add obsidian dark default',
      },
    },
  });
  assert.equal((addPin?.result as { isError: boolean }).isError, false);
  const pinId = (addPin?.result as { structuredContent: { commentId: string } }).structuredContent.commentId;
  assert.ok(pinId);

  const openPins = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 14,
    method: 'tools/call',
    params: { name: 'relic_get_comments', arguments: { status: 'open' } },
  });
  assert.equal((openPins?.result as { structuredContent: { count: number } }).structuredContent.count, 1);

  const commentsRes = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 15,
    method: 'resources/read',
    params: { uri: 'relic://canvas/comments' },
  });
  const commentsMd = ((commentsRes?.result as { contents: Array<{ text: string }> }).contents[0]).text;
  assert.ok(commentsMd.includes('#1'));
  assert.ok(commentsMd.includes('obsidian dark default'));

  const resolvedPin = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 16,
    method: 'tools/call',
    params: {
      name: 'relic_resolve_comment',
      arguments: { commentId: pinId, resolutionNote: 'Shipped in v2' },
    },
  });
  assert.equal((resolvedPin?.result as { isError: boolean }).isError, false);
  const afterResolve = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 17,
    method: 'tools/call',
    params: { name: 'relic_get_comments', arguments: { status: 'open' } },
  });
  assert.equal((afterResolve?.result as { structuredContent: { count: number } }).structuredContent.count, 0);
});

test('verifyMcpAuthHeader allows open local dev when unset and enforces exact Bearer match when set', () => {
  assert.equal(verifyMcpAuthHeader(undefined, undefined), true);
  assert.equal(verifyMcpAuthHeader(undefined, 'secret-token-123'), false);
  assert.equal(verifyMcpAuthHeader('Bearer wrong-token-123', 'secret-token-123'), false);
  assert.equal(verifyMcpAuthHeader('Bearer secret-token-123', 'secret-token-123'), true);
});

test('3D CAD MCP tools: create, update revision, pipeline, and 3D raycast critique pin', () => {
  const hub = new RelicMcpHub();

  const pipe = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 21,
    method: 'tools/call',
    params: {
      name: 'relic_build_cad_pipeline',
      arguments: {
        agentName: 'cad-architect',
        sketch: {
          title: 'Citadel Elevation',
          shapes: [{ kind: 'rect', x: 20, y: 20, w: 120, h: 80 }],
          strokes: [],
        },
        designCards: [
          { cardType: 'palette', title: 'Arrakis Stone', colors: ['#B59D82', '#474542'], edgeLabel: 'materials' },
        ],
        cadModel: {
          title: 'Arrakis Citadel — Test',
          preset: 'arrakis-citadel',
        },
      },
    },
  });
  assert.equal((pipe?.result as { isError: boolean }).isError, false);
  const pipeData = (pipe?.result as {
    structuredContent: {
      cadItemId: string;
      connectionIds: string[];
      telemetry: { partCount: number; watertight: boolean };
    };
  }).structuredContent;
  assert.ok(pipeData.cadItemId);
  assert.ok(pipeData.connectionIds.length >= 2);
  assert.equal(pipeData.telemetry.watertight, true);
  assert.ok(pipeData.telemetry.partCount >= 16);

  // Update parametric sliders & append v3 revision
  const upd = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 22,
    method: 'tools/call',
    params: {
      name: 'relic_update_cad',
      arguments: {
        id: pipeData.cadItemId,
        paramValues: { bastionH: 20, batterDeg: 12 },
        lightingPreset: 'section',
        revisionLabel: 'Taller bastion v3',
      },
    },
  });
  assert.equal((upd?.result as { isError: boolean }).isError, false);
  const updData = (upd?.result as {
    structuredContent: { activeVersion: number; revisionCount: number; telemetry: { bounds: { height: number } } };
  }).structuredContent;
  assert.equal(updData.activeVersion, 3);
  assert.equal(updData.revisionCount, 3);
  assert.ok(updData.telemetry.bounds.height > 26);

  // Drop 3D surface raycast critique pin
  const pin3d = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 23,
    method: 'tools/call',
    params: {
      name: 'relic_add_comment',
      arguments: {
        itemId: pipeData.cadItemId,
        rx: 0.48,
        ry: 0.52,
        surface3d: { partId: 'main_gate_portal', point: [0.2, 5.4, 6.2], normal: [0, 0, 1] },
        body: 'Recess the lintel deeper into the bastion facade',
      },
    },
  });
  assert.equal((pin3d?.result as { isError: boolean }).isError, false);
  const resMd = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 24,
    method: 'resources/read',
    params: { uri: 'relic://canvas/comments' },
  });
  const md = ((resMd?.result as { contents: Array<{ text: string }> }).contents[0]).text;
  assert.ok(md.includes('main_gate_portal'));

  // Read relic://canvas/cad inventory resource
  const cadRes = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 25,
    method: 'resources/read',
    params: { uri: 'relic://canvas/cad' },
  });
  const cadMd = ((cadRes?.result as { contents: Array<{ text: string }> }).contents[0]).text;
  assert.ok(cadMd.includes('Arrakis Citadel — Test'));
  assert.ok(cadMd.includes('main_gate_portal'));
  assert.ok(cadMd.includes('bastionH'));

  // Export STL & OBJ via relic_export_cad
  const stlCall = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 26,
    method: 'tools/call',
    params: {
      name: 'relic_export_cad',
      arguments: { id: pipeData.cadItemId, format: 'stl' },
    },
  });
  assert.equal((stlCall?.result as { isError: boolean }).isError, false);
  const stlText = (stlCall?.result as { content: Array<{ text: string }> }).content[0].text;
  assert.ok(stlText.startsWith('solid '));
  assert.ok(stlText.includes('facet normal'));

  const objCall = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 27,
    method: 'tools/call',
    params: {
      name: 'relic_export_cad',
      arguments: { id: pipeData.cadItemId, format: 'obj' },
    },
  });
  assert.equal((objCall?.result as { isError: boolean }).isError, false);
  const objText = (objCall?.result as { content: Array<{ text: string }> }).content[0].text;
  assert.ok(objText.includes('o main_gate_portal'));

  // Prompts list & get
  const promptsList = hub.handleJsonRpc({ jsonrpc: '2.0', id: 28, method: 'prompts/list' });
  const prompts = (promptsList?.result as { prompts: Array<{ name: string }> }).prompts;
  assert.ok(prompts.some((p) => p.name === 'build_dune_citadel'));
  assert.ok(prompts.some((p) => p.name === 'iterate_from_critique_pins'));

  const promptGet = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 29,
    method: 'prompts/get',
    params: { name: 'build_dune_citadel', arguments: { concept: 'Obsidian cliff windtrap' } },
  });
  const promptMsg = (promptGet?.result as { messages: Array<{ content: { text: string } }> }).messages[0].content.text;
  assert.ok(promptMsg.includes('Obsidian cliff windtrap'));
  assert.ok(promptMsg.includes('relic_build_cad_pipeline'));
});

test('3D CAD MCP supports new presets, extrude/revolve/cutout ops, and returns revision diffs', () => {
  const hub = new RelicMcpHub();

  const cliff = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 40,
    method: 'tools/call',
    params: {
      name: 'relic_create_cad',
      arguments: { preset: 'cliff-house' },
    },
  });
  assert.equal((cliff?.result as { isError: boolean }).isError, false);
  const cliffData = (cliff?.result as {
    structuredContent: { id: string; telemetry: { watertight: boolean; partCount: number } };
  }).structuredContent;
  assert.equal(cliffData.telemetry.watertight, true);
  assert.ok(cliffData.telemetry.partCount >= 6);

  // Custom extrude + revolve + cutout model via MCP
  const custom = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 41,
    method: 'tools/call',
    params: {
      name: 'relic_create_cad',
      arguments: {
        title: 'Custom Dome Pavilion',
        params: [{ id: 'h', label: 'Height', value: 6, min: 3, max: 12, step: 0.5, unit: 'm' }],
        parts: [
          {
            id: 'plinth_ext',
            label: 'Extruded Plinth',
            op: 'extrude',
            material: 'concrete',
            profile: [[-5, -4], [5, -4], [5, 4], [-5, 4]],
            height: 1.5,
            pos: [0, 0, 0],
          },
          {
            id: 'dome_rev',
            label: 'Revolved Dome',
            op: 'revolve',
            material: 'brass',
            profile: [[0.01, 0], [3.5, 0], [2.4, 2.5], [0.01, 3.6]],
            segments: 20,
            pos: [0, 1.5, 0],
          },
          {
            id: 'front_cutout',
            label: 'Colonnade Wall',
            op: 'cutout',
            material: 'sandstone',
            width: 10,
            height: '$h',
            depth: 1.2,
            cols: 3,
            rows: 1,
            frame: 0.5,
            sillHeight: 0.8,
            pos: [0, 1.5, 4],
          },
        ],
      },
    },
  });
  assert.equal((custom?.result as { isError: boolean }).isError, false);
  const customId = (custom?.result as { structuredContent: { id: string } }).structuredContent.id;

  const upd = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 42,
    method: 'tools/call',
    params: {
      name: 'relic_update_cad',
      arguments: {
        id: customId,
        paramValues: { h: 8 },
        revisionLabel: 'Raised colonnade',
      },
    },
  });
  assert.equal((upd?.result as { isError: boolean }).isError, false);
  const diff = (upd?.result as { structuredContent: { diff: { fromVersion: number; toVersion: number; paramDeltas: unknown[] } } }).structuredContent.diff;
  assert.ok(diff);
  assert.equal(diff.fromVersion, 1);
  assert.equal(diff.toVersion, 2);
  assert.ok(diff.paramDeltas.length >= 1);
});

test('MCP stacks website + 3D CAD pipelines without overlapping and seeds CAD from canvas refs', () => {
  const hub = new RelicMcpHub();

  // 1. Run Website pipeline at (0, 0)
  const webPipe = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 50,
    method: 'tools/call',
    params: {
      name: 'relic_build_pipeline',
      arguments: {
        originX: 0,
        originY: 0,
        designCards: [
          {
            cardType: 'palette',
            title: 'Desert Stone Palette',
            colors: ['#1E1D1B', '#B99F82', '#EAE4D8'],
          },
        ],
        finalWebsite: {
          title: 'Studio Product Page',
          html: '<!doctype html><html><body><h1>Studio</h1></body></html>',
        },
      },
    },
  });
  assert.equal((webPipe?.result as { isError: boolean }).isError, false);
  const webIds = new Set(hub.getSnapshot().items.map((it) => it.id));

  // 2. Run 3D CAD pipeline requesting the SAME (0, 0) origin — server must place it cleanly without overlap!
  const cadPipe = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 51,
    method: 'tools/call',
    params: {
      name: 'relic_build_cad_pipeline',
      arguments: {
        originX: 0,
        originY: 0,
        sketch: { title: 'Citadel Elevation', shapes: [{ kind: 'rect', x: 20, y: 20, w: 120, h: 80 }] },
        designCards: [{ cardType: 'note', title: 'Proportions', body: 'Battered desert walls.' }],
        cadModel: { title: 'Arrakis Citadel', preset: 'arrakis-citadel', lightingPreset: 'noir' },
      },
    },
  });
  assert.equal((cadPipe?.result as { isError: boolean }).isError, false);

  const allItems = hub.getSnapshot().items;
  const firstItems = allItems.filter((it) => webIds.has(it.id));
  const secondItems = allItems.filter((it) => !webIds.has(it.id));
  assert.ok(firstItems.length >= 2 && secondItems.length >= 3);

  for (const a of firstItems) {
    for (const b of secondItems) {
      const overlaps =
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y;
      assert.equal(overlaps, false, `items "${a.title}" and "${b.title}" must not overlap`);
    }
  }

  // 3. Seed a new 3D CAD study directly from the palette card via relic_seed_cad_from_canvas
  const paletteCard = firstItems.find((it) => it.title === 'Desert Stone Palette')!;
  const seeded = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 52,
    method: 'tools/call',
    params: {
      name: 'relic_seed_cad_from_canvas',
      arguments: {
        itemIds: [paletteCard.id],
        lightingPreset: 'noir',
      },
    },
  });
  assert.equal((seeded?.result as { isError: boolean }).isError, false);
  const seededContent = (seeded?.result as { structuredContent: { cadItemId: string; usedColors: string[] } }).structuredContent;
  assert.ok(seededContent.cadItemId);
  assert.ok(seededContent.usedColors.includes('#1E1D1B'));

  // 4. Export MTL material library for the seeded model
  const mtlRes = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 53,
    method: 'tools/call',
    params: {
      name: 'relic_export_cad',
      arguments: { id: seededContent.cadItemId, format: 'mtl' },
    },
  });
  assert.equal((mtlRes?.result as { isError: boolean }).isError, false);
  const mtlText = (mtlRes?.result as { content: Array<{ text: string }> }).content[0].text;
  assert.ok(mtlText.includes('newmtl '));
});

test('MCP exposes spatial frames, align/tidy, local Taste DNA, visual similarity, and video shot pacing', () => {
  const hub = new RelicMcpHub();

  const cardA = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 60,
    method: 'tools/call',
    params: {
      name: 'relic_create_design_card',
      arguments: {
        cardType: 'palette',
        title: 'Arrakis Stone',
        colors: ['#C4A682', '#3B3630', '#181614'],
        tags: ['brutalist', 'desert'],
        x: 50,
        y: 80,
      },
    },
  });
  const idA = (cardA?.result as { structuredContent: { id: string } }).structuredContent.id;

  const cardB = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 61,
    method: 'tools/call',
    params: {
      name: 'relic_create_design_card',
      arguments: {
        cardType: 'palette',
        title: 'Sandstone Trim',
        colors: ['#C6A884', '#39342E'],
        tags: ['brutalist', 'monolith'],
        x: 420,
        y: 260,
      },
    },
  });
  const idB = (cardB?.result as { structuredContent: { id: string } }).structuredContent.id;

  // Create spatial frame wrapping both cards
  const frameCall = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 62,
    method: 'tools/call',
    params: {
      name: 'relic_create_frame',
      arguments: { label: 'Material Study', tint: 'sand', itemIds: [idA, idB] },
    },
  });
  assert.equal((frameCall?.result as { isError: boolean }).isError, false);
  const frameData = (frameCall?.result as { structuredContent: { id: string; wrappedCount: number } }).structuredContent;
  assert.ok(frameData.id);
  assert.equal(frameData.wrappedCount, 2);

  // Align left edges
  const alignCall = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 63,
    method: 'tools/call',
    params: {
      name: 'relic_align_items',
      arguments: { operation: 'align-left', itemIds: [idA, idB] },
    },
  });
  assert.equal((alignCall?.result as { isError: boolean }).isError, false);
  const alignedItems = hub.getSnapshot().items.filter((it) => it.id === idA || it.id === idB);
  assert.equal(alignedItems[0].x, alignedItems[1].x);

  // Taste DNA & similarity
  const tasteCall = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 64,
    method: 'tools/call',
    params: { name: 'relic_get_taste_profile', arguments: {} },
  });
  assert.equal((tasteCall?.result as { isError: boolean }).isError, false);
  const tasteData = (tasteCall?.result as { structuredContent: { itemCount: number; topTags: Array<{ tag: string }> } }).structuredContent;
  assert.equal(tasteData.itemCount, 2);
  assert.ok(tasteData.topTags.some((t) => t.tag === 'brutalist'));

  const simCall = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 65,
    method: 'tools/call',
    params: { name: 'relic_find_similar', arguments: { itemId: idA } },
  });
  assert.equal((simCall?.result as { isError: boolean }).isError, false);
  const simData = (simCall?.result as { structuredContent: { matches: Array<{ id: string }> } }).structuredContent;
  assert.equal(simData.matches[0].id, idB);

  // Sync a video item and run shot pacing analysis
  hub.syncFromClient({
    items: [
      ...hub.getSnapshot().items,
      {
        id: 'vid-mcp-1',
        workspaceId: 'ws-default',
        folderId: 'root:ws-default',
        kind: 'video',
        title: 'Desert Motion Study',
        note: '',
        tags: ['film'],
        x: 0,
        y: 0,
        width: 360,
        height: 220,
        naturalWidth: 1280,
        naturalHeight: 720,
        zIndex: 5,
        video: { durationSec: 18 },
        provenance: { capturedAt: Date.now(), archiveStatus: 'archived-local' },
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ],
  });
  const shotCall = hub.handleJsonRpc({
    jsonrpc: '2.0',
    id: 66,
    method: 'tools/call',
    params: { name: 'relic_analyze_video_shots', arguments: { id: 'vid-mcp-1', shotCount: 6 } },
  });
  assert.equal((shotCall?.result as { isError: boolean }).isError, false);
  const shotData = (shotCall?.result as { structuredContent: { shotCount: number; pacingLabel: string } }).structuredContent;
  assert.equal(shotData.shotCount, 6);
  assert.equal(shotData.pacingLabel, 'measured');
});





