import { useEffect, useMemo, useState } from 'react';
import { Button, Glass } from './RelicPrimitives';
import { CheckIcon, CloseIcon, CopyIcon, CubeCadIcon, ExportIcon } from '../icons/RelicIcons';
import type {
  McpActiveOperation,
  McpActivityEntry,
  McpAuthorizedClient,
  McpClientScope,
} from '../server/mcpServer';
import {
  buildMcpClientConfigs,
  RELIC_MCP_TOOL_GROUPS,
  type McpClientId,
} from '../core/mcpClients';
import {
  cancelMcpOperations,
  createMcpClient,
  deleteAiCredential,
  getAiCredentialsStatus,
  getMcpRuntimeInfo,
  revokeMcpClient,
  setAiCredential,
  type AiCredentialsStatus,
  type McpRuntimeInfo,
} from '../core/backendTransport';
import { desktop } from '../desktop';

export interface McpPopoverProps {
  endpoint: string;
  connected: boolean;
  activity: McpActivityEntry[];
  runningPipeline: boolean;
  onRunPipeline: () => Promise<boolean>;
  onRunCadPipeline?: () => Promise<boolean>;
  onUndoAgent?: () => void;
  onClose: () => void;
}

const CLIENT_TABS: readonly { id: McpClientId; label: string }[] = [
  { id: 'claude', label: 'Claude' },
  { id: 'codex', label: 'Codex' },
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'opencode', label: 'OpenCode' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'desktop', label: 'Stdio' },
];

export function McpPopover({
  endpoint,
  connected,
  activity,
  runningPipeline,
  onRunPipeline,
  onRunCadPipeline,
  onUndoAgent,
  onClose,
}: McpPopoverProps) {
  const [tab, setTab] = useState<McpClientId>('claude');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);

  const [runtime, setRuntime] = useState<McpRuntimeInfo | null>(null);
  const [clients, setClients] = useState<McpAuthorizedClient[]>([]);
  const [activeOps, setActiveOps] = useState<McpActiveOperation[]>([]);
  const [newClientName, setNewClientName] = useState('');
  const [newClientScope, setNewClientScope] = useState<McpClientScope>('write');
  const [issuedToken, setIssuedToken] = useState<{ name: string; token: string } | null>(null);
  const [accessError, setAccessError] = useState('');

  const [credStatus, setCredStatus] = useState<AiCredentialsStatus | null>(null);
  const [keyProvider, setKeyProvider] = useState<'anthropic' | 'openai'>('anthropic');
  const [keyInput, setKeyInput] = useState('');
  const [keyNotice, setKeyNotice] = useState('');

  useEffect(() => {
    let cancelled = false;
    void getMcpRuntimeInfo().then((info) => {
      if (cancelled) return;
      setRuntime(info);
      setClients(info.clients);
      setActiveOps(info.activeOps);
    });
    if (desktop) {
      void getAiCredentialsStatus().then((st) => {
        if (!cancelled) setCredStatus(st);
      });
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const effectiveEndpoint = runtime?.endpoint || endpoint;
  const effectiveToken = issuedToken?.token || runtime?.defaultToken;

  const bundle = useMemo(
    () =>
      buildMcpClientConfigs(effectiveEndpoint, {
        token: effectiveToken,
        executablePath: runtime?.executablePath,
      }),
    [effectiveEndpoint, effectiveToken, runtime?.executablePath],
  );

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1600);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  };

  const downloadMcpJson = () => {
    const blob = new Blob([bundle.mcpJsonFile], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '.mcp.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setCopiedKey('mcp-json');
    setTimeout(() => setCopiedKey((cur) => (cur === 'mcp-json' ? null : cur)), 1600);
  };

  const handleIssueToken = async () => {
    setAccessError('');
    try {
      const label = newClientName.trim() || `${tab[0].toUpperCase()}${tab.slice(1)} agent`;
      const created = await createMcpClient(label, newClientScope);
      setIssuedToken({ name: created.client.name, token: created.token });
      setClients((prev) => [created.client, ...prev.filter((c) => c.id !== created.client.id)]);
      setNewClientName('');
    } catch (err) {
      setAccessError(err instanceof Error ? err.message : 'Could not issue token.');
    }
  };

  const handleRevoke = async (clientId: string) => {
    setAccessError('');
    try {
      const updated = await revokeMcpClient(clientId);
      setClients(updated);
      setIssuedToken(null);
    } catch (err) {
      setAccessError(err instanceof Error ? err.message : 'Could not revoke token.');
    }
  };

  const handleInterrupt = async () => {
    await cancelMcpOperations();
    setActiveOps([]);
  };

  const handleSaveKey = async () => {
    const trimmed = keyInput.trim();
    if (!trimmed) return;
    setKeyNotice('');
    try {
      const st = await setAiCredential(keyProvider, trimmed);
      setCredStatus(st);
      setKeyInput('');
      setKeyNotice(`Saved ${keyProvider === 'anthropic' ? 'Anthropic' : 'OpenAI'} key in OS vault.`);
    } catch (err) {
      setKeyNotice(err instanceof Error ? err.message : 'Could not save credential.');
    }
  };

  const handleClearKey = async (provider: 'anthropic' | 'openai') => {
    setKeyNotice('');
    try {
      const st = await deleteAiCredential(provider);
      setCredStatus(st);
      setKeyNotice(`Removed ${provider === 'anthropic' ? 'Anthropic' : 'OpenAI'} key.`);
    } catch (err) {
      setKeyNotice(err instanceof Error ? err.message : 'Could not remove credential.');
    }
  };

  const handleRun = async () => {
    const ok = await onRunPipeline();
    if (ok) onClose();
  };

  const handleRunCad = async () => {
    if (!onRunCadPipeline) return;
    const ok = await onRunCadPipeline();
    if (ok) onClose();
  };

  const activeClients = clients.filter((c) => !c.revokedAt);

  return (
    <Glass
      variant="regular"
      className="relic-glass-card max-h-[calc(100vh-148px)] overflow-y-auto overscroll-contain p-3.5 text-[var(--relic-text-primary)]"
      data-testid="mcp-popover"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-medium" style={{ color: 'var(--relic-text-primary)' }}>
            Add Relic to MCP
          </span>
          <span
            className="text-[11px] font-medium"
            style={{ color: 'var(--relic-text-secondary)' }}
            data-testid="mcp-connection-label"
          >
            {connected ? 'Live' : 'Local'}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Agent MCP"
          className="relic-btn flex h-7 w-7 items-center justify-center rounded-full"
          style={{ color: 'var(--relic-text-secondary)' }}
        >
          <CloseIcon size={15} />
        </button>
      </div>

      <p className="mb-3 text-[12px] leading-[17px]" style={{ color: 'var(--relic-text-secondary)' }}>
        Connect Claude Code, Codex, Antigravity, OpenCode, or Cursor to inspect and build live windows, 3D CAD studios, sketches, and linked lines on this canvas.
      </p>

      {/* Endpoint copy row */}
      <div
        className="mb-3 flex items-center justify-between gap-1.5 rounded-[10px] px-2.5 py-1.5"
        style={{
          backgroundColor: 'var(--relic-field-bg, rgba(128,128,128,0.08))',
          border: '1px solid var(--relic-hairline)',
        }}
      >
        <code
          className="min-w-0 flex-1 truncate font-mono text-[11.5px]"
          style={{ color: 'var(--relic-text-primary)' }}
          data-testid="mcp-endpoint-url"
        >
          {bundle.endpoint}
        </code>
        <button
          type="button"
          onClick={() => void copyText('endpoint', bundle.endpoint)}
          aria-label="Copy MCP endpoint URL"
          className="relic-btn flex h-6 shrink-0 items-center gap-1 rounded-[7px] px-2 text-[11px] font-medium"
          style={{ color: 'var(--relic-text-secondary)' }}
        >
          {copiedKey === 'endpoint' ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
          <span>{copiedKey === 'endpoint' ? 'Copied' : 'Copy'}</span>
        </button>
      </div>

      {/* Client selector tabs (2 neat rows of 3 for crisp typography at 340px width) */}
      <div
        role="tablist"
        aria-label="MCP client setup"
        className="relic-tablist relic-tablist-grid mb-2 w-full"
      >
        {CLIENT_TABS.map(({ id, label }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`mcp-tab-${id}`}
              onClick={() => setTab(id)}
              className="relic-tab !h-[28px] !px-2 !text-[12px]"
            >
              {label}
            </button>
          );
        })}
      </div>

      <pre
        data-testid="mcp-snippet-code"
        className="relic-scroll mb-2 max-h-[112px] overflow-auto whitespace-pre-wrap break-all rounded-[10px] p-2.5 font-mono text-[10.5px] leading-[15px]"
        style={{
          backgroundColor: 'var(--relic-field-bg, rgba(128,128,128,0.08))',
          border: '1px solid var(--relic-hairline)',
          color: 'var(--relic-text-primary)',
        }}
      >
        <code>{bundle.snippets[tab]}</code>
      </pre>

      <p className="mb-2.5 text-[11px] leading-[15px]" style={{ color: 'var(--relic-text-secondary)' }}>
        {bundle.hints[tab]}
      </p>

      {/* Quick install / copy / download .mcp.json actions */}
      <div className="mb-3 flex items-center gap-1.5">
        <button
          type="button"
          data-testid="mcp-copy-snippet"
          onClick={() => void copyText('snippet', bundle.snippets[tab])}
          className="relic-btn flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[8px] px-2.5 text-[11.5px] font-medium"
          style={{
            border: '1px solid var(--relic-hairline-strong)',
            color: 'var(--relic-text-primary)',
          }}
        >
          {copiedKey === 'snippet' ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
          <span>{copiedKey === 'snippet' ? 'Copied setup' : 'Copy setup'}</span>
        </button>

        {tab === 'cursor' ? (
          <a
            href={bundle.cursorInstallUrl}
            data-testid="mcp-install-cursor"
            className="relic-btn flex h-[28px] flex-1 items-center justify-center gap-1 rounded-[8px] px-2.5 text-[11.5px] font-medium no-underline"
            style={{
              border: '1px solid var(--relic-accent)',
              color: 'var(--relic-text-primary)',
            }}
          >
            Add to Cursor
          </a>
        ) : (
          <button
            type="button"
            data-testid="mcp-download-json"
            onClick={downloadMcpJson}
            className="relic-btn flex h-[28px] shrink-0 items-center justify-center gap-1.5 rounded-[8px] px-2.5 text-[11.5px] font-medium"
            style={{
              border: '1px solid var(--relic-hairline-strong)',
              color: 'var(--relic-text-secondary)',
            }}
            title="Download project-level .mcp.json for Claude Code, Cursor, or VS Code"
          >
            {copiedKey === 'mcp-json' ? <CheckIcon size={13} /> : <ExportIcon size={13} />}
            <span>{copiedKey === 'mcp-json' ? 'Saved' : '.mcp.json'}</span>
          </button>
        )}
      </div>

      {/* Collapsible Scoped Client Access & Token Control */}
      <div className="mb-2.5 rounded-[10px]" style={{ border: '1px solid var(--relic-hairline)' }}>
        <button
          type="button"
          data-testid="mcp-access-toggle"
          aria-expanded={accessOpen}
          onClick={() => setAccessOpen((v) => !v)}
          className="flex w-full items-center justify-between px-2.5 py-2 text-left text-[11.5px] font-medium"
          style={{ color: 'var(--relic-text-primary)' }}
        >
          <span>Agent access & tokens</span>
          <span className="tabular font-mono text-[10.5px]" style={{ color: 'var(--relic-text-secondary)' }}>
            {activeClients.length > 0 ? `${activeClients.length} active` : 'Manage'}
          </span>
        </button>
        {accessOpen && (
          <div
            data-testid="mcp-access-panel"
            className="flex flex-col gap-2 px-2.5 pb-2.5 pt-2"
            style={{ borderTop: '1px solid var(--relic-hairline)' }}
          >
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newClientName}
                onChange={(e) => setNewClientName(e.target.value)}
                placeholder="Agent name (e.g. Claude)"
                aria-label="Agent client name"
                data-testid="mcp-client-name-input"
                className="h-[28px] min-w-0 flex-1 rounded-[7px] px-2 text-[11.5px] outline-none"
                style={{
                  backgroundColor: 'var(--relic-field-bg, rgba(128,128,128,0.08))',
                  border: '1px solid var(--relic-hairline)',
                  color: 'var(--relic-text-primary)',
                }}
              />
              <select
                value={newClientScope}
                onChange={(e) => setNewClientScope(e.target.value as McpClientScope)}
                aria-label="Agent permission scope"
                data-testid="mcp-client-scope-select"
                className="h-[28px] rounded-[7px] px-1.5 text-[11px] outline-none"
                style={{
                  backgroundColor: 'var(--relic-field-bg, rgba(128,128,128,0.08))',
                  border: '1px solid var(--relic-hairline)',
                  color: 'var(--relic-text-primary)',
                }}
              >
                <option value="read">Read</option>
                <option value="write">Write</option>
                <option value="admin">Admin</option>
              </select>
              <button
                type="button"
                onClick={() => void handleIssueToken()}
                data-testid="mcp-issue-token-btn"
                className="relic-btn h-[28px] shrink-0 rounded-[7px] px-2.5 text-[11px] font-medium"
                style={{
                  border: '1px solid var(--relic-hairline-strong)',
                  color: 'var(--relic-text-primary)',
                }}
              >
                Issue
              </button>
            </div>

            {issuedToken && (
              <div
                data-testid="mcp-issued-token-box"
                className="flex items-center justify-between gap-1.5 rounded-[8px] px-2 py-1.5"
                style={{
                  backgroundColor: 'var(--relic-field-bg, rgba(128,128,128,0.1))',
                  border: '1px solid var(--relic-hairline-strong)',
                }}
              >
                <span className="min-w-0 flex-1 truncate font-mono text-[10.5px]">
                  {issuedToken.token}
                </span>
                <button
                  type="button"
                  onClick={() => void copyText('issued-token', issuedToken.token)}
                  className="relic-btn shrink-0 rounded-[6px] px-1.5 py-0.5 text-[10.5px] font-medium"
                  style={{ color: 'var(--relic-text-primary)' }}
                >
                  {copiedKey === 'issued-token' ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}

            {accessError && (
              <p className="text-[11px]" style={{ color: 'var(--relic-danger, #d9534f)' }}>
                {accessError}
              </p>
            )}

            {clients.length > 0 && (
              <ul className="flex flex-col gap-1" data-testid="mcp-clients-list">
                {clients.slice(0, 6).map((cli) => (
                  <li
                    key={cli.id}
                    className="flex items-center justify-between gap-2 text-[11px]"
                    style={{ color: 'var(--relic-text-secondary)' }}
                  >
                    <span className="min-w-0 truncate" style={{ color: 'var(--relic-text-primary)' }}>
                      {cli.name} · <span className="font-mono text-[10px]">{cli.scope}</span>
                    </span>
                    {cli.revokedAt ? (
                      <span className="font-mono text-[10px]">Revoked</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleRevoke(cli.id)}
                        data-testid={`mcp-revoke-${cli.id}`}
                        className="relic-btn shrink-0 rounded-[6px] px-1.5 py-0.5 text-[10.5px]"
                        style={{
                          border: '1px solid var(--relic-hairline)',
                          color: 'var(--relic-text-secondary)',
                        }}
                      >
                        Revoke
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {(activeOps.length > 0 || onUndoAgent) && (
              <div className="flex items-center gap-1.5 pt-1" style={{ borderTop: '1px solid var(--relic-hairline)' }}>
                {activeOps.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleInterrupt()}
                    data-testid="mcp-interrupt-btn"
                    className="relic-btn h-[26px] flex-1 rounded-[7px] px-2 text-[11px] font-medium"
                    style={{
                      border: '1px solid var(--relic-hairline-strong)',
                      color: 'var(--relic-text-primary)',
                    }}
                  >
                    Interrupt ({activeOps.length})
                  </button>
                )}
                {onUndoAgent && (
                  <button
                    type="button"
                    onClick={onUndoAgent}
                    data-testid="mcp-undo-agent-btn"
                    className="relic-btn h-[26px] flex-1 rounded-[7px] px-2 text-[11px] font-medium"
                    style={{
                      border: '1px solid var(--relic-hairline-strong)',
                      color: 'var(--relic-text-primary)',
                    }}
                  >
                    Undo last action
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Desktop-only OS Credential Manager for optional cloud provider keys */}
      {desktop && (
        <div className="mb-2.5 rounded-[10px]" style={{ border: '1px solid var(--relic-hairline)' }}>
          <button
            type="button"
            data-testid="mcp-keys-toggle"
            aria-expanded={keysOpen}
            onClick={() => setKeysOpen((v) => !v)}
            className="flex w-full items-center justify-between px-2.5 py-2 text-left text-[11.5px] font-medium"
            style={{ color: 'var(--relic-text-primary)' }}
          >
            <span>Cloud provider keys</span>
            <span className="font-mono text-[10.5px]" style={{ color: 'var(--relic-text-secondary)' }}>
              OS vault
            </span>
          </button>
          {keysOpen && (
            <div
              className="flex flex-col gap-2 px-2.5 pb-2.5 pt-2"
              style={{ borderTop: '1px solid var(--relic-hairline)' }}
            >
              <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--relic-text-secondary)' }}>
                <span>Anthropic: {credStatus?.anthropicConfigured ? 'Stored' : 'Not set'}</span>
                {credStatus?.anthropicConfigured && (
                  <button
                    type="button"
                    onClick={() => void handleClearKey('anthropic')}
                    className="relic-btn rounded-[6px] px-1.5 py-0.5 text-[10.5px]"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--relic-text-secondary)' }}>
                <span>OpenAI: {credStatus?.openaiConfigured ? 'Stored' : 'Not set'}</span>
                {credStatus?.openaiConfigured && (
                  <button
                    type="button"
                    onClick={() => void handleClearKey('openai')}
                    className="relic-btn rounded-[6px] px-1.5 py-0.5 text-[10.5px]"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <select
                  value={keyProvider}
                  onChange={(e) => setKeyProvider(e.target.value as 'anthropic' | 'openai')}
                  aria-label="Cloud provider"
                  className="h-[28px] rounded-[7px] px-1.5 text-[11px] outline-none"
                  style={{
                    backgroundColor: 'var(--relic-field-bg, rgba(128,128,128,0.08))',
                    border: '1px solid var(--relic-hairline)',
                    color: 'var(--relic-text-primary)',
                  }}
                >
                  <option value="anthropic">Anthropic</option>
                  <option value="openai">OpenAI</option>
                </select>
                <input
                  type="password"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  placeholder="Paste key…"
                  aria-label="Provider API key"
                  className="h-[28px] min-w-0 flex-1 rounded-[7px] px-2 text-[11px] outline-none"
                  style={{
                    backgroundColor: 'var(--relic-field-bg, rgba(128,128,128,0.08))',
                    border: '1px solid var(--relic-hairline)',
                    color: 'var(--relic-text-primary)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => void handleSaveKey()}
                  className="relic-btn h-[28px] shrink-0 rounded-[7px] px-2.5 text-[11px] font-medium"
                  style={{
                    border: '1px solid var(--relic-hairline-strong)',
                    color: 'var(--relic-text-primary)',
                  }}
                >
                  Save
                </button>
              </div>
              {keyNotice && (
                <p className="text-[10.5px]" style={{ color: 'var(--relic-text-secondary)' }}>
                  {keyNotice}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Collapsible MCP Tools reference (Progressive Context + 3D CAD + Live Canvas + Critique Pins) */}
      <div className="mb-3 rounded-[10px]" style={{ border: '1px solid var(--relic-hairline)' }}>
        <button
          type="button"
          data-testid="mcp-tools-toggle"
          aria-expanded={toolsOpen}
          onClick={() => setToolsOpen((v) => !v)}
          className="flex w-full items-center justify-between px-2.5 py-2 text-left text-[11.5px] font-medium"
          style={{ color: 'var(--relic-text-primary)' }}
        >
          <span>Tools & 3D CAD grammar</span>
          <span
            className="tabular font-mono text-[10.5px]"
            style={{ color: 'var(--relic-text-secondary)' }}
          >
            {toolsOpen ? 'Hide' : '29 tools'}
          </span>
        </button>
        {toolsOpen && (
          <div
            data-testid="mcp-tools-list"
            className="relic-scroll flex max-h-[196px] flex-col gap-2.5 overflow-y-auto overscroll-contain px-2.5 pb-2.5 pt-1"
            style={{ borderTop: '1px solid var(--relic-hairline)' }}
          >
            {RELIC_MCP_TOOL_GROUPS.map((grp) => (
              <div key={grp.group}>
                <div
                  className="mb-1 text-[10px] font-medium uppercase tracking-[0.04em]"
                  style={{ color: 'var(--relic-text-secondary)' }}
                >
                  {grp.group}
                </div>
                <ul className="flex flex-col gap-1">
                  {grp.tools.map((t) => (
                    <li key={t.name} className="flex flex-col">
                      <code
                        className="font-mono text-[10.5px]"
                        style={{ color: 'var(--relic-text-primary)' }}
                      >
                        {t.name}
                      </code>
                      <span
                        className="text-[10.5px] leading-[14px]"
                        style={{ color: 'var(--relic-text-secondary)' }}
                      >
                        {t.note}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div
              className="pt-1.5 font-mono text-[10px] leading-[14px]"
              style={{
                borderTop: '1px solid var(--relic-hairline)',
                color: 'var(--relic-text-secondary)',
              }}
            >
              Resources: relic://canvas/cad · /comments · /taste-kit
            </div>
          </div>
        )}
      </div>

      {/* Live real JSON-RPC MCP pipeline triggers */}
      <div className="flex flex-col gap-1.5">
        {onRunCadPipeline && (
          <Button
            type="button"
            variant="filled"
            disabled={runningPipeline}
            onClick={() => void handleRunCad()}
            data-testid="mcp-run-cad-pipeline"
            className="relic-card-cta !h-[34px] w-full justify-center gap-1.5 !text-[12.5px]"
          >
            <CubeCadIcon size={14} />
            <span>{runningPipeline ? 'Compiling 3D CAD…' : 'Run 3D CAD studio (Arrakis)'}</span>
          </Button>
        )}
        <Button
          type="button"
          variant="plain"
          disabled={runningPipeline}
          onClick={() => void handleRun()}
          data-testid="mcp-run-pipeline"
          className="relic-card-cta !h-[32px] w-full justify-center !text-[12px]"
          style={{ border: '1px solid var(--relic-hairline-strong)' }}
        >
          {runningPipeline ? 'Building via MCP…' : 'Run live website MCP pipeline'}
        </Button>
      </div>

      {/* Recent real MCP tool activity (only shown after real calls) */}
      {activity.length > 0 && (
        <div className="mt-3 pt-2.5" style={{ borderTop: '1px solid var(--relic-hairline)' }}>
          <div
            className="mb-1.5 text-[11px] font-medium"
            style={{ color: 'var(--relic-text-secondary)' }}
          >
            Recent agent actions
          </div>
          <ul className="flex flex-col gap-1" data-testid="mcp-activity-list">
            {activity.slice(0, 3).map((entry) => (
              <li
                key={entry.id}
                className="flex items-center justify-between gap-2 text-[11.5px]"
                style={{ color: 'var(--relic-text-secondary)' }}
              >
                <span className="min-w-0 truncate" style={{ color: 'var(--relic-text-primary)' }}>
                  {entry.summary}
                </span>
                <span className="shrink-0 font-mono text-[10.5px]">{entry.agent}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Glass>
  );
}

export default McpPopover;
