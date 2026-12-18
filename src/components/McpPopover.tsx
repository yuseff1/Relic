import { useMemo, useState } from 'react';
import { Button, Glass } from './RelicPrimitives';
import { CheckIcon, CloseIcon, CopyIcon, CubeCadIcon, ExportIcon } from '../icons/RelicIcons';
import type { McpActivityEntry } from '../server/mcpServer';
import {
  buildMcpClientConfigs,
  RELIC_MCP_TOOL_GROUPS,
  type McpClientId,
} from '../core/mcpClients';

export interface McpPopoverProps {
  endpoint: string;
  connected: boolean;
  activity: McpActivityEntry[];
  runningPipeline: boolean;
  onRunPipeline: () => Promise<boolean>;
  onRunCadPipeline?: () => Promise<boolean>;
  onClose: () => void;
}

const CLIENT_TABS: readonly { id: McpClientId; label: string }[] = [
  { id: 'claude', label: 'Claude' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'codex', label: 'Codex' },
  { id: 'desktop', label: 'Desktop' },
];

export function McpPopover({
  endpoint,
  connected,
  activity,
  runningPipeline,
  onRunPipeline,
  onRunCadPipeline,
  onClose,
}: McpPopoverProps) {
  const [tab, setTab] = useState<McpClientId>('claude');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);

  const bundle = useMemo(() => buildMcpClientConfigs(endpoint), [endpoint]);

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

  const handleRun = async () => {
    const ok = await onRunPipeline();
    if (ok) onClose();
  };

  const handleRunCad = async () => {
    if (!onRunCadPipeline) return;
    const ok = await onRunCadPipeline();
    if (ok) onClose();
  };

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
        Connect Claude Code, Cursor, Codex, or Claude Desktop to build live website windows, parametric 3D CAD models, sketches, and linked lines on this canvas.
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

      {/* Client selector tabs */}
      <div role="tablist" aria-label="MCP client setup" className="relic-tablist mb-2 w-full">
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
              className="relic-tab flex-1"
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

      {/* Collapsible MCP Tools reference (3D CAD + Live Canvas + Critique Pins) */}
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
            {toolsOpen ? 'Hide' : '19 tools'}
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
