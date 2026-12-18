import {
  RelicMcpHub,
  type JsonRpcRequest,
  type JsonRpcResponse,
  type McpActivityEntry,
  type McpCanvasBatchEvent,
  type McpClientSnapshot,
} from '../server/mcpServer';

interface TauriMcpRpcRequestEvent {
  requestId: string;
  payload: JsonRpcRequest | JsonRpcRequest[];
}

let hubInstance: RelicMcpHub | null = null;

export function getDesktopMcpHub(): RelicMcpHub {
  if (!hubInstance) {
    hubInstance = new RelicMcpHub();
  }
  return hubInstance;
}

export function syncDesktopMcpSnapshot(snapshot: Partial<McpClientSnapshot>): void {
  getDesktopMcpHub().syncFromClient(snapshot);
}

export function executeDesktopMcpRpc(request: JsonRpcRequest): JsonRpcResponse | null {
  return getDesktopMcpHub().handleJsonRpc(request);
}

export function cancelDesktopMcpOp(opId?: string): string[] {
  return getDesktopMcpHub().cancelOperation(opId);
}

export function getDesktopMcpActivity(limit = 15): McpActivityEntry[] {
  return getDesktopMcpHub().getActivity(limit);
}

export async function startDesktopMcpBridge(opts: {
  onBatch: (event: McpCanvasBatchEvent) => void;
  onActivity: (entries: McpActivityEntry[]) => void;
  onConnected: (connected: boolean) => void;
}): Promise<() => void> {
  const hub = getDesktopMcpHub();
  const unsubHub = hub.subscribe((batch) => {
    opts.onBatch(batch);
    opts.onActivity(hub.getActivity(12));
  });

  let unlistenTauri: (() => void) | null = null;
  try {
    const [{ listen }, { invoke }] = await Promise.all([
      import('@tauri-apps/api/event'),
      import('@tauri-apps/api/core'),
    ]);

    unlistenTauri = await listen<TauriMcpRpcRequestEvent>('relic://mcp-rpc-request', (event) => {
      const { requestId, payload } = event.payload || {};
      if (!requestId) return;
      let response: unknown = null;
      try {
        if (Array.isArray(payload)) {
          const list = payload
            .slice(0, 20)
            .map((rpc) => hub.handleJsonRpc(rpc))
            .filter((r): r is JsonRpcResponse => r !== null);
          response = list.length > 0 ? list : null;
        } else if (payload && typeof payload === 'object') {
          response = hub.handleJsonRpc(payload);
        } else {
          response = {
            jsonrpc: '2.0',
            id: null,
            error: { code: -32600, message: 'Invalid JSON-RPC payload.' },
          };
        }
      } catch (err) {
        response = {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32603,
            message: err instanceof Error ? err.message : 'Internal desktop MCP worker error.',
          },
        };
      }
      opts.onActivity(hub.getActivity(12));
      void invoke('mcp_rpc_response', { requestId, response }).catch(() => {});
    });
    opts.onConnected(true);
    opts.onActivity(hub.getActivity(12));
  } catch {
    opts.onConnected(false);
  }

  return () => {
    unsubHub();
    if (unlistenTauri) unlistenTauri();
  };
}
