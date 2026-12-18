import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildMcpClientConfigs } from './mcpClients';
import { executeDesktopMcpRpc, getDesktopMcpHub, syncDesktopMcpSnapshot } from './desktopMcpWorker';

const ROOT = path.resolve(process.cwd());
const readText = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Desktop parity guard: App.tsx never disables MCP, CAD, or URL preview fetching on desktop', () => {
  const app = readText('src/App.tsx');
  assert.doesNotMatch(app, /mcp=\{\s*desktop\s*\?\s*undefined/s, 'App.tsx must not disable mcp on desktop');
  assert.doesNotMatch(app, /allowFetchPreview=\{!desktop\}/, 'App.tsx must not disable allowFetchPreview on desktop');
  assert.doesNotMatch(app, /onFetchPreview=\{desktop\s*\?\s*undefined/, 'App.tsx must not disable onFetchPreview on desktop');
  assert.doesNotMatch(app, /onAddCadAt=\{desktop\s*\?\s*undefined/, 'App.tsx must not disable onAddCadAt on desktop');
});

test('Desktop parity guard: hooks and pipelines never hard-disable desktop or bypass backendTransport', () => {
  const mcpBridge = readText('src/hooks/useMcpBridge.ts');
  assert.doesNotMatch(mcpBridge, /if\s*\(\s*desktop\s*\)\s*return;/, 'useMcpBridge must not skip event stream on desktop');
  assert.doesNotMatch(mcpBridge, /if\s*\(\s*desktop\s*\|\|\s*!session\.ready\s*\)\s*return;/, 'useMcpBridge must not skip snapshot sync on desktop');

  const sharedBoard = readText('src/hooks/useSharedBoard.ts');
  assert.doesNotMatch(sharedBoard, /desktop\s*\|\|\s*sharedBoard/, 'useSharedBoard must not disable sharing on desktop');

  const captureOps = readText('src/hooks/captureAsyncOps.ts');
  assert.match(captureOps, /fetchCaptureUrl/, 'fetchPreviewOp must route through backendTransport.fetchCaptureUrl');
  assert.doesNotMatch(captureOps, /fetch\(['"]\/api\/capture-url['"]/, 'fetchPreviewOp must not call /api/capture-url directly');

  const cadDemo = readText('src/core/mcpCadDemo.ts');
  assert.match(cadDemo, /callMcpRpc/, 'mcpCadDemo must route through backendTransport.callMcpRpc');
  assert.doesNotMatch(cadDemo, /fetch\(['"]\/api\/mcp['"]/, 'mcpCadDemo must not hardcode fetch(/api/mcp)');

  const webDemo = readText('src/core/mcpDemoPipeline.ts');
  assert.match(webDemo, /callMcpRpc/, 'mcpDemoPipeline must route through backendTransport.callMcpRpc');

  const providers = readText('src/ai/providers.ts');
  assert.match(providers, /requestStructuredAi/, 'CloudProxyProvider must support desktop native structured inference');
});

test('Shared MCP hub is 100% browser-safe with zero Node built-ins', () => {
  const mcpServer = readText('src/server/mcpServer.ts');
  assert.doesNotMatch(mcpServer, /from\s+['"]node:/, 'mcpServer.ts must not import node:* modules');
  assert.doesNotMatch(mcpServer, /\bBuffer\./, 'mcpServer.ts must not rely on Node Buffer');
});

test('MCP client setup snippets cover Claude Code, Codex, Antigravity, OpenCode, Cursor, and native Desktop stdio', () => {
  const bundle = buildMcpClientConfigs('http://127.0.0.1:43127/api/mcp', {
    token: 'rlc_testtoken123',
    executablePath: 'C:\\Program Files\\Relic\\Relic.exe',
  });
  assert.match(bundle.snippets.claude, /claude mcp add --transport http relic http:\/\/127\.0\.0\.1:43127\/api\/mcp/);
  assert.match(bundle.snippets.claude, /Authorization: Bearer rlc_testtoken123/);
  assert.match(bundle.snippets.codex, /codex mcp add relic --url http:\/\/127\.0\.0\.1:43127\/api\/mcp/);
  assert.match(bundle.snippets.codex, /http_headers/);
  assert.match(bundle.snippets.antigravity, /"serverUrl": "http:\/\/127\.0\.0\.1:43127\/api\/mcp"/);
  assert.match(bundle.snippets.opencode, /opencode mcp add relic --url http:\/\/127\.0\.0\.1:43127\/api\/mcp/);
  assert.match(bundle.snippets.cursor, /"url": "http:\/\/127\.0\.0\.1:43127\/api\/mcp"/);
  assert.match(bundle.snippets.desktop, /Relic\.exe/);
  assert.match(bundle.snippets.desktop, /"--mcp-stdio"/);
  assert.doesNotMatch(bundle.snippets.desktop, /npx/, 'Desktop native stdio config must not require Node/npx');
});

test('Desktop MCP worker executes 3D CAD creation and workspace summary offline without Express', () => {
  syncDesktopMcpSnapshot({
    workspaceId: 'ws-desktop',
    workspaceName: 'Desktop Studio',
    folderId: 'root:ws-desktop',
    folderName: 'Desktop Studio',
    camera: { x: 0, y: 0, z: 1 },
    items: [],
    selectedIds: [],
    connections: [],
    comments: [],
  });

  const createResp = executeDesktopMcpRpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: 'relic_create_cad',
      arguments: {
        title: 'Desktop Offline Monolith',
        preset: 'arrakis-citadel',
        x: 100,
        y: 120,
      },
    },
  });
  assert.ok(createResp && !createResp.error);
  const structured = (createResp.result as { structuredContent?: { id?: string; telemetry?: { triangleCount?: number } } })
    .structuredContent;
  assert.ok(structured?.id);
  assert.ok((structured?.telemetry?.triangleCount ?? 0) > 100);

  const summaryResp = executeDesktopMcpRpc({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: 'relic_get_workspace_summary', arguments: {} },
  });
  assert.ok(summaryResp && !summaryResp.error);
  const sum = (summaryResp.result as { structuredContent?: { itemCount?: number } }).structuredContent;
  assert.equal(sum?.itemCount, 1);
  assert.equal(getDesktopMcpHub().getSnapshot().items.length, 1);
});
