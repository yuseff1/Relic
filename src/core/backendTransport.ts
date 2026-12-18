import { desktop } from '../desktop';
import type {
  JsonRpcRequest,
  JsonRpcResponse,
  McpActiveOperation,
  McpAuthorizedClient,
  McpClientScope,
} from '../server/mcpServer';
import type { SharedBoardSnapshot } from './boardShare';

export interface CaptureUrlImageResult {
  resolution: 'image' | 'webpage-preview';
  blob: Blob;
  mimeType: string;
  finalUrl: string;
  imageUrl?: string;
  title?: string;
  description?: string;
  siteName?: string;
  author?: string;
  themeColor?: string;
}

export interface CaptureUrlMetaResult {
  resolution: 'webpage-meta';
  finalUrl: string;
  title?: string;
  description?: string;
  siteName?: string;
  author?: string;
  themeColor?: string;
}

export type CaptureUrlResult = CaptureUrlImageResult | CaptureUrlMetaResult;

export interface McpRuntimeInfo {
  transport: 'web-express' | 'desktop-embedded';
  endpoint: string;
  port?: number;
  protocolVersion: string;
  authRequired: boolean;
  defaultToken?: string;
  executablePath?: string;
  manifestPath?: string;
  clients: McpAuthorizedClient[];
  activeOps: McpActiveOperation[];
}

export interface AiCredentialsStatus {
  storage: 'os-keyring' | 'env';
  anthropicConfigured: boolean;
  openaiConfigured: boolean;
}

export interface StructuredAiRequestPayload {
  providerId: 'anthropic' | 'openai';
  modelId: string;
  consentConfirmed: true;
  contextPacket: Record<string, unknown>;
}

export interface StructuredAiResponsePayload {
  directions: unknown;
  usage?: {
    inputTokensEstimate?: number;
    outputTokensEstimate?: number;
  };
}

interface TauriCaptureUrlPayload {
  resolution: 'image' | 'webpage-preview' | 'webpage-meta';
  finalUrl: string;
  mimeType?: string;
  bytesBase64?: string;
  imageUrl?: string;
  title?: string;
  description?: string;
  siteName?: string;
  author?: string;
  themeColor?: string;
}

interface TauriMcpRuntimePayload {
  endpoint: string;
  port: number;
  protocolVersion: string;
  authRequired: boolean;
  defaultToken?: string;
  executablePath?: string;
  manifestPath?: string;
  clients: McpAuthorizedClient[];
  activeOps: McpActiveOperation[];
}

async function invokeTauri<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, args);
}

function decodeBase64ToBlob(base64: string, mimeType: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function decodeHeader(res: Response, name: string): string | undefined {
  const raw = res.headers.get(name);
  if (!raw) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function fetchCaptureUrl(url: string): Promise<CaptureUrlResult> {
  if (desktop) {
    const res = await invokeTauri<TauriCaptureUrlPayload>('capture_url', { url });
    if (res.resolution === 'webpage-meta') {
      return {
        resolution: 'webpage-meta',
        finalUrl: res.finalUrl || url,
        title: res.title,
        description: res.description,
        siteName: res.siteName,
        author: res.author,
        themeColor: res.themeColor,
      };
    }
    const mimeType = res.mimeType || 'image/jpeg';
    const blob = decodeBase64ToBlob(res.bytesBase64 || '', mimeType);
    return {
      resolution: res.resolution,
      blob,
      mimeType,
      finalUrl: res.finalUrl || url,
      imageUrl: res.imageUrl,
      title: res.title,
      description: res.description,
      siteName: res.siteName,
      author: res.author,
      themeColor: res.themeColor,
    };
  }

  const res = await fetch('/api/capture-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  const ct = res.headers.get('content-type') || '';
  if (!res.ok) {
    const err = ct.includes('application/json') ? await res.json().catch(() => null) : null;
    throw new Error(err?.error || `Could not fetch preview (HTTP ${res.status}).`);
  }
  if (ct.includes('application/json')) {
    const meta = (await res.json()) as CaptureUrlMetaResult;
    return {
      resolution: 'webpage-meta',
      finalUrl: meta.finalUrl || url,
      title: meta.title,
      description: meta.description,
      siteName: meta.siteName,
      author: meta.author,
      themeColor: meta.themeColor,
    };
  }
  const blob = await res.blob();
  const resolution =
    res.headers.get('x-relic-resolution') === 'webpage-preview' ? 'webpage-preview' : 'image';
  return {
    resolution,
    blob,
    mimeType: blob.type || ct.split(';')[0] || 'image/jpeg',
    finalUrl: decodeHeader(res, 'x-relic-final-url') || url,
    imageUrl: decodeHeader(res, 'x-relic-image-url'),
    title: decodeHeader(res, 'x-relic-title'),
    description: decodeHeader(res, 'x-relic-description'),
    siteName: decodeHeader(res, 'x-relic-site-name'),
    author: decodeHeader(res, 'x-relic-author'),
    themeColor: decodeHeader(res, 'x-relic-theme-color'),
  };
}

export async function callMcpRpc(
  request: JsonRpcRequest,
  endpoint = '/api/mcp',
): Promise<JsonRpcResponse> {
  if (desktop) {
    const { executeDesktopMcpRpc } = await import('./desktopMcpWorker');
    const resp = executeDesktopMcpRpc(request);
    return (
      resp ?? {
        jsonrpc: '2.0',
        id: request.id ?? null,
        result: { ok: true },
      }
    );
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`MCP HTTP ${res.status}${text ? `: ${text.slice(0, 140)}` : ''}`);
  }
  return (await res.json()) as JsonRpcResponse;
}

export async function getMcpRuntimeInfo(): Promise<McpRuntimeInfo> {
  if (desktop) {
    const info = await invokeTauri<TauriMcpRuntimePayload>('mcp_runtime_info');
    return {
      transport: 'desktop-embedded',
      endpoint: info.endpoint,
      port: info.port,
      protocolVersion: info.protocolVersion,
      authRequired: info.authRequired,
      defaultToken: info.defaultToken,
      executablePath: info.executablePath,
      manifestPath: info.manifestPath,
      clients: info.clients || [],
      activeOps: info.activeOps || [],
    };
  }

  const endpoint =
    typeof window !== 'undefined' ? `${window.location.origin}/api/mcp` : 'http://localhost:3000/api/mcp';
  try {
    const res = await fetch('/api/mcp/status');
    if (res.ok) {
      const data = (await res.json()) as {
        protocolVersion?: string;
        authRequired?: boolean;
        clients?: McpAuthorizedClient[];
        activeOps?: McpActiveOperation[];
      };
      return {
        transport: 'web-express',
        endpoint,
        protocolVersion: data.protocolVersion || '2025-03-26',
        authRequired: Boolean(data.authRequired),
        clients: data.clients || [],
        activeOps: data.activeOps || [],
      };
    }
  } catch {
    // fallback below
  }
  return {
    transport: 'web-express',
    endpoint,
    protocolVersion: '2025-03-26',
    authRequired: false,
    clients: [],
    activeOps: [],
  };
}

export async function createMcpClient(
  name: string,
  scope: McpClientScope,
): Promise<{ client: McpAuthorizedClient; token: string }> {
  if (desktop) {
    return invokeTauri<{ client: McpAuthorizedClient; token: string }>('mcp_create_client', { name, scope });
  }
  const res = await fetch('/api/mcp/clients', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, scope }),
  });
  if (!res.ok) throw new Error(`Failed to issue token (HTTP ${res.status})`);
  const data = (await res.json()) as { client: McpAuthorizedClient; token: string };
  return { client: data.client, token: data.token };
}

export async function revokeMcpClient(clientId: string): Promise<McpAuthorizedClient[]> {
  if (desktop) {
    return invokeTauri<McpAuthorizedClient[]>('mcp_revoke_client', { clientId });
  }
  const res = await fetch(`/api/mcp/clients/${encodeURIComponent(clientId)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`Failed to revoke token (HTTP ${res.status})`);
  const data = (await res.json()) as { clients?: McpAuthorizedClient[] };
  return data.clients || [];
}

export async function cancelMcpOperations(opId?: string): Promise<string[]> {
  if (desktop) {
    const cancelled = await invokeTauri<string[]>('mcp_cancel_op', { opId: opId ?? null });
    const { cancelDesktopMcpOp } = await import('./desktopMcpWorker');
    cancelDesktopMcpOp(opId);
    return cancelled;
  }
  const res = await fetch('/api/mcp/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ opId }),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { cancelled?: string[] };
  return data.cancelled || [];
}

export async function getAiCredentialsStatus(): Promise<AiCredentialsStatus> {
  if (desktop) {
    return invokeTauri<AiCredentialsStatus>('ai_credentials_status');
  }
  try {
    const res = await fetch('/api/ai/credentials/status');
    if (res.ok) {
      const data = (await res.json()) as Partial<AiCredentialsStatus>;
      return {
        storage: 'env',
        anthropicConfigured: Boolean(data.anthropicConfigured),
        openaiConfigured: Boolean(data.openaiConfigured),
      };
    }
  } catch {
    // ignore
  }
  return { storage: 'env', anthropicConfigured: false, openaiConfigured: false };
}

export async function setAiCredential(provider: 'anthropic' | 'openai', apiKey: string): Promise<AiCredentialsStatus> {
  if (!desktop) {
    throw new Error('On web preview, configure ANTHROPIC_API_KEY or OPENAI_API_KEY on the local server.');
  }
  return invokeTauri<AiCredentialsStatus>('ai_set_credential', { provider, apiKey });
}

export async function deleteAiCredential(provider: 'anthropic' | 'openai'): Promise<AiCredentialsStatus> {
  if (!desktop) {
    throw new Error('On web preview, update provider keys in the local server environment.');
  }
  return invokeTauri<AiCredentialsStatus>('ai_delete_credential', { provider });
}

export async function requestStructuredAi(
  payload: StructuredAiRequestPayload,
  signal?: AbortSignal,
): Promise<StructuredAiResponsePayload> {
  if (desktop) {
    if (signal?.aborted) {
      throw Object.assign(new Error('Request cancelled.'), { code: 'ABORTED' });
    }
    return invokeTauri<StructuredAiResponsePayload>('ai_structured_request', { req: payload });
  }
  const res = await fetch('/api/ai/structured', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify(payload),
  });
  const json = (await res.json().catch(() => null)) as
    | (StructuredAiResponsePayload & { error?: string; code?: string })
    | null;
  if (!res.ok) {
    const err = new Error(json?.error || `Cloud inference failed (HTTP ${res.status}).`) as Error & {
      code?: string;
      status?: number;
    };
    err.code = json?.code;
    err.status = res.status;
    throw err;
  }
  return {
    directions: json?.directions,
    usage: json?.usage,
  };
}

export async function publishBoardViaBackend(
  board: Omit<SharedBoardSnapshot, 'slug' | 'createdAt'> & { slug?: string },
): Promise<{ ok: true; slug: string; snapshot: SharedBoardSnapshot } | { ok: false; error: string }> {
  if (desktop) {
    try {
      const snapshot = await invokeTauri<SharedBoardSnapshot>('board_publish', { payload: board });
      return { ok: true, slug: snapshot.slug, snapshot };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not publish local board snapshot.' };
    }
  }
  const res = await fetch('/api/boards/publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(board),
  });
  const json = (await res.json().catch(() => null)) as
    | { ok?: boolean; slug?: string; snapshot?: SharedBoardSnapshot; error?: string }
    | null;
  if (!res.ok || !json?.ok || !json.slug || !json.snapshot) {
    return { ok: false, error: json?.error || `Publish failed (HTTP ${res.status}).` };
  }
  return { ok: true, slug: json.slug, snapshot: json.snapshot };
}

export async function loadBoardViaBackend(slug: string): Promise<SharedBoardSnapshot | null> {
  if (desktop) {
    try {
      return await invokeTauri<SharedBoardSnapshot | null>('board_load', { slug });
    } catch {
      return null;
    }
  }
  try {
    const res = await fetch(`/api/boards/${encodeURIComponent(slug)}`);
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as { ok?: boolean; board?: SharedBoardSnapshot } | null;
    return json?.ok && json.board ? json.board : null;
  } catch {
    return null;
  }
}
