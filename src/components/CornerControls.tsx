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
import {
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
  LinkIcon,
  MinusIcon,
  NoteIcon,
  PlusIcon,
  RedoIcon,
  RelicMarkIcon,
  TypographyIcon,
  UndoIcon,
} from '../icons/RelicIcons';

const Atlas = lazy(() => import('../atlas/Atlas'));
const atlasFlag = 'relic.atlas.preview';

interface CornerControlsProps {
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
}

type CaptureTab = 'link' | 'file' | 'note' | 'type' | 'folder';

export function CornerControls({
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
}: CornerControlsProps) {
  const folderImport = useFolderImport(folderSession, folderCamera, onCaptureOpenChange);
  const [atlasEnabled, enableAtlas] = useState(() => localStorage.getItem(atlasFlag) === '1');
  const [atlasOpen, openAtlas] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsError, setNewWsError] = useState('');

  const [captureTab, setCaptureTab] = useState<CaptureTab>('link');
  const [urlValue, setUrlValue] = useState('');
  const [urlError, setUrlError] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [folderName, setFolderName] = useState('');
  const [folderDesc, setFolderDesc] = useState('');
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
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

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
  }, [wsOpen, captureOpen, shortcutsOpen, onCaptureOpenChange]);

  useEffect(() => {
    if (captureOpen && captureTab === 'link') {
      requestAnimationFrame(() => urlInputRef.current?.focus());
    } else if (captureOpen && captureTab === 'folder') {
      requestAnimationFrame(() => folderInputRef.current?.focus());
    }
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
    onCreateFolder(folderName.trim(), folderDesc.trim() || undefined);
    setFolderName('');
    setFolderDesc('');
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
              tint={0.72}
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
              className="!h-[40px] !ps-3 !pe-3 !font-medium text-[#F2F2F2]"
            >
              <span className="inline-flex items-center gap-2">
                <RelicMarkIcon
                  size={17}
                  active={Boolean(activeWorkspace.isDemo)}
                  style={{
                    color: activeWorkspace.isDemo ? '#FFFFFF' : 'var(--relic-text-secondary)',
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
              tint={0.72}
              pull={false}
              onClick={onNavigateUp}
              aria-label={`Back to ${folderPath[folderPath.length - 2]?.name ?? 'parent folder'}`}
              title={`Back to ${folderPath[folderPath.length - 2]?.name ?? 'parent'} (⌥↑)`}
              data-testid="folder-back-button"
              className="!h-[40px] !ps-2.5 !pe-3.5 !font-medium text-[#F2F2F2]"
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
            <Glass variant="regular" className="relic-glass-card p-4 text-[#F2F2F2]">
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
                        backgroundColor: isActive ? 'rgba(255, 255, 255, 0.10)' : 'transparent',
                        color: 'var(--relic-text-primary)',
                      }}
                    >
                      <span className="min-w-0 truncate">{ws.name}</span>
                      {isActive && <CheckIcon size={15} style={{ color: '#FFFFFF' }} />}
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
                    backgroundColor: 'rgba(255, 255, 255, 0.10)',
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
                  backgroundColor: activeWorkspace.isDemo ? 'rgba(255, 255, 255, 0.10)' : 'transparent',
                  color: 'var(--relic-text-primary)',
                }}
              >
                <span className="truncate">{demoWorkspace.name}</span>
                {activeWorkspace.isDemo ? (
                  <CheckIcon size={15} style={{ color: '#FFFFFF' }} />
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
          aria-label="Canvas history and layout actions"
          material="clear"
          size="md"
          tint={0.72}
          className="text-[#F2F2F2]"
        >
          <GlassButtonGroupItem
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo (Ctrl+Z)"
            title="Undo (Ctrl+Z)"
            data-testid="undo-button"
            className="!px-2 text-[#F2F2F2]"
          >
            <UndoIcon size={17} />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo (Ctrl+Shift+Z)"
            title="Redo (Ctrl+Shift+Z)"
            data-testid="redo-button"
            className="!px-2 text-[#F2F2F2]"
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
            className="!px-2 text-[#F2F2F2]"
          >
            <ArrangeIcon size={17} />
          </GlassButtonGroupItem>

          <GlassButtonGroupItem
            onClick={() => {
              setShortcutsOpen((v) => !v);
              setWsOpen(false);
              onCaptureOpenChange(false);
            }}
            aria-expanded={shortcutsOpen}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            data-testid="shortcuts-trigger"
            className="!hidden sm:!inline-flex !px-2 text-[#F2F2F2]"
            style={{
              color: shortcutsOpen ? '#FFFFFF' : undefined,
            }}
          >
            <KeyboardIcon size={17} />
          </GlassButtonGroupItem>
        </GlassButtonGroup>

        {shortcutsOpen && (
          <div
            ref={shortcutsPopoverRef}
            role="dialog"
            aria-label="Keyboard shortcuts"
            style={{ transformOrigin: 'top right' }}
            className="relic-enter absolute top-[48px] right-0 w-[280px]"
          >
            <Glass variant="regular" className="relic-glass-card p-4 text-[#F2F2F2]">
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
                  ['Paste link or image', '⌘V / Ctrl+V'],
                  ['Save popover', 'N'],
                  ['Search prompt', '/'],
                  ['Fit all references', '0 or F'],
                  ['Zoom in / out', '+ / −'],
                  ['Inspect / Open folder', 'Enter'],
                  ['Parent folder', '⌥↑'],
                  ['Marquee select', 'Shift + Drag'],
                  ['Nudge selected', 'Arrow keys'],
                  ['Undo / Redo', '⌘Z / ⇧⌘Z'],
                  ['Delete selected', 'Backspace'],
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

      {/* BOTTOM LEFT: Liquid Glass Save Control + Concentric 28px/12px Capture Card */}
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
            className="relic-enter mb-3 w-[min(416px,calc(100vw-32px))]"
          >
            {/* Outer radius 28px = 12px inner control radius + 16px padding (exact concentric per better-ui) */}
            <Glass variant="regular" className="relic-glass-card p-4 text-[#F2F2F2]">
              {/* Group 1: Accessible instant tablist with Left/Right/Home/End navigation (UI-05) */}
              <div
                role="tablist"
                aria-label="Reference capture type"
                className="relic-tablist"
                onKeyDown={(e) => {
                  const tabs: CaptureTab[] = ['link', 'file', 'note', 'type', 'folder'];
                  const idx = tabs.indexOf(captureTab);
                  let nextIdx = -1;
                  if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
                  else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
                  else if (e.key === 'Home') nextIdx = 0;
                  else if (e.key === 'End') nextIdx = tabs.length - 1;
                  if (nextIdx >= 0) {
                    e.preventDefault();
                    setCaptureTab(tabs[nextIdx]);
                    const tabButtons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                    tabButtons[nextIdx]?.focus();
                  }
                }}
              >
                {(
                  [
                    { value: 'link', label: 'Link', icon: <LinkIcon size={14} /> },
                    { value: 'file', label: 'File', icon: <ImageIcon size={14} /> },
                    { value: 'note', label: 'Note', icon: <NoteIcon size={14} /> },
                    { value: 'type', label: 'Type', icon: <TypographyIcon size={14} /> },
                    { value: 'folder', label: 'Folder', icon: <FolderIcon size={14} /> },
                  ] as const
                ).map((tab) => {
                  const selected = captureTab === tab.value;
                  return (
                    <button
                      key={tab.value}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      data-testid={`capture-tab-${tab.value}`}
                      onClick={() => setCaptureTab(tab.value)}
                      className="relic-tab"
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Group 2 + Group 3 separated by 16px between groups vs 6px within label+field */}
              {captureTab === 'link' && (
                <form onSubmit={handleUrlSubmit} className="mt-4 flex flex-col gap-4">
                  <div>
                    <label
                      htmlFor="capture-url-input"
                      className="mb-1.5 block text-[12px] font-medium"
                      style={{ color: 'var(--relic-text-secondary)' }}
                    >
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
                      placeholder="are.na/editorial-typography"
                      aria-invalid={Boolean(urlError)}
                      aria-describedby={urlError ? 'capture-url-error' : undefined}
                      data-testid="capture-url-input"
                      className="relic-field h-[38px] px-3 text-[16px] sm:text-[14px] outline-none"
                    />
                    {urlError && (
                      <p
                        id="capture-url-error"
                        role="alert"
                        className="mt-1.5 text-[12px] leading-4"
                        style={{ color: 'var(--relic-error)' }}
                      >
                        {urlError}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[12px]" style={{ color: 'var(--relic-outline)' }}>
                      Or press ⌘V anywhere
                    </span>
                    <Button
                      type="submit"
                      variant="filled"
                      className="relic-card-cta shrink-0"
                      data-testid="capture-url-submit"
                    >
                      Save link
                    </Button>
                  </div>
                </form>
              )}

              {captureTab === 'file' && (
                <div className="mt-4 flex flex-col gap-4">
                  <p className="text-[13px] leading-5" style={{ color: 'var(--relic-text-secondary)' }}>
                    Import local images or videos. Original files stay archived in your browser’s local database.
                  </p>
                  <Button
                    variant="filled"
                    icon={<ImageIcon size={15} />}
                    onClick={() => fileInputRef.current?.click()}
                    className="relic-card-cta w-full justify-center"
                  >
                    Choose files
                  </Button>
                </div>
              )}

              {captureTab === 'note' && (
                <form onSubmit={handleNoteSubmit} className="mt-4 flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <label htmlFor="capture-note-title" className="sr-only">
                      Note heading
                    </label>
                    <input
                      id="capture-note-title"
                      type="text"
                      value={noteTitle}
                      onChange={(e) => setNoteTitle(e.target.value)}
                      placeholder="Heading or excerpt"
                      className="relic-field h-[38px] px-3 text-[16px] sm:text-[14px] outline-none"
                    />
                    <label htmlFor="capture-note-body" className="sr-only">
                      Note details
                    </label>
                    <textarea
                      id="capture-note-body"
                      rows={3}
                      value={noteBody}
                      onChange={(e) => setNoteBody(e.target.value)}
                      placeholder="Why this caught your eye…"
                      className="relic-field relic-scroll resize-none px-3 py-2.5 text-[16px] sm:text-[13px] leading-5 outline-none"
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button type="submit" variant="filled" className="relic-card-cta">
                      Save note
                    </Button>
                  </div>
                </form>
              )}

              {captureTab === 'type' && (
                <form onSubmit={handleTypeSubmit} className="mt-4 flex flex-col gap-4">
                  <div className="flex flex-col gap-2.5">
                    <div className="grid grid-cols-[minmax(0,1fr)_76px] gap-2">
                      <div>
                        <label
                          htmlFor="type-family"
                          className="mb-1.5 block text-[12px] font-medium"
                          style={{ color: 'var(--relic-text-secondary)' }}
                        >
                          Typeface
                        </label>
                        <input
                          id="type-family"
                          type="text"
                          value={typeFamily}
                          onChange={(e) => setTypeFamily(e.target.value)}
                          className="relic-field h-[36px] px-3 text-[16px] sm:text-[13px] outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="type-glyph"
                          className="mb-1.5 block text-[12px] font-medium"
                          style={{ color: 'var(--relic-text-secondary)' }}
                        >
                          Glyph
                        </label>
                        <input
                          id="type-glyph"
                          type="text"
                          maxLength={4}
                          value={typeGlyph}
                          onChange={(e) => setTypeGlyph(e.target.value)}
                          className="relic-field h-[36px] px-3 text-[16px] sm:text-[13px] outline-none"
                        />
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="type-line"
                        className="mb-1.5 block text-[12px] font-medium"
                        style={{ color: 'var(--relic-text-secondary)' }}
                      >
                        Specimen line
                      </label>
                      <input
                        id="type-line"
                        type="text"
                        value={typeLine}
                        onChange={(e) => setTypeLine(e.target.value)}
                        className="relic-field h-[36px] px-3 text-[16px] sm:text-[13px] outline-none"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2.5">
                    <div
                      role="tablist"
                      aria-label="Typography style"
                      className="relic-tablist"
                      style={{ width: 198 }}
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
                    <Button type="submit" variant="filled" className="relic-card-cta shrink-0">
                      Add specimen
                    </Button>
                  </div>
                </form>
              )}

              {captureTab === 'folder' && (
                <form onSubmit={handleFolderSubmit} className="mt-4 flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <label
                      htmlFor="capture-folder-name"
                      className="block text-[12px] font-medium"
                      style={{ color: 'var(--relic-text-secondary)' }}
                    >
                      New folder name
                    </label>
                    <input
                      id="capture-folder-name"
                      ref={folderInputRef}
                      type="text"
                      value={folderName}
                      onChange={(e) => setFolderName(e.target.value)}
                      placeholder="Typography studies"
                      data-testid="capture-folder-input"
                      className="relic-field h-[38px] px-3 text-[16px] sm:text-[14px] outline-none"
                    />
                    <label htmlFor="capture-folder-desc" className="sr-only">
                      Folder summary
                    </label>
                    <input
                      id="capture-folder-desc"
                      type="text"
                      value={folderDesc}
                      onChange={(e) => setFolderDesc(e.target.value)}
                      placeholder="Optional note or scope…"
                      className="relic-field h-[36px] px-3 text-[16px] sm:text-[13px] outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    {activeWorkspace.isDemo ? (
                      <span className="text-[12px] text-[#A8A8A8]">Import in a local workspace</span>
                    ) : (
                      <Button type="button" className="relic-card-cta" disabled={folderImport.busy}
                        data-testid="import-folder" onClick={folderImport.choose}>
                        {folderImport.busy ? 'Importing…' : 'Import folder…'}
                      </Button>
                    )}
                    <Button
                      type="submit"
                      variant="filled"
                      className="relic-card-cta shrink-0"
                      data-testid="capture-folder-submit"
                    >
                      Create folder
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
            tint={0.72}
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
            className="!h-[44px] !ps-3.5 !pe-4 !font-medium text-[#F2F2F2]"
          >
            <span className="inline-flex items-center gap-2">
              <CaptureIcon
                size={18}
                active={captureOpen}
                style={{ color: captureOpen ? '#FFFFFF' : 'var(--relic-text-secondary)' }}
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
          tint={0.72}
          className="!h-[44px] text-[#F2F2F2]"
        >
          <GlassButtonGroupItem
            onClick={onZoomOut}
            aria-label="Zoom out"
            title="Zoom out (−)"
            data-testid="zoom-out"
            className="!px-2 text-[#F2F2F2]"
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
              className="tabular !min-w-[50px] !px-1.5 text-[12px] font-medium text-[#F2F2F2]"
            >
              {`${zoomPercent}%`}
            </button>
          </GlassButtonGroupItem>
          <GlassButtonGroupItem
            onClick={onZoomIn}
            aria-label="Zoom in"
            title="Zoom in (+)"
            data-testid="zoom-in"
            className="!px-2 text-[#F2F2F2]"
          >
            <PlusIcon size={16} />
          </GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem
            onClick={onZoomFit}
            aria-label="Fit all references"
            title="Fit all (0)"
            data-testid="zoom-fit"
            className="!px-2 text-[#F2F2F2]"
          >
            <FitIcon size={16} />
          </GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>
    </>
  );
}

export default CornerControls;
