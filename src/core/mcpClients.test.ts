import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCursorMcpInstallUrl, buildMcpClientConfigs, RELIC_MCP_TOOL_GROUPS } from './mcpClients';

test('buildMcpClientConfigs generates valid configs for Claude Code, Cursor, Codex, Desktop, and .mcp.json', () => {
  const url = 'https://relic.example.app/api/mcp';
  const bundle = buildMcpClientConfigs(url);

  assert.equal(bundle.endpoint, url);
  assert.equal(bundle.snippets.claude, `claude mcp add --transport http relic ${url}`);
  assert.equal(bundle.snippets.codex, `codex mcp add relic --url ${url}`);

  const cursorParsed = JSON.parse(bundle.snippets.cursor) as { mcpServers: { relic: { url: string } } };
  assert.equal(cursorParsed.mcpServers.relic.url, url);

  const desktopParsed = JSON.parse(bundle.snippets.desktop) as {
    mcpServers: { relic: { command: string; args: string[]; env: { RELIC_MCP_URL: string } } };
  };
  assert.equal(desktopParsed.mcpServers.relic.command, 'npx');
  assert.equal(desktopParsed.mcpServers.relic.env.RELIC_MCP_URL, url);

  const mcpFile = JSON.parse(bundle.mcpJsonFile) as { mcpServers: { relic: { type: string; url: string } } };
  assert.equal(mcpFile.mcpServers.relic.type, 'http');
  assert.equal(mcpFile.mcpServers.relic.url, url);
});

test('buildCursorMcpInstallUrl encodes valid base64 JSON config for Cursor deeplink', () => {
  const url = 'http://localhost:3000/api/mcp';
  const link = buildCursorMcpInstallUrl(url);
  assert.ok(link.startsWith('cursor://anysphere.cursor-mcp/install?name=relic&config='));
  const encoded = decodeURIComponent(link.split('config=')[1]);
  const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')) as { url: string };
  assert.equal(decoded.url, url);
});

test('RELIC_MCP_TOOL_GROUPS includes 3D CAD export and studio tools', () => {
  const allNames = RELIC_MCP_TOOL_GROUPS.flatMap((g) => g.tools.map((t) => t.name));
  assert.ok(allNames.includes('relic_create_cad'));
  assert.ok(allNames.includes('relic_update_cad'));
  assert.ok(allNames.includes('relic_build_cad_pipeline'));
  assert.ok(allNames.includes('relic_export_cad'));
});
