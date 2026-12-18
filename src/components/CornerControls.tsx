import type { LibrarySession } from '../hooks/useLibrarySession';
import { useFolderImport } from '../hooks/useFolderImport';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Button, Glass } from './RelicPrimitives';
import type { SpatialFolder, Workspace } from '../types/relic';
import { GlassButton } from './liquid-glass/glass-button';
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from './liquid-glass/glass-button-group';
import { getRelicGlassOptics, getRelicGlassTint } from './liquid-glass/glass-presets';
import {
  AgentMcpIcon,
  ArrangeIcon,
  CaptureIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  CloseIcon,
  ExportIcon,
  FitIcon,
  FolderIcon,
  ImageIcon,
  ImportIcon,
  KeyboardIcon,
  MinusIcon,
  MoonIcon,
  NoteIcon,
  PlusIcon,
  RedoIcon,
  RelicMarkIcon,
  SunIcon,
  TypographyIcon,
  UndoIcon,
} from '../icons/RelicIcons';
import type { CanvasTheme } from '../canvas/CanvasEngine';
import type { McpActivityEntry } from '../server/mcpServer';

import type { SharedBoardSnapshot } from '../core/boardShare';

const Atlas = lazy(() => import('../atlas/Atlas'));
const LazyMcpPopover = lazy(() => import('./McpPopover'));
const LazyShareBoardPopover = lazy(() => import('./ShareBoardPopover'));
const atlasFlag = 'relic.atlas.preview';

interface CornerControlsProps {
  theme: CanvasTheme;
  onToggleTheme: () => void;
  folderSession: LibrarySession;
  folderCamera: React.RefObject<{ x: number; y: number }>;
  workspaces: Workspace[];
  activeWorkspace: Workspace;
  demoWorkspace: Workspace;
  folderPath: SpatialFolder[];
  itemCount: number;
  zoomPercent: number;
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;
  captureOpen: boolean;
  onCaptureOpenChange: (open: boolean) => void;
  onSelectWorkspace: (workspaceId: string) => void;
  onCreateWorkspace: (name: string) => void;
  onNavigateUp: () => void;
  onCreateFolder: (name: string, description?: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onTidyArrange: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onZoomFit: () => void;
  onCaptureUrl: (url: string) => { ok: boolean; error?: string };
  onCaptureFiles: (files: FileList) => void;
  onCaptureNote: (title: string, body: string) => void;
  onCaptureTypography: (family: string, glyph: string, line: string, styleVariant: 'sans' | 'serif' | 'mono') => void;
  onExportLibrary: () => void;
  onImportLibrary: (file: File) => void;
  mcp?: {
    endpoint: string;
    connected: boolean;
    activity: McpActivityEntry[];
    runningPipeline: boolean;
    onRunPipeline: () => Promise<boolean>;
    onRunCadPipeline?: () => Promise<boolean>;
    onUndoAgent?: () => void;
  };
  share?: {
    defaultTitle: string;
    cadCount: number;
    connectionCount: number;
    onPublish: (title: string) => Promise<{ ok: true; slug: string; url: string; snapshot: SharedBoardSnapshot } | { ok: false; error: string }>;
    onPreviewShared: (snapshot: SharedBoardSnapshot) => void;
  };
}

type CaptureTab = 'link' | 'note' | 'folder' | 'type';

export function CornerControls({
  theme,
  onToggleTheme,
  folderSession,
  folderCamera,
  workspaces,
  activeWorkspace,
  demoWorkspace,
  folderPath,
  itemCount,
  zoomPercent,
  canUndo,
  canRedo,
  hasSelection,
  captureOpen,
  onCaptureOpenChange,
  onSelectWorkspace,
  onCreateWorkspace,
  onNavigateUp,
  onCreateFolder,
  onUndo,
  onRedo,
  onTidyArrange,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onZoomFit,
  onCaptureUrl,
  onCaptureFiles,
  onCaptureNote,
  onCaptureTypography,
  onExportLibrary,
  onImportLibrary,
  mcp,
  share,
}: CornerControlsProps) {
  const glassTint = getRelicGlassTint(theme);
  const glassOptics = getRelicGlassOptics(theme);
  const folderImport = useFolderImport(folderSession, folderCamera, onCaptureOpenChange);
  const [atlasEnabled, enableAtlas] = useState(() => localStorage.getItem(atlasFlag) === '1');
  const [atlasOpen, openAtlas] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsError, setNewWsError] = useState('');

  const [captureTab, setCaptureTab] = useState<CaptureTab>('link');
  const [urlValue, setUrlValue] = useState('');
  const [urlError, setUrlError] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [folderName, setFolderName] = useState('');
  const [typeFamily, setTypeFamily] = useState('Neue Haas Grotesk');
  const [typeGlyph, setTypeGlyph] = useState('Aa');
  const [typeLine, setTypeLine] = useState('Quiet precision in spatial memory');
  const [typeVariant, setTypeVariant] = useState<'sans' | 'serif' | 'mono'>('sans');

  const wsTriggerWrapRef = useRef<HTMLDivElement | null>(null);
  const wsPopoverRef = useRef<HTMLDivElement | null>(null);
  const captureTriggerWrapRef = useRef<HTMLDivElement | null>(null);
  const capturePopoverRef = useRef<HTMLDivElement | null>(null);
  const shortcutsTriggerWrapRef = useRef<HTMLDivElement | null>(null);
  const shortcutsPopoverRef = useRef<HTMLDivElement | null>(null);
  const mcpPopoverRef = useRef<HTMLDivElement | null>(null);
  const sharePopoverRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const noteInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const typeInputRef = useRef<HTMLInputElement | null>(null);

  const focusInside = (wrap: HTMLDivElement | null) => {
    const btn = wrap?.querySelector<HTMLButtonElement>('button');
    btn?.focus();
  };

  // Close popovers on outside click or Escape, restoring focus to their trigger
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        wsOpen &&
        !wsPopoverRef.current?.contains(target) &&
        !wsTriggerWrapRef.current?.contains(target)
      ) {
        setWsOpen(false);
      }
      if (
        captureOpen &&
        !capturePopoverRef.current?.contains(target) &&
        !captureTriggerWrapRef.current?.contains(target)
      ) {
        onCaptureOpenChange(false);
      }
      if (
        shortcutsOpen &&
        !shortcutsPopoverRef.current?.contains(target) &&
        !shortcutsTriggerWrapRef.current?.contains(target)
      ) {
        setShortcutsOpen(false);
      }
      if (
        mcpOpen &&
        !mcpPopoverRef.current?.contains(target) &&
        !shortcutsTriggerWrapRef.current?.contains(target)
      ) {
        setMcpOpen(false);
      }
      if (
        shareOpen &&
        !sharePopoverRef.current?.contains(target) &&
        !shortcutsTriggerWrapRef.current?.contains(target)
      ) {
        setShareOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        if (
          !target ||
          (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA' && !target.isContentEditable)
        ) {
          e.preventDefault();
          setShortcutsOpen((v) => !v);
          setMcpOpen(false);
          setShareOpen(false);
          setWsOpen(false);
          onCaptureOpenChange(false);
          return;
        }
      }
      if (e.key !== 'Escape') return;
      if (wsOpen) {
        e.stopPropagation();
        setWsOpen(false);
        focusInside(wsTriggerWrapRef.current);
      } else if (captureOpen) {
        e.stopPropagation();
        onCaptureOpenChange(false);
        focusInside(captureTriggerWrapRef.current);
      } else if (shareOpen) {
        e.stopPropagation();
        setShareOpen(false);
        shortcutsTriggerWrapRef.current?.querySelector<HTMLButtonElement>('[data-testid="share-trigger"]')?.focus();
      } else if (mcpOpen) {
        e.stopPropagation();
        setMcpOpen(false);
        const btn = shortcutsTriggerWrapRef.current?.querySelector<HTMLButtonElement>(
          '[data-testid="mcp-trigger"]',
        );
        btn?.focus();
      } else if (shortcutsOpen) {
        e.stopPropagation();
        setShortcutsOpen(false);
        const btn = shortcutsTriggerWrapRef.current?.querySelector<HTMLButtonElement>(
          '[data-testid="shortcuts-trigger"]',
        );
        btn?.focus();
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [wsOpen, captureOpen, shortcutsOpen, mcpOpen, shareOpen, onCaptureOpenChange]);

  useEffect(() => {
    if (!captureOpen) {
      setCaptureTab('link');
      setUrlError('');
      return;
    }
    const target =
      captureTab === 'link'
        ? urlInputRef.current
        : captureTab === 'note'
          ? noteInputRef.current
          : captureTab === 'folder'
            ? folderInputRef.current
            : typeInputRef.current;
    requestAnimationFrame(() => target?.focus());
  }, [captureOpen, captureTab]);

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onCaptureUrl(urlValue);
    if (!res.ok) {
      setUrlError(res.error || 'Enter a valid web address.');
      urlInputRef.current?.focus();
      return;
    }
    setUrlValue('');
    setUrlError('');
    onCaptureOpenChange(false);
  };

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() && !noteBody.trim()) return;
    onCaptureNote(noteTitle.trim() || 'Untitled note', noteBody.trim());
    setNoteTitle('');
    setNoteBody('');
    onCaptureOpenChange(false);
  };

  const handleFolderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderName.trim()) return;
    onCreateFolder(folderName.trim());
    setFolderName('');
    onCaptureOpenChange(false);
  };

  const handleTypeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!typeFamily.trim()) return;
    onCaptureTypography(
      typeFamily.trim(),
      typeGlyph.trim() || 'Aa',
      typeLine.trim() || 'The quick brown fox jumps over the lazy dog',
      typeVariant,
    );
    onCaptureOpenChange(false);
  };

  const handleCreateWsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newWsName.trim();
    if (!clean) {
      setNewWsError('Enter a name for the workspace.');
      return;
    }
    onCreateWorkspace(clean);
    setNewWsName('');
    setNewWsError('');
    setWsOpen(false);
  };

  return (
    <>
      <input ref={folderImport.input} type="file" hidden multiple {...{ webkitdirectory: '' }}
        onChange={event => folderImport.fromInput(event.currentTarget.files)} />
      {/* Hidden native file inputs for media import & portable JSON restore */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onCaptureFiles(e.target.files);
            e.target.value = '';
            onCaptureOpenChange(false);
          }
        }}
      />
      <input
        ref={backupInputRef}
        type="file"
        accept=".ndjson,.json,application/x-ndjson,application/json"
        tabIndex={-1}
        aria-hidden="true"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            onImportLibrary(file);
            e.target.value = '';
            setWsOpen(false);
          }
        }}
      />

      {/* TOP LEFT: Liquid Glass Workspace Switcher + Minimal Nested Folder Back Control */}
      <div
        className="fixed z-30"
        style={{
          top: 'calc(var(--edge-inset) + env(safe-area-inset-top, 0px))',
          left: 'calc(var(--edge-inset) + env(safe-area-inset-left, 0px))',
        }}
      >
        <div className="flex items-center gap-2">
          <div ref={wsTriggerWrapRef}>
            <GlassButton
              material="clear"
              size="md"
              tint={glassTint}
              optics={glassOptics}
              pull={false}
              onClick={() => {
                setWsOpen((v) => !v);
                onCaptureOpenChange(false);
                setShortcutsOpen(false);
              }}
              aria-expanded={wsOpen}
              aria-haspopup="dialog"
              aria-label={`Workspace: ${activeWorkspace.name}`}
              data-testid="workspace-trigger"
              className="!h-[40px] !ps-3 !pe-3 !font-medium text-[var(--relic-text-primary)]"
            >
              <span className="inline-flex items-center gap-2">
                <RelicMarkIcon
                  size={17}
                  active={Boolean(activeWorkspace.isDemo)}
                  style={{
                    color: activeWorkspace.isDemo ? 'var(--relic-text-primary)' : 'var(--relic-text-secondary)',
                  }}
                />
                <span className="max-w-[140px] truncate">{activeWorkspace.name}</span>
                {itemCount > 0 && folderPath.length <= 1 && (
                  <span
                    className="tabular text-[12px] font-normal"
                    style={{ color: 'var(--relic-text-secondary)' }}
                  >
                    {itemCount}
                  </span>
                )}
                <ChevronDownIcon size={15} style={{ color: 'var(--relic-text-secondary)' }} />
              </span>
            </GlassButton>
          </div>

          {folderPath.length > 1 && (
            <GlassButton
              material="clear"
              size="md"
              tint={glassTint}
              optics={glassOptics}
              pull={false}
              onClick={onNavigateUp}
              aria-label={`Back to ${folderPath[folderPath.length - 2]?.name ?? 'parent folder'}`}
              title={`Back to ${folderPath[folderPath.length - 2]?.name ?? 'parent'} (⌥↑)`}
              data-testid="folder-back-button"
              className="!h-[40px] !ps-2.5 !pe-3.5 !font-medium text-[var(--relic-text-primary)]"
            >
              <span className="inline-flex items-center gap-1.5" data-testid="folder-breadcrumb">
                <ChevronLeftIcon size={15} style={{ color: 'var(--relic-text-secondary)' }} />
                <span className="max-w-[160px] truncate">{folderPath[folderPath.length - 1]?.name}</span>
                {itemCount > 0 && (
                  <span
                    className="tabular text-[12px] font-normal"
                    style={{ color: 'var(--relic-text-secondary)' }}
                  >
                    {itemCount}
                  </span>
                )}
              </span>
            </GlassButton>
          )}
        </div>

        {wsOpen && (
          <div
            ref={wsPopoverRef}
            role="dialog"
            aria-label="Workspaces and library backup"
            style={{ transformOrigin: 'top left' }}
            className="relic-enter mt-2.5 w-[280px]"
          >
            <Glass variant="regular" className="relic-glass-card p-4 text-[var(--relic-text-primary)]">
              <div
                className="px-2 pb-1.5 text-[12px] font-medium"
                style={{ color: 'var(--relic-text-secondary)' }}
              >
                Library workspaces
              </div>
              <div className="flex flex-col gap-0.5">
                {workspaces.map((ws) => {
                  const isActive = ws.id === activeWorkspace.id;
                  return (
                    <button
                      key={ws.id}
                      type="button"
                      onClick={() => {
                        onSelectWorkspace(ws.id);
                        setWsOpen(false);
                      }}
                      className="relic-btn flex min-h-[36px] w-full items-center justify-between gap-2 rounded-[12px] px-2.5 text-start text-[14px]"
                      style={{
                        backgroundColor: isActive ? 'var(--relic-active-bg)' : 'transparent',
                        color: 'var(--relic-text-primary)',
                      }}
                    >
                      <span className="min-w-0 truncate">{ws.name}</span>
                      {isActive && <CheckIcon size={15} style={{ color: 'var(--relic-text-primary)' }} />}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleCreateWsSubmit} className="mt-2.5 flex items-center gap-2">
                <label htmlFor="new-ws-input" className="sr-only">
                  New workspace name
                </label>
                <input
                  id="new-ws-input"
                  type="text"
                  value={newWsName}
                  onChange={(e) => {
                    setNewWsName(e.target.value);
                    if (newWsError) setNewWsError('');
                  }}
                  placeholder="New workspace"
                  aria-invalid={Boolean(newWsError)}
                  className="relic-field h-[34px] min-w-0 flex-1 px-3 text-[16px] sm:text-[13px] outline-none"
                />
                <button
                  type="submit"
                  aria-label="Create workspace"
                  className="relic-btn flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[12px]"
                  style={{
                    backgroundColor: 'var(--relic-active-bg)',
                    color: 'var(--relic-text-primary)',
                  }}
                >
                  <PlusIcon size={16} />
                </button>
              </form>
              {newWsError && (
                <p className="mt-1.5 px-1 text-[12px]" style={{ color: 'var(--relic-error)' }}>
                  {newWsError}
                </p>
              )}

              <div className="my-3 h-px" style={{ backgroundColor: 'var(--relic-hairline)' }} />

              <div
                className="px-2 pb-1 text-[12px] font-medium"
                style={{ color: 'var(--relic-text-secondary)' }}
              >
                Separate fixture canvas
              </div>
              <button
                type="button"
                onClick={() => {
                  onSelectWorkspace(demoWorkspace.id);
                  setWsOpen(false);
                }}
                data-testid="open-demo-studio"
                className="relic-btn flex min-h-[36px] w-full items-center justify-between gap-2 rounded-[12px] px-2.5 text-start text-[14px]"
                style={{
                  backgroundColor: activeWorkspace.isDemo ? 'var(--relic-active-bg)' : 'transparent',
                  color: 'var(--relic-text-primary)',
                }}
              >
                <span className="truncate">{demoWorkspace.name}</span>
                {activeWorkspace.isDemo ? (
                  <CheckIcon size={15} style={{ color: 'var(--relic-text-primary)' }} />
                ) : (
                  <span className="text-[12px]" style={{ color: 'var(--relic-text-secondary)' }}>
                    8 fixtures
                  </span>
                )}
              </button>

              <div className="my-3 h-px" style={{ backgroundColor: 'var(--relic-hairline)' }} />

              <div className="flex flex-col gap-0.5">
                <button type="button" role="switch" aria-checked={atlasEnabled} data-testid="atlas-toggle"
                  className="relic-btn flex min-h-[36px] items-center justify-between px-2.5 text-[13px]"
                  onClick={() => {
                    localStorage.setItem(atlasFlag, atlasEnabled ? '0' : '1');
                    if (atlasEnabled) void import('../atlas/Atlas').then(m=>m.clearAtlas());
                    enableAtlas(!atlasEnabled);
                  }}>
                  Atlas preview <span aria-hidden="true">{atlasEnabled ? 'On' : 'Off'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onExportLibrary();
                    setWsOpen(false);
                  }}
                  className="relic-btn flex min-h-[34px] w-full items-center gap-2 rounded-[12px] px-2.5 text-[13px]"
                  style={{ color: 'var(--relic-text-secondary)' }}
                >
                  <ExportIcon size={15} />
                  <span>Export library backup</span>
                </button>
                <button
                  type="button"
                  onClick={() => backupInputRef.current?.click()}
                  className="relic-btn flex min-h-[34px] w-full items-center gap-2 rounded-[12px] px-2.5 text-[13px]"
                  style={{ color: 'var(--relic-text-secondary)' }}
                >
                  <ImportIcon size={15} />
                  <span>Import backup</span>
                </button>
              </div>
            </Glass>
          </div>
        )}
      </div>

      {atlasOpen && <Suspense fallback={null}>
        <Atlas items={folderSession.items} exit={() => openAtlas(false)}/>
      </Suspense>}
      {/* TOP RIGHT: Liquid Glass Action Toolbar (Undo, Redo, Tidy, Shortcuts) */}
      <div
        ref={shortcutsTriggerWrapRef}
        className="fixed z-30 flex items-center gap-2"
        style={{
          top: 'calc(var(--edge-inset) + env(safe-area-inset-top, 0px))',
          right: 'calc(var(--edge-inset) + env(safe-area-inset-right, 0px))',
        }}
      >
        {atlasEnabled && !activeWorkspace.isDemo && folderSession.items.some(item => item.kind === 'image') && (
          <Button data-testid="atlas-open" onClick={() => {setWsOpen(false);onCaptureOpenChange(false);openAtlas(true);}}>Atlas</Button>
        )}
        <GlassButtonGroup
          aria-label="Canvas history, layout, and appearance actions"
          material="clear"
          size="md"
          tint={glassTint}
          optics={glassOptics}
          className="text-[var(--relic-text-primary)]"
        >
          <GlassButtonGroupItem
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo (Ctrl+Z)"
            title="Undo (Ctrl+Z)"
            data-testid="undo-button"
            className="!px-2 text-[var(--relic-text-primary)]"
          >
            <UndoIcon size={17} />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo (Ctrl+Shift+Z)"
            title="Redo (Ctrl+Shift+Z)"
            data-testid="redo-button"
            className="!px-2 text-[var(--relic-text-primary)]"
          >
            <RedoIcon size={17} />
          </GlassButtonGroupItem>

          <GlassButtonGroupSeparator />

          <GlassButtonGroupItem
            onClick={onTidyArrange}
            disabled={itemCount < 2}
            aria-label={hasSelection ? 'Tidy selected references' : 'Tidy canvas layout'}
            title={hasSelection ? 'Tidy selected references' : 'Tidy canvas layout'}
            data-testid="tidy-button"
            className="!px-2 text-[var(--relic-text-primary)]"
          >
            <ArrangeIcon size={17} />
          </GlassButtonGroupItem>

          <GlassButtonGroupItem
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to white theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Switch to white theme' : 'Switch to dark theme'}
            data-testid="theme-toggle"
            className="!px-2 text-[var(--relic-text-primary)]"
          >
            {theme === 'dark' ? <SunIcon size={17} /> : <MoonIcon size={17} />}
          </GlassButtonGroupItem>

          {mcp && (
            <GlassButtonGroupItem
              onClick={() => {
                setMcpOpen((v) => !v);
                setShareOpen(false);
                setShortcutsOpen(false);
                setWsOpen(false);
                onCaptureOpenChange(false);
              }}
              aria-expanded={mcpOpen}
              aria-haspopup="dialog"
              aria-label="Agent MCP server"
              title="Agent MCP server"
              data-testid="mcp-trigger"
              className="!ps-2 !pe-2.5 text-[12.5px] font-medium text-[var(--relic-text-primary)]"
            >
              <AgentMcpIcon size={16} active={mcpOpen || mcp.connected} />
              <span className="hidden sm:inline">MCP</span>
            </GlassButtonGroupItem>
          )}

          {share && (
            <GlassButtonGroupItem
              onClick={() => {
                setShareOpen((v) => !v);
                setMcpOpen(false);
                setShortcutsOpen(false);
                setWsOpen(false);
                onCaptureOpenChange(false);
              }}
              aria-expanded={shareOpen}
              aria-haspopup="dialog"
              aria-label="Share interactive board"
              title="Share interactive board link"
              data-testid="share-trigger"
              className="!ps-2 !pe-2.5 text-[12.5px] font-medium text-[var(--relic-text-primary)]"
            >
              <ExportIcon size={15} />
              <span className="hidden sm:inline">Share</span>
            </GlassButtonGroupItem>
          )}

          <GlassButtonGroupItem
            onClick={() => {
              setShortcutsOpen((v) => !v);
              setMcpOpen(false);
              setShareOpen(false);
              setWsOpen(false);
              onCaptureOpenChange(false);
            }}
            aria-expanded={shortcutsOpen}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            data-testid="shortcuts-trigger"
            className="!hidden sm:!inline-flex !px-2 text-[var(--relic-text-primary)]"
          >
            <KeyboardIcon size={17} />
          </GlassButtonGroupItem>
        </GlassButtonGroup>

        {share && shareOpen && (
          <div
            ref={sharePopoverRef}
            role="dialog"
            aria-label="Share interactive board"
            style={{ transformOrigin: 'top right' }}
            className="relic-enter absolute top-[48px] right-0 w-[min(320px,calc(100vw-32px))]"
          >
            <Suspense fallback={null}>
              <LazyShareBoardPopover
                defaultTitle={share.defaultTitle}
                itemCount={itemCount}
                cadCount={share.cadCount}
                connectionCount={share.connectionCount}
                onPublish={share.onPublish}
                onPreviewShared={share.onPreviewShared}
                onClose={() => {
                  setShareOpen(false);
                  shortcutsTriggerWrapRef.current
                    ?.querySelector<HTMLButtonElement>('[data-testid="share-trigger"]')
                    ?.focus();
                }}
              />
            </Suspense>
          </div>
        )}

        {mcp && mcpOpen && (
          <div
            ref={mcpPopoverRef}
            role="dialog"
            aria-label="Agent MCP server"
            style={{ transformOrigin: 'top right' }}
            className="relic-enter absolute top-[48px] right-0 w-[min(340px,calc(100vw-32px))]"
          >
            <Suspense fallback={null}>
              <LazyMcpPopover
                endpoint={mcp.endpoint}
                connected={mcp.connected}
                activity={mcp.activity}
                runningPipeline={mcp.runningPipeline}
                onRunPipeline={mcp.onRunPipeline}
                onRunCadPipeline={mcp.onRunCadPipeline}
                onUndoAgent={mcp.onUndoAgent}
                onClose={() => {
                  setMcpOpen(false);
                  const btn = shortcutsTriggerWrapRef.current?.querySelector<HTMLButtonElement>(
                    '[data-testid="mcp-trigger"]',
                  );
                  btn?.focus();
                }}
              />
            </Suspense>
          </div>
        )}

        {shortcutsOpen && (
          <div
            ref={shortcutsPopoverRef}
            role="dialog"
            aria-label="Keyboard shortcuts"
            style={{ transformOrigin: 'top right' }}
            className="relic-enter absolute top-[48px] right-0 w-[280px]"
          >
            <Glass variant="regular" className="relic-glass-card p-4 text-[var(--relic-text-primary)]">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-[13px] font-medium" style={{ color: 'var(--relic-text-primary)' }}>
                  Shortcuts
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShortcutsOpen(false);
                    const btn = shortcutsTriggerWrapRef.current?.querySelector<HTMLButtonElement>(
                      '[data-testid="shortcuts-trigger"]',
                    );
                    btn?.focus();
                  }}
                  aria-label="Close shortcuts"
                  className="relic-btn flex h-7 w-7 items-center justify-center rounded-full"
                  style={{ color: 'var(--relic-text-secondary)' }}
                >
                  <CloseIcon size={15} />
                </button>
              </div>
              <dl className="grid grid-cols-[1fr_auto] gap-y-2 text-[12px]">
                {[
                  ['Context menu', 'Right-click'],
                  ['Multi-select', 'Shift / Ctrl + Click'],
                  ['Marquee select', 'Shift / Ctrl + Drag'],
                  ['Horizontal pan', 'Shift + Wheel'],
                  ['Zoom at cursor', 'Ctrl + Wheel'],
                  ['Link with lines', 'Drag port or L'],
                  ['Drop critique pin', 'C'],
                  ['Paste link or image', '⌘V / Ctrl+V'],
                  ['Save popover', 'N'],
                  ['Search prompt', '/'],
                  ['Fit all references', '0 or F'],
                  ['Inspect / Open folder', 'Enter'],
                  ['Undo / Redo', '⌘Z / ⇧⌘Z'],
                  ['Delete item or line', 'Backspace'],
                ].map(([action, keys]) => (
                  <div key={action} className="contents">
                    <dt style={{ color: 'var(--relic-text-secondary)' }}>{action}</dt>
                    <dd className="tabular font-medium" style={{ color: 'var(--relic-text-primary)' }}>
                      {keys}
                    </dd>
                  </div>
                ))}
              </dl>
            </Glass>
          </div>
        )}
      </div>

      {/* BOTTOM LEFT: Liquid Glass Save Control + Compact 20px/10px Quick-Capture Card */}
      <div
        className="fixed z-30"
        style={{
          bottom: 'calc(var(--edge-inset) + env(safe-area-inset-bottom, 0px))',
          left: 'calc(var(--edge-inset) + env(safe-area-inset-left, 0px))',
        }}
      >
        {captureOpen && (
          <div
            ref={capturePopoverRef}
            role="dialog"
            aria-label="Save a reference"
            style={{ transformOrigin: 'bottom left' }}
            className="relic-enter relic-compact-popover mb-2.5 w-[min(284px,calc(100vw-32px))]"
          >
            {/* Outer radius 20px = 10px inner control radius + 10px padding (exact concentric per better-ui) */}
            <Glass variant="regular" className="relic-glass-card p-2.5 text-[var(--relic-text-primary)]">
              {captureTab === 'link' && (
                <div>
                  <form onSubmit={handleUrlSubmit} className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <label htmlFor="capture-url-input" className="sr-only">
                        Web address
                      </label>
                      <input
                        id="capture-url-input"
                        ref={urlInputRef}
                        type="text"
                        value={urlValue}
                        onChange={(e) => {
                          setUrlValue(e.target.value);
                          if (urlError) setUrlError('');
                        }}
                        placeholder="Paste link…"
                        aria-invalid={Boolean(urlError)}
                        aria-describedby={urlError ? 'capture-url-error' : undefined}
                        data-testid="capture-url-input"
                        className="relic-field h-[34px] min-w-0 flex-1 px-2.5 text-[16px] sm:text-[13px] outline-none"
                      />
                      <Button
                        type="submit"
                        variant="filled"
                        aria-label="Save link"
                        title="Save link"
                        className="relic-card-cta !h-[34px] !w-[34px] !px-0 shrink-0 justify-center"
                        data-testid="capture-url-submit"
                      >
                        <PlusIcon size={15} />
                      </Button>
                    </div>
                    {urlError && (
                      <p
                        id="capture-url-error"
                        role="alert"
                        className="px-0.5 text-[12px] leading-4"
                        style={{ color: 'var(--relic-error)' }}
                      >
                        {urlError}
                      </p>
                    )}
                  </form>

                  <div className="mt-2 grid grid-cols-4 gap-1" role="group" aria-label="Other capture types">
                    <button
                      type="button"
                      data-testid="capture-tab-file"
                      onClick={() => fileInputRef.current?.click()}
                      className="relic-btn flex h-[30px] items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-1 text-[12px] font-medium"
                      style={{ color: 'var(--relic-text-secondary)' }}
                    >
                      <ImageIcon size={13} />
                      <span>File</span>
                    </button>
                    <button
                      type="button"
                      data-testid="capture-tab-note"
                      onClick={() => setCaptureTab('note')}
                      className="relic-btn flex h-[30px] items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-1 text-[12px] font-medium"
                      style={{ color: 'var(--relic-text-secondary)' }}
                    >
                      <NoteIcon size={13} />
                      <span>Note</span>
                    </button>
                    <button
                      type="button"
                      data-testid="capture-tab-folder"
                      onClick={() => setCaptureTab('folder')}
                      className="relic-btn flex h-[30px] items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-1 text-[12px] font-medium"
                      style={{ color: 'var(--relic-text-secondary)' }}
                    >
                      <FolderIcon size={13} />
                      <span>Folder</span>
                    </button>
                    <button
                      type="button"
                      data-testid="capture-tab-type"
                      onClick={() => setCaptureTab('type')}
                      className="relic-btn flex h-[30px] items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-1 text-[12px] font-medium"
                      style={{ color: 'var(--relic-text-secondary)' }}
                    >
                      <TypographyIcon size={13} />
                      <span>Type</span>
                    </button>
                  </div>
                </div>
              )}

              {captureTab !== 'link' && (
                <div className="mb-2 flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Back to quick save"
                    onClick={() => setCaptureTab('link')}
                    className="relic-btn flex h-6 w-6 items-center justify-center rounded-[8px]"
                    style={{ color: 'var(--relic-text-secondary)' }}
                  >
                    <ChevronLeftIcon size={14} />
                  </button>
                  <span className="text-[12px] font-medium" style={{ color: 'var(--relic-text-secondary)' }}>
                    {captureTab === 'note' ? 'Note' : captureTab === 'folder' ? 'Folder' : 'Type specimen'}
                  </span>
                </div>
              )}

              {captureTab === 'note' && (
                <form onSubmit={handleNoteSubmit} className="flex flex-col gap-2">
                  <label htmlFor="capture-note-title" className="sr-only">
                    Note heading
                  </label>
                  <input
                    id="capture-note-title"
                    ref={noteInputRef}
                    type="text"
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="Title"
                    className="relic-field h-[34px] px-2.5 text-[16px] sm:text-[13px] outline-none"
                  />
                  <label htmlFor="capture-note-body" className="sr-only">
                    Note details
                  </label>
                  <textarea
                    id="capture-note-body"
                    rows={2}
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    placeholder="Write a note…"
                    className="relic-field relic-scroll resize-none px-2.5 py-2 text-[16px] sm:text-[13px] leading-5 outline-none"
                  />
                  <div className="flex justify-end">
                    <Button type="submit" variant="filled" className="relic-card-cta !h-[30px] !px-3 !text-[12.5px]">
                      Save note
                    </Button>
                  </div>
                </form>
              )}

              {captureTab === 'folder' && (
                <form onSubmit={handleFolderSubmit} className="flex flex-col gap-2">
                  <label htmlFor="capture-folder-name" className="sr-only">
                    Folder name
                  </label>
                  <input
                    id="capture-folder-name"
                    ref={folderInputRef}
                    type="text"
                    value={folderName}
                    onChange={(e) => setFolderName(e.target.value)}
                    placeholder="Folder name"
                    data-testid="capture-folder-input"
                    className="relic-field h-[34px] px-2.5 text-[16px] sm:text-[13px] outline-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    {!activeWorkspace.isDemo ? (
                      <Button
                        type="button"
                        className="relic-card-cta !h-[30px] !px-2.5 !text-[12.5px]"
                        disabled={folderImport.busy}
                        data-testid="import-folder"
                        onClick={folderImport.choose}
                      >
                        {folderImport.busy ? 'Importing…' : 'Import…'}
                      </Button>
                    ) : (
                      <span />
                    )}
                    <Button
                      type="submit"
                      variant="filled"
                      className="relic-card-cta !h-[30px] !px-3 !text-[12.5px] shrink-0"
                      data-testid="capture-folder-submit"
                    >
                      Create
                    </Button>
                  </div>
                </form>
              )}

              {captureTab === 'type' && (
                <form onSubmit={handleTypeSubmit} className="flex flex-col gap-2">
                  <div className="grid grid-cols-[minmax(0,1fr)_54px] gap-1.5">
                    <label htmlFor="type-family" className="sr-only">
                      Typeface
                    </label>
                    <input
                      id="type-family"
                      ref={typeInputRef}
                      type="text"
                      value={typeFamily}
                      onChange={(e) => setTypeFamily(e.target.value)}
                      placeholder="Typeface"
                      className="relic-field h-[34px] px-2.5 text-[16px] sm:text-[13px] outline-none"
                    />
                    <label htmlFor="type-glyph" className="sr-only">
                      Glyph
                    </label>
                    <input
                      id="type-glyph"
                      type="text"
                      maxLength={4}
                      value={typeGlyph}
                      onChange={(e) => setTypeGlyph(e.target.value)}
                      placeholder="Aa"
                      className="relic-field h-[34px] px-2 text-center text-[16px] sm:text-[13px] outline-none"
                    />
                  </div>
                  <label htmlFor="type-line" className="sr-only">
                    Specimen line
                  </label>
                  <input
                    id="type-line"
                    type="text"
                    value={typeLine}
                    onChange={(e) => setTypeLine(e.target.value)}
                    placeholder="Specimen line"
                    className="relic-field h-[34px] px-2.5 text-[16px] sm:text-[13px] outline-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <div
                      role="tablist"
                      aria-label="Typography style"
                      className="relic-tablist"
                      style={{ width: 158 }}
                      onKeyDown={(e) => {
                        const variants: Array<'sans' | 'serif' | 'mono'> = ['sans', 'serif', 'mono'];
                        const idx = variants.indexOf(typeVariant);
                        let nextIdx = -1;
                        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % variants.length;
                        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + variants.length) % variants.length;
                        if (nextIdx >= 0) {
                          e.preventDefault();
                          setTypeVariant(variants[nextIdx]);
                          e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIdx]?.focus();
                        }
                      }}
                    >
                      {(['sans', 'serif', 'mono'] as const).map((variant) => {
                        const selected = typeVariant === variant;
                        return (
                          <button
                            key={variant}
                            type="button"
                            role="tab"
                            aria-selected={selected}
                            tabIndex={selected ? 0 : -1}
                            onClick={() => setTypeVariant(variant)}
                            className="relic-tab capitalize"
                          >
                            {variant}
                          </button>
                        );
                      })}
                    </div>
                    <Button
                      type="submit"
                      variant="filled"
                      className="relic-card-cta !h-[30px] !px-3 !text-[12.5px] shrink-0"
                    >
                      Add
                    </Button>
                  </div>
                </form>
              )}
            </Glass>
          </div>
        )}

        {/* Optical padding: 2px less on leading icon side (ps-3.5 pe-4) per better-ui/surfaces.md */}
        <div ref={captureTriggerWrapRef}>
          <GlassButton
            material="clear"
            size="md"
            tint={glassTint}
            optics={glassOptics}
            pull={false}
            onClick={() => {
              onCaptureOpenChange(!captureOpen);
              setWsOpen(false);
              setShortcutsOpen(false);
            }}
            aria-expanded={captureOpen}
            aria-haspopup="dialog"
            aria-label="Save a reference (N)"
            title="Save a reference (N)"
            data-testid="capture-trigger"
            className="!h-[44px] !ps-3.5 !pe-4 !font-medium text-[var(--relic-text-primary)]"
          >
            <span className="inline-flex items-center gap-2">
              <CaptureIcon
                size={18}
                active={captureOpen}
                style={{ color: captureOpen ? 'var(--relic-text-primary)' : 'var(--relic-text-secondary)' }}
              />
              <span>Save</span>
            </span>
          </GlassButton>
        </div>
      </div>

      {/* BOTTOM RIGHT: Liquid Glass Zoom Cluster */}
      <div
        className="fixed z-30"
        style={{
          bottom: 'calc(var(--edge-inset) + env(safe-area-inset-bottom, 0px))',
          right: 'calc(var(--edge-inset) + env(safe-area-inset-right, 0px))',
        }}
      >
        <GlassButtonGroup
          aria-label="Canvas zoom controls"
          material="clear"
          size="md"
          tint={glassTint}
          optics={glassOptics}
          className="!h-[44px] text-[var(--relic-text-primary)]"
        >
          <GlassButtonGroupItem
            onClick={onZoomOut}
            aria-label="Zoom out"
            title="Zoom out (−)"
            data-testid="zoom-out"
            className="!px-2 text-[var(--relic-text-primary)]"
          >
            <MinusIcon size={16} />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem asChild>
            <button
              type="button"
              onClick={onZoomReset}
              aria-label={`Zoom ${zoomPercent} percent, click to reset to 100 percent`}
              title="Reset zoom to 100%"
              data-testid="zoom-readout"
              className="tabular !min-w-[50px] !px-1.5 text-[12px] font-medium text-[var(--relic-text-primary)]"
            >
              {`${zoomPercent}%`}
            </button>
          </GlassButtonGroupItem>
          <GlassButtonGroupItem
            onClick={onZoomIn}
            aria-label="Zoom in"
            title="Zoom in (+)"
            data-testid="zoom-in"
            className="!px-2 text-[var(--relic-text-primary)]"
          >
            <PlusIcon size={16} />
          </GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem
            onClick={onZoomFit}
            aria-label="Fit all references"
            title="Fit all (0)"
            data-testid="zoom-fit"
            className="!px-2 text-[var(--relic-text-primary)]"
          >
            <FitIcon size={16} />
          </GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>
    </>
  );
}

export default CornerControls;
