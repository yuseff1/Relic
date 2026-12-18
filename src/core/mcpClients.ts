export type McpClientId = 'claude' | 'codex' | 'antigravity' | 'opencode' | 'cursor' | 'desktop';

export interface McpClientConfigOptions {
  token?: string;
  executablePath?: string;
}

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
    group: 'Progressive Context & Search',
    tools: [
      { name: 'relic_get_workspace_summary', note: 'Compact overview, bounds, frames, revision' },
      { name: 'relic_query_region', note: 'Paginated spatial window or near-item query' },
      { name: 'relic_search_items', note: 'Paginated title, note, kind, or tag search' },
      { name: 'relic_get_item_details', note: 'Deep inspect 1–5 items with data boundary' },
      { name: 'relic_get_selection', note: 'Read active human selection and edges' },
    ],
  },
  {
    group: 'Parametric 3D CAD',
    tools: [
      { name: 'relic_create_cad', note: 'Spawn parametric 3D model + sliders' },
      { name: 'relic_update_cad', note: 'Adjust sliders, section cut, or push v2/v3' },
      { name: 'relic_build_cad_pipeline', note: 'Sketch + material cards + 3D studio + lines' },
      { name: 'relic_seed_cad_from_canvas', note: 'Derive 3D CAD preset from selected refs' },
      { name: 'relic_export_cad', note: 'Export watertight STL, OBJ, MTL, or JSON' },
    ],
  },
  {
    group: 'Live Canvas, Frames & Taste',
    tools: [
      { name: 'relic_create_website_window', note: 'Spawn live interactive HTML window' },
      { name: 'relic_create_design_card', note: 'Spawn palette, type, or spec card' },
      { name: 'relic_create_sketch', note: 'Draw wireframe / elevation blueprint' },
      { name: 'relic_create_frame', note: 'Wrap items in a spatial study frame' },
      { name: 'relic_align_items', note: 'Align, distribute, or tidy spatial layout' },
      { name: 'relic_get_taste_profile', note: 'Read board Taste DNA & design tokens' },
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

export function buildCursorMcpInstallUrl(endpoint: string, serverName = 'relic', token?: string): string {
  const safeEndpoint = endpoint.trim() || 'http://127.0.0.1:43127/api/mcp';
  const payload = token
    ? JSON.stringify({ url: safeEndpoint, headers: { Authorization: `Bearer ${token}` } })
    : JSON.stringify({ url: safeEndpoint });
  const encoded = encodeURIComponent(encodeBase64Utf8(payload));
  return `cursor://anysphere.cursor-mcp/install?name=${encodeURIComponent(serverName)}&config=${encoded}`;
}

export function buildMcpClientConfigs(
  rawEndpoint: string,
  options?: McpClientConfigOptions,
): McpClientConfigBundle {
  const endpoint = rawEndpoint.trim() || 'http://127.0.0.1:43127/api/mcp';
  const token = options?.token?.trim() || undefined;
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : undefined;
  const execPath = options?.executablePath?.trim() || undefined;

  const cursorObj = {
    mcpServers: {
      relic: authHeaders ? { url: endpoint, headers: authHeaders } : { url: endpoint },
    },
  };

  const antigravityObj = {
    mcpServers: {
      relic: authHeaders ? { serverUrl: endpoint, headers: authHeaders } : { serverUrl: endpoint },
    },
  };

  const opencodeCmd = token
    ? `opencode mcp add relic --url ${endpoint} --header "Authorization: Bearer ${token}"`
    : `opencode mcp add relic --url ${endpoint}`;

  const claudeCmd = token
    ? `claude mcp add --transport http relic ${endpoint} --header "Authorization: Bearer ${token}"`
    : `claude mcp add --transport http relic ${endpoint}`;

  const codexSnippet = token
    ? [
        `codex mcp add relic --url ${endpoint}`,
        '',
        '# Add Bearer token in ~/.codex/config.toml:',
        '[mcp_servers.relic]',
        `url = "${endpoint}"`,
        `http_headers = { Authorization = "Bearer ${token}" }`,
      ].join('\n')
    : `codex mcp add relic --url ${endpoint}`;

  const desktopObj = execPath
    ? {
        mcpServers: {
          relic: {
            command: execPath,
            args: ['--mcp-stdio'],
            env: {
              RELIC_MCP_URL: endpoint,
              ...(token ? { RELIC_MCP_TOKEN: token } : {}),
            },
          },
        },
      }
    : {
        mcpServers: {
          relic: {
            command: 'npx',
            args: ['tsx', 'tools/relic-mcp-stdio.ts'],
            env: {
              RELIC_MCP_URL: endpoint,
              ...(token ? { RELIC_MCP_TOKEN: token } : {}),
            },
          },
        },
      };

  const projectMcpJson = {
    mcpServers: {
      relic: authHeaders
        ? { type: 'http', url: endpoint, headers: authHeaders }
        : { type: 'http', url: endpoint },
    },
  };

  return {
    endpoint,
    snippets: {
      claude: claudeCmd,
      codex: codexSnippet,
      antigravity: JSON.stringify(antigravityObj, null, 2),
      opencode: opencodeCmd,
      cursor: JSON.stringify(cursorObj, null, 2),
      desktop: JSON.stringify(desktopObj, null, 2),
    },
    hints: {
      claude: 'Run once in terminal to connect Claude Code over Streamable HTTP.',
      codex: 'Register Relic in OpenAI Codex CLI (and optional ~/.codex/config.toml headers).',
      antigravity: 'Paste into Google Antigravity mcp_config.json (or use agy mcp add --type http).',
      opencode: 'Run in terminal to connect OpenCode to Relic.',
      cursor: 'Paste into .cursor/mcp.json or click Add to Cursor.',
      desktop: execPath
        ? 'Native Relic binary stdio bridge — zero Node.js required.'
        : 'Paste into claude_desktop_config.json for stdio MCP clients.',
    },
    cursorInstallUrl: buildCursorMcpInstallUrl(endpoint, 'relic', token),
    mcpJsonFile: JSON.stringify(projectMcpJson, null, 2) + '\n',
  };
}
