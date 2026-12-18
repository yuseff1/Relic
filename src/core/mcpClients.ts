export type McpClientId = 'claude' | 'cursor' | 'codex' | 'desktop';

export interface McpClientConfigBundle {
  endpoint: string;
  snippets: Record<McpClientId, string>;
  hints: Record<McpClientId, string>;
  cursorInstallUrl: string;
  mcpJsonFile: string;
}

export interface McpToolGroupSummary {
  group: string;
  tools: readonly { name: string; note: string }[];
}

export const RELIC_MCP_TOOL_GROUPS: readonly McpToolGroupSummary[] = [
  {
    group: 'Parametric 3D CAD',
    tools: [
      { name: 'relic_create_cad', note: 'Spawn parametric 3D model + sliders' },
      { name: 'relic_update_cad', note: 'Adjust sliders, section cut, or push v2/v3' },
      { name: 'relic_build_cad_pipeline', note: 'Sketch + material cards + 3D studio + lines' },
      { name: 'relic_export_cad', note: 'Export watertight STL, OBJ, or JSON' },
    ],
  },
  {
    group: 'Live Canvas & Websites',
    tools: [
      { name: 'relic_get_canvas', note: 'Read items, lines, selection, & CAD telemetry' },
      { name: 'relic_create_website_window', note: 'Spawn live interactive HTML window' },
      { name: 'relic_create_design_card', note: 'Spawn palette, type, or spec card' },
      { name: 'relic_create_sketch', note: 'Draw wireframe / elevation blueprint' },
      { name: 'relic_build_pipeline', note: 'Full sketch → cards → live window flow' },
    ],
  },
  {
    group: 'Lines & 3D Critique Pins',
    tools: [
      { name: 'relic_connect', note: 'Draw curved labeled lines between items' },
      { name: 'relic_get_comments', note: 'Read open human pins & 3D part IDs' },
      { name: 'relic_add_comment', note: 'Pin 2D item or named 3D CAD part' },
      { name: 'relic_resolve_comment', note: 'Resolve pin after shipping revision' },
    ],
  },
] as const;

function encodeBase64Utf8(input: string): string {
  if (typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(input);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
  }
  return Buffer.from(input, 'utf8').toString('base64');
}

export function buildCursorMcpInstallUrl(endpoint: string, serverName = 'relic'): string {
  const safeEndpoint = endpoint.trim() || 'http://localhost:3000/api/mcp';
  const payload = JSON.stringify({ url: safeEndpoint });
  const encoded = encodeURIComponent(encodeBase64Utf8(payload));
  return `cursor://anysphere.cursor-mcp/install?name=${encodeURIComponent(serverName)}&config=${encoded}`;
}

export function buildMcpClientConfigs(rawEndpoint: string): McpClientConfigBundle {
  const endpoint = rawEndpoint.trim() || 'http://localhost:3000/api/mcp';

  const cursorObj = {
    mcpServers: {
      relic: {
        url: endpoint,
      },
    },
  };

  const desktopObj = {
    mcpServers: {
      relic: {
        command: 'npx',
        args: ['tsx', 'tools/relic-mcp-stdio.ts'],
        env: {
          RELIC_MCP_URL: endpoint,
        },
      },
    },
  };

  const projectMcpJson = {
    mcpServers: {
      relic: {
        type: 'http',
        url: endpoint,
      },
    },
  };

  return {
    endpoint,
    snippets: {
      claude: `claude mcp add --transport http relic ${endpoint}`,
      cursor: JSON.stringify(cursorObj, null, 2),
      codex: `codex mcp add relic --url ${endpoint}`,
      desktop: JSON.stringify(desktopObj, null, 2),
    },
    hints: {
      claude: 'Run once in terminal to add Relic to Claude Code.',
      cursor: 'Paste into .cursor/mcp.json or click Add to Cursor.',
      codex: 'Run in terminal to register Relic in OpenAI Codex CLI.',
      desktop: 'Paste into claude_desktop_config.json for stdio clients.',
    },
    cursorInstallUrl: buildCursorMcpInstallUrl(endpoint, 'relic'),
    mcpJsonFile: JSON.stringify(projectMcpJson, null, 2) + '\n',
  };
}
