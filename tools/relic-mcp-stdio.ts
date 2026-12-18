#!/usr/bin/env node
/**
 * Relic MCP Stdio Bridge
 * Connects local stdio MCP clients (Claude Desktop, Codex CLI, OpenCode)
 * directly to a running Relic instance over Streamable HTTP (/api/mcp).
 *
 * Usage:
 *   npx tsx tools/relic-mcp-stdio.ts
 *   RELIC_MCP_URL=http://localhost:3000/api/mcp RELIC_MCP_TOKEN=... npx tsx tools/relic-mcp-stdio.ts
 */
import readline from 'node:readline';

const endpoint = (process.env.RELIC_MCP_URL || 'http://localhost:3000/api/mcp').trim();
const token = process.env.RELIC_MCP_TOKEN?.trim();

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: trimmed,
    });
    if (res.status === 202 || res.status === 204) return;
    const text = await res.text();
    if (text.trim()) {
      process.stdout.write(`${text.trim()}\n`);
    }
  } catch (err) {
    try {
      const parsed = JSON.parse(trimmed) as { id?: string | number | null };
      if (parsed.id !== undefined) {
        process.stdout.write(
          `${JSON.stringify({
            jsonrpc: '2.0',
            id: parsed.id,
            error: {
              code: -32000,
              message: `Could not reach Relic MCP at ${endpoint}: ${err instanceof Error ? err.message : String(err)}`,
            },
          })}\n`,
        );
      }
    } catch {
      // ignore malformed input
    }
  }
});
