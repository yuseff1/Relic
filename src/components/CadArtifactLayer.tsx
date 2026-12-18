import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import type {
  CadArtifactMeta,
  CadLightingPreset,
  CadMaterialKind,
  CadPresetId,
  CameraState,
  CanvasComment,
  CanvasCommentSurface3D,
  ReferenceItem,
} from '../types/relic';
import type { CanvasTheme } from '../canvas/CanvasEngine';
import { worldToScreen } from '../core/camera';
import {
  CAD_MATERIAL_PALETTE,
  CAD_PRESET_LIST,
  computeCadRevisionDiff,
  evaluateCadModel,
  exportCadToMtl,
  exportCadToObj,
  exportCadToStl,
} from '../core/cad';
import { buildAgentCritiquePrompt } from '../core/critique';
import {
  CadViewportController,
  type CadCameraPreset,
  type CadSectionAxis,
} from '../canvas/cadViewport';
import { setCadPosterDataUrl } from '../canvas/cadPosterCache';
import { CloseIcon, CopyIcon, CubeCadIcon, PinCommentIcon } from '../icons/RelicIcons';

export interface CadArtifactLayerHandle {
  syncTransform: (
    cam: CameraState,
    vw: number,
    vh: number,
    dragPositions: ReadonlyMap<string, { x: number; y: number }>,
    mode: 'idle' | 'pan' | 'drag' | 'marquee',
  ) => void;
}

interface CadArtifactLayerProps {
  layerRef: React.RefObject<CadArtifactLayerHandle | null>;
  theme: CanvasTheme;
  items: ReferenceItem[];
  selectedIds: string[];
  initialCamera: CameraState;
  pinTargetItemId: string | null;
  onSelect: (ids: string[]) => void;
  onInspect: (id: string) => void;
  onTogglePinMode: (itemId: string | null) => void;
  onPlacePin: (
    itemId: string,
    rx: number,
    ry: number,
    surface3d?: CanvasCommentSurface3D,
  ) => void;
  onUpdateCadParams: (itemId: string, params: Record<string, number>) => void;
  onUpdateCadLighting: (
    itemId: string,
    preset: CadLightingPreset,
    sectionRatio?: number,
    sectionAxis?: CadSectionAxis,
  ) => void;
  onUpdateCadPartMaterial?: (itemId: string, partId: string, material: CadMaterialKind) => void;
  onSeedCadFromCanvas?: (itemId: string) => void;
  onSwitchCadVersion: (itemId: string, version: number) => void;
  onSwitchCadPreset?: (itemId: string, presetId: CadPresetId) => void;
  onCaptureFourView: (itemId: string, blob: Blob, title: string) => void;
  comments?: CanvasComment[];
  onNotice?: (message: string) => void;
}

const MIN_LIVE_ZOOM = 0.18;

const LIGHTING_OPTIONS: Array<{ id: CadLightingPreset; label: string }> = [
  { id: 'arrakis', label: 'Arrakis' },
  { id: 'clay', label: 'Clay' },
  { id: 'noir', label: 'Noir' },
  { id: 'wireframe', label: 'Wire' },
  { id: 'section', label: 'Section' },
];

const CAMERA_OPTIONS: Array<{ id: CadCameraPreset; label: string }> = [
  { id: 'iso', label: 'Iso' },
  { id: 'front', label: 'Front' },
  { id: 'top', label: 'Top' },
  { id: 'eye', label: 'Eye' },
];

const SECTION_AXES: CadSectionAxis[] = ['y', 'x', 'z'];

const MATERIAL_CHOICES: Array<{ id: CadMaterialKind; label: string }> = [
  { id: 'sandstone', label: 'Sandstone' },
  { id: 'limestone', label: 'Limestone' },
  { id: 'concrete', label: 'Concrete' },
  { id: 'basalt', label: 'Basalt' },
  { id: 'obsidian', label: 'Obsidian' },
  { id: 'brass', label: 'Brass' },
  { id: 'glass', label: 'Glass' },
  { id: 'timber', label: 'Timber' },
  { id: 'terracotta', label: 'Terracotta' },
  { id: 'anodized', label: 'Anodized' },
  { id: 'clay', label: 'Clay' },
];

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function triggerTextDownload(content: string, filename: string, mime: string): void {
  triggerBlobDownload(new Blob([content], { type: mime }), filename);
}

interface CadViewportSurfaceProps {
  item: ReferenceItem;
  cad: CadArtifactMeta;
  darkTheme: boolean;
  interactive: boolean;
  pinMode: boolean;
  expanded?: boolean;
  hasCanvasRefs: boolean;
  onSelect: () => void;
  onInspect: () => void;
  onToggleInteractive: () => void;
  onTogglePinMode: () => void;
  onToggleExpand: () => void;
  onPlacePin: (rx: number, ry: number, surface3d?: CanvasCommentSurface3D) => void;
  onUpdateParams: (params: Record<string, number>) => void;
  onUpdateLighting: (
    preset: CadLightingPreset,
    sectionRatio?: number,
    sectionAxis?: CadSectionAxis,
  ) => void;
  onUpdatePartMaterial?: (partId: string, material: CadMaterialKind) => void;
  onSeedFromCanvas?: () => void;
  onSwitchVersion: (version: number) => void;
  onSwitchPreset?: (presetId: CadPresetId) => void;
  onCaptureFourView: (blob: Blob, title: string) => void;
  openPins: CanvasComment[];
  onNotice?: (message: string) => void;
}

function CadViewportSurface({
  item,
  cad,
  darkTheme,
  interactive,
  pinMode,
  expanded = false,
  hasCanvasRefs,
  onSelect,
  onInspect,
  onToggleInteractive,
  onTogglePinMode,
  onToggleExpand,
  onPlacePin,
  onUpdateParams,
  onUpdateLighting,
  onUpdatePartMaterial,
  onSeedFromCanvas,
  onSwitchVersion,
  onSwitchPreset,
  onCaptureFourView,
  openPins,
  onNotice,
}: CadViewportSurfaceProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<CadViewportController | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const [paramsOpen, setParamsOpen] = useState(expanded);
  const [diffMode, setDiffMode] = useState(false);
  const [dimsOpen, setDimsOpen] = useState(false);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [hoveredPart, setHoveredPart] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [recordingSpin, setRecordingSpin] = useState(false);
  const [exportingGlb, setExportingGlb] = useState(false);

  const revisions = cad.revisions ?? [];
  const activeVersion = cad.activeVersion ?? (revisions[revisions.length - 1]?.version ?? 1);
  const lightingPreset = cad.lightingPreset ?? 'arrakis';
  const sectionRatio = cad.sectionRatio ?? 0.56;
  const sectionAxis: CadSectionAxis = cad.sectionAxis ?? 'y';
  const diff = useMemo(() => computeCadRevisionDiff(cad), [cad]);

  const activePart = useMemo(
    () => cad.parts.find((p) => p.id === selectedPartId) ?? cad.parts[0] ?? null,
    [cad.parts, selectedPartId],
  );

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const ctrl = new CadViewportController(el, darkTheme, {
      onPosterFrame: expanded ? undefined : (dataUrl) => setCadPosterDataUrl(item.id, dataUrl),
    });
    controllerRef.current = ctrl;
    ctrl.setInteractive(expanded || interactive);
    ctrl.setModel(cad);
    return () => {
      ctrl.dispose();
      controllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, item.id]);

  useEffect(() => {
    controllerRef.current?.setDarkTheme(darkTheme);
  }, [darkTheme]);

  useEffect(() => {
    controllerRef.current?.setInteractive((expanded || interactive) && !pinMode);
  }, [expanded, interactive, pinMode]);

  useEffect(() => {
    controllerRef.current?.setModel(cad);
  }, [cad]);

  useEffect(() => {
    controllerRef.current?.setShowDimensions(dimsOpen);
  }, [dimsOpen]);

  useEffect(() => {
    controllerRef.current?.setSelectedPart(selectedPartId);
  }, [selectedPartId]);

  useEffect(() => {
    if (!diff && diffMode) setDiffMode(false);
    controllerRef.current?.setDiffHighlight(
      diff?.addedPartIds ?? [],
      diff?.modifiedPartIds ?? [],
      diffMode && Boolean(diff),
    );
  }, [diff, diffMode]);

  const handleCopyAgentCritique = useCallback(async () => {
    const packet = buildAgentCritiquePrompt(item, openPins);
    try {
      await navigator.clipboard.writeText(packet);
    } catch {
      // Clipboard may be restricted in headless contexts
    }
    onNotice?.(
      `Copied agent prompt (${openPins.length} open pin${openPins.length === 1 ? '' : 's'})`,
    );
  }, [item, onNotice, openPins]);

  const handleCameraPreset = useCallback((preset: CadCameraPreset) => {
    controllerRef.current?.setCameraPreset(preset);
  }, []);

  const slug = useMemo(
    () => item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'relic-model',
    [item.title],
  );

  const handleExportGlb = useCallback(async () => {
    if (!controllerRef.current || exportingGlb) return;
    setExportingGlb(true);
    try {
      const blob = await controllerRef.current.exportGlb();
      if (blob) {
        triggerBlobDownload(blob, `${slug}-v${activeVersion}.glb`);
        onNotice?.(`Exported ${slug}-v${activeVersion}.glb (${(blob.size / 1024).toFixed(1)} KB)`);
      }
    } finally {
      setExportingGlb(false);
    }
  }, [activeVersion, exportingGlb, onNotice, slug]);

  const handleExportStl = useCallback(() => {
    const compiled = evaluateCadModel(cad);
    const stl = exportCadToStl(compiled, slug);
    triggerTextDownload(stl, `${slug}-v${activeVersion}.stl`, 'model/stl');
    onNotice?.(`Exported ${slug}-v${activeVersion}.stl (${compiled.telemetry.triangleCount} tris)`);
  }, [activeVersion, cad, onNotice, slug]);

  const handleExportObj = useCallback(() => {
    const compiled = evaluateCadModel(cad);
    const obj = `mtllib ${slug}-v${activeVersion}.mtl\n${exportCadToObj(compiled, item.title)}`;
    const mtl = exportCadToMtl(compiled);
    triggerTextDownload(obj, `${slug}-v${activeVersion}.obj`, 'text/plain');
    setTimeout(() => {
      triggerTextDownload(mtl, `${slug}-v${activeVersion}.mtl`, 'text/plain');
    }, 180);
    onNotice?.(`Exported ${slug}-v${activeVersion}.obj + .mtl (${compiled.telemetry.partCount} parts)`);
  }, [activeVersion, cad, item.title, onNotice, slug]);

  const handleFourView = useCallback(async () => {
    if (!controllerRef.current || capturing) return;
    setCapturing(true);
    try {
      const blob = await controllerRef.current.captureFourViewContactSheet(item.title);
      if (blob) {
        onCaptureFourView(blob, `${item.title} · 4-View Sheet`);
      }
    } finally {
      setCapturing(false);
    }
  }, [capturing, item.title, onCaptureFourView]);

  const handleTurntableSpin = useCallback(async () => {
    if (!controllerRef.current || recordingSpin) return;
    setRecordingSpin(true);
    onNotice?.('Recording 360° turntable…');
    try {
      const blob = await controllerRef.current.captureTurntableVideo(2600);
      if (blob) {
        triggerBlobDownload(blob, `${slug}-v${activeVersion}-turntable.webm`);
        onNotice?.(`Saved 360° turntable (${(blob.size / 1024).toFixed(0)} KB WebM)`);
      } else {
        onNotice?.('Turntable capture unavailable in this browser');
      }
    } finally {
      setRecordingSpin(false);
    }
  }, [activeVersion, onNotice, recordingSpin, slug]);

  const handleSurfaceClick = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      // Ignore orbit drag releases
      if (pointerDownPosRef.current) {
        const moved = Math.hypot(
          e.clientX - pointerDownPosRef.current.x,
          e.clientY - pointerDownPosRef.current.y,
        );
        if (moved > 5) return;
      }

      if (pinMode) {
        e.stopPropagation();
        const cardEl = e.currentTarget.closest('[data-cad-card]') as HTMLElement | null;
        const rect = (cardEl ?? e.currentTarget).getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const rx = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width));
        const ry = Math.max(0.08, Math.min(0.92, (e.clientY - rect.top) / rect.height));
        const hit = controllerRef.current?.raycastSurface(e.clientX, e.clientY);
        const surface3d: CanvasCommentSurface3D | undefined = hit
          ? { partId: hit.partId, point: hit.point, normal: hit.normal }
          : undefined;
        onPlacePin(rx, ry, surface3d);
        return;
      }

      if (expanded || interactive) {
        const hit = controllerRef.current?.raycastSurface(e.clientX, e.clientY);
        setSelectedPartId(hit ? hit.partId : null);
      }
    },
    [expanded, interactive, onPlacePin, pinMode],
  );

  const handleSurfaceMove = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      if (!pinMode) return;
      const hit = controllerRef.current?.raycastSurface(e.clientX, e.clientY);
      setHoveredPart(hit ? hit.partId : null);
    },
    [pinMode],
  );

  const telemetry = cad.telemetry;
  const boundsLabel = telemetry
    ? `${telemetry.bounds.width}×${telemetry.bounds.depth}×${telemetry.bounds.height}m`
    : '';

  return (
    <div
      data-cad-card=""
      className="flex h-full w-full flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--relic-control)' }}
    >
      {/* Studio Header Bar (36px) */}
      <div
        className="flex h-[36px] shrink-0 items-center justify-between gap-2 px-3"
        style={{
          pointerEvents: 'auto',
          backgroundColor: 'var(--relic-raised)',
          borderBottom: '1px solid var(--relic-hairline)',
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <CubeCadIcon size={14} style={{ color: 'var(--relic-text-secondary)' }} />
          <span
            className="truncate text-[12px] font-semibold tracking-[-0.01em]"
            style={{ color: 'var(--relic-text-primary)' }}
          >
            {item.title}
          </span>
          {(expanded || openPins.length === 0) && (
            <span
              className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.04em]"
              style={{
                border: '1px solid var(--relic-hairline-strong)',
                color: 'var(--relic-text-secondary)',
              }}
            >
              {cad.windowLabel || '3D CAD'}
            </span>
          )}
          {revisions.length > 1 && (
            <div
              className="ml-0.5 flex shrink-0 items-center gap-0.5 rounded-[7px] p-0.5"
              style={{
                backgroundColor: 'var(--relic-tablist-bg)',
              }}
              role="group"
              aria-label="CAD revisions"
            >
              {revisions.map((rev) => {
                const isAct = rev.version === activeVersion;
                return (
                  <button
                    key={rev.id}
                    type="button"
                    data-testid={`cad-version-v${rev.version}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSwitchVersion(rev.version);
                    }}
                    title={`${rev.label} (${rev.author || 'agent'})`}
                    className="tabular rounded-[5px] px-1.5 py-0.5 font-mono text-[9.5px] transition-colors"
                    style={
                      isAct
                        ? {
                            backgroundColor: 'var(--relic-accent)',
                            color: 'var(--relic-accent-ink)',
                            fontWeight: 600,
                          }
                        : { color: 'var(--relic-text-secondary)' }
                    }
                  >
                    v{rev.version}
                  </button>
                );
              })}
            </div>
          )}
          {diff && (
            <button
              type="button"
              data-testid="cad-diff-toggle"
              aria-pressed={diffMode}
              onClick={(e) => {
                e.stopPropagation();
                setDiffMode((v) => !v);
              }}
              title={`Highlight geometry changes (${diff.summary})`}
              className="shrink-0 rounded-[7px] px-2 py-0.5 font-mono text-[9.5px] font-medium transition-colors"
              style={
                diffMode
                  ? {
                      border: '1px solid var(--relic-accent)',
                      backgroundColor: 'var(--relic-accent)',
                      color: 'var(--relic-accent-ink)',
                    }
                  : {
                      border: '1px solid var(--relic-hairline-strong)',
                      color: 'var(--relic-text-secondary)',
                    }
              }
            >
              Diff
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {openPins.length > 0 && (
            <button
              type="button"
              data-testid="cad-copy-agent-pins"
              onClick={(e) => {
                e.stopPropagation();
                void handleCopyAgentCritique();
              }}
              className="tabular flex items-center gap-1 rounded-[7px] px-2 py-0.5 text-[10.5px] font-medium transition-colors"
              style={{
                border: '1px solid var(--relic-accent)',
                backgroundColor: 'var(--relic-accent)',
                color: 'var(--relic-accent-ink)',
              }}
              title="Copy open 3D critique pins with part IDs & coordinates for your coding agent"
            >
              <CopyIcon size={11} />
              <span>Agent ({openPins.length})</span>
            </button>
          )}
          {!expanded && (
            <button
              type="button"
              data-testid={`cad-pin-${item.id}`}
              onClick={(e) => {
                e.stopPropagation();
                onTogglePinMode();
              }}
              className="flex items-center gap-1 rounded-[7px] px-2 py-0.5 text-[11px] font-medium transition-colors"
              style={
                pinMode
                  ? {
                      border: '1px solid var(--relic-accent)',
                      backgroundColor: 'var(--relic-accent)',
                      color: 'var(--relic-accent-ink)',
                    }
                  : {
                      border: '1px solid var(--relic-hairline-strong)',
                      color: 'var(--relic-text-secondary)',
                    }
              }
              title="Click any 3D surface to drop a spatial critique pin"
            >
              <PinCommentIcon size={12} active={pinMode} />
              <span>{pinMode ? 'Click 3D' : 'Pin'}</span>
            </button>
          )}
          {!expanded && (
            <button
              type="button"
              data-testid={`cad-orbit-toggle-${item.id}`}
              onClick={(e) => {
                e.stopPropagation();
                onToggleInteractive();
              }}
              className="rounded-[7px] px-2 py-0.5 text-[11px] font-medium transition-colors"
              style={
                interactive
                  ? {
                      border: '1px solid var(--relic-accent)',
                      backgroundColor: 'var(--relic-accent)',
                      color: 'var(--relic-accent-ink)',
                    }
                  : {
                      border: '1px solid var(--relic-hairline-strong)',
                      color: 'var(--relic-text-secondary)',
                    }
              }
              title={interactive ? 'Lock 3D orbit so canvas pan resumes' : 'Unlock 3D orbit & click parts'}
            >
              {interactive ? 'Orbit on' : 'Orbit'}
            </button>
          )}
          <button
            type="button"
            data-testid={expanded ? 'cad-close-fullscreen' : `cad-expand-${item.id}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand();
            }}
            className="flex items-center justify-center rounded-[7px] px-2 py-0.5 text-[11px] transition-colors"
            style={{
              border: '1px solid var(--relic-hairline-strong)',
              color: 'var(--relic-text-secondary)',
            }}
          >
            {expanded ? <CloseIcon size={13} /> : 'Expand'}
          </button>
          {!expanded && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onInspect();
              }}
              className="rounded-[7px] px-2 py-0.5 text-[11px] transition-colors"
              style={{
                border: '1px solid var(--relic-hairline-strong)',
                color: 'var(--relic-text-secondary)',
              }}
            >
              Inspect
            </button>
          )}
        </div>
      </div>

      {/* Three.js WebGL Stage (solid overlays only — zero backdrop-filter over WebGL) */}
      <div
        className="relative flex-1 overflow-hidden"
        style={{
          pointerEvents: expanded || interactive || pinMode ? 'auto' : 'none',
          cursor: pinMode ? 'crosshair' : expanded || interactive ? 'grab' : 'default',
        }}
        onPointerDown={(e) => {
          pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
          if (expanded || interactive || pinMode) {
            e.stopPropagation();
            onSelect();
          }
        }}
        onWheel={(e) => {
          if (expanded || interactive) {
            e.stopPropagation();
          }
        }}
        onMouseMove={handleSurfaceMove}
        onClick={handleSurfaceClick}
      >
        <div ref={mountRef} className="h-full w-full" />

        {/* Quiet corner engineering readout */}
        <div
          data-testid="cad-telemetry-readout"
          className="tabular pointer-events-none absolute left-2.5 top-2.5 flex items-center gap-2 rounded-[8px] px-2.5 py-1 font-mono text-[10px]"
          style={{
            border: '1px solid var(--relic-hairline-strong)',
            backgroundColor: darkTheme || lightingPreset === 'noir' ? 'rgba(18, 18, 20, 0.9)' : 'rgba(252, 252, 250, 0.94)',
            color: darkTheme || lightingPreset === 'noir' ? '#D4D4D8' : 'var(--relic-text-secondary)',
          }}
        >
          {pinMode ? (
            <span style={{ color: darkTheme || lightingPreset === 'noir' ? '#FAFAFA' : 'var(--relic-text-primary)' }}>
              {hoveredPart ? `Pin surface: ${hoveredPart}` : 'Click any 3D surface to pin'}
            </span>
          ) : selectedPartId ? (
            <span style={{ color: darkTheme || lightingPreset === 'noir' ? '#FAFAFA' : 'var(--relic-text-primary)' }}>
              Part: {selectedPartId}
            </span>
          ) : (
            <>
              <span>{boundsLabel}</span>
              {telemetry && (
                <>
                  <span style={{ opacity: 0.45 }}>·</span>
                  <span>{telemetry.partCount} parts</span>
                  <span style={{ opacity: 0.45 }}>·</span>
                  <span>{telemetry.triangleCount} tris</span>
                </>
              )}
            </>
          )}
        </div>

        {/* Floating Section Cut Controls (Y / X / Z axis + slider) */}
        {lightingPreset === 'section' && (
          <div
            className="absolute right-2.5 top-2.5 flex items-center gap-2 rounded-[8px] px-2.5 py-1 font-mono text-[10px]"
            style={{
              pointerEvents: 'auto',
              border: '1px solid var(--relic-hairline-strong)',
              backgroundColor: darkTheme ? 'rgba(18, 18, 20, 0.92)' : 'rgba(252, 252, 250, 0.94)',
              color: 'var(--relic-text-secondary)',
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-0.5 rounded-[5px] p-0.5" style={{ backgroundColor: 'var(--relic-tablist-bg)' }}>
              {SECTION_AXES.map((axis) => (
                <button
                  key={axis}
                  type="button"
                  data-testid={`cad-section-axis-${axis}`}
                  onClick={() => {
                    controllerRef.current?.setSectionPlane(sectionRatio, axis);
                    onUpdateLighting('section', sectionRatio, axis);
                  }}
                  className="rounded-[4px] px-1.5 py-0.5 uppercase transition-colors"
                  style={
                    sectionAxis === axis
                      ? { backgroundColor: 'var(--relic-accent)', color: 'var(--relic-accent-ink)', fontWeight: 600 }
                      : { color: 'var(--relic-text-secondary)' }
                  }
                >
                  {axis}
                </button>
              ))}
            </div>
            <span className="whitespace-nowrap">{Math.round(sectionRatio * 100)}%</span>
            <input
              type="range"
              aria-label="Section cut plane"
              data-testid="cad-section-slider"
              min={0.14}
              max={0.96}
              step={0.02}
              value={sectionRatio}
              onChange={(e) => {
                const r = Number(e.target.value);
                controllerRef.current?.setSectionPlane(r, sectionAxis);
                onUpdateLighting('section', r, sectionAxis);
              }}
              className="h-1 w-20 cursor-pointer"
              style={{ accentColor: 'var(--relic-accent)' }}
            />
          </div>
        )}

        {/* Floating v1 -> v2 Diff Badge */}
        {diffMode && diff && (
          <div
            data-testid="cad-diff-badge"
            className="tabular pointer-events-none absolute right-2.5 flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 font-mono text-[10px]"
            style={{
              top: lightingPreset === 'section' ? '40px' : '10px',
              border: '1px solid var(--relic-hairline-strong)',
              backgroundColor: darkTheme ? 'rgba(18, 18, 20, 0.94)' : 'rgba(252, 252, 250, 0.95)',
              color: 'var(--relic-text-primary)',
            }}
          >
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ backgroundColor: '#D99B43' }}
              aria-hidden="true"
            />
            <span>{diff.summary}</span>
          </div>
        )}

        {/* Collapsible Parametric Sliders, Presets & Live Part Materials Drawer */}
        {paramsOpen && (cad.params.length > 0 || onSwitchPreset || cad.parts.length > 0) && (
          <div
            data-testid="cad-params-drawer"
            className="absolute inset-x-2.5 bottom-2.5 max-h-[62%] overflow-y-auto rounded-[12px] px-3 py-2.5"
            style={{
              pointerEvents: 'auto',
              border: '1px solid var(--relic-hairline-strong)',
              backgroundColor: darkTheme ? 'rgba(20, 20, 22, 0.96)' : 'rgba(255, 255, 255, 0.97)',
              boxShadow: '0 10px 28px rgba(0,0,0,0.22)',
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {(onSwitchPreset || (onSeedFromCanvas && hasCanvasRefs)) && (
              <div
                className="mb-2.5 flex flex-wrap items-center justify-between gap-1.5 pb-2"
                style={{ borderBottom: '1px solid var(--relic-hairline)' }}
              >
                <span
                  className="font-mono text-[9.5px] uppercase tracking-[0.06em]"
                  style={{ color: 'var(--relic-text-secondary)' }}
                >
                  Study preset
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {onSwitchPreset &&
                    CAD_PRESET_LIST.map((preset) => {
                      const isCur = (cad.presetId ?? 'arrakis-citadel') === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          data-testid={`cad-preset-${preset.id}`}
                          onClick={() => onSwitchPreset(preset.id)}
                          className="rounded-[6px] px-2 py-0.5 text-[10px] font-medium transition-colors"
                          style={
                            isCur
                              ? {
                                  backgroundColor: 'var(--relic-accent)',
                                  color: 'var(--relic-accent-ink)',
                                }
                              : {
                                  border: '1px solid var(--relic-hairline-strong)',
                                  color: 'var(--relic-text-secondary)',
                                }
                          }
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  {onSeedFromCanvas && hasCanvasRefs && (
                    <button
                      type="button"
                      data-testid="cad-seed-from-canvas"
                      onClick={onSeedFromCanvas}
                      title="Synthesize a 3D CAD study from your canvas references & palette"
                      className="rounded-[6px] px-2 py-0.5 text-[10px] font-semibold transition-colors"
                      style={{
                        border: '1px solid var(--relic-accent)',
                        color: 'var(--relic-text-primary)',
                      }}
                    >
                      Seed from canvas
                    </button>
                  )}
                </div>
              </div>
            )}

            {cad.params.length > 0 && (
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                {cad.params.map((p) => (
                  <label key={p.id} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="truncate" style={{ color: 'var(--relic-text-secondary)' }}>
                        {p.label}
                      </span>
                      <span
                        className="tabular font-mono text-[10.5px] font-medium"
                        style={{ color: 'var(--relic-text-primary)' }}
                      >
                        {p.value}
                        {p.unit ?? ''}
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid={`cad-param-${p.id}`}
                      min={p.min}
                      max={p.max}
                      step={p.step}
                      value={p.value}
                      onChange={(e) => onUpdateParams({ [p.id]: Number(e.target.value) })}
                      className="h-1 w-full cursor-pointer"
                      style={{ accentColor: 'var(--relic-accent)' }}
                    />
                  </label>
                ))}
              </div>
            )}

            {/* Live Part Material Swapper */}
            {onUpdatePartMaterial && activePart && (
              <div
                className="mt-2.5 flex flex-col gap-1.5 pt-2"
                style={{ borderTop: '1px solid var(--relic-hairline)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="font-mono text-[9.5px] uppercase tracking-[0.06em]"
                    style={{ color: 'var(--relic-text-secondary)' }}
                  >
                    Part material
                  </span>
                  <select
                    aria-label="Select 3D part"
                    data-testid="cad-part-select"
                    value={activePart.id}
                    onChange={(e) => setSelectedPartId(e.target.value)}
                    className="max-w-[200px] rounded-[6px] px-2 py-0.5 font-mono text-[10px]"
                    style={{
                      border: '1px solid var(--relic-hairline-strong)',
                      backgroundColor: 'var(--relic-control)',
                      color: 'var(--relic-text-primary)',
                    }}
                  >
                    {cad.parts.map((part) => (
                      <option key={part.id} value={part.id}>
                        {part.label || part.id} ({part.material})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {MATERIAL_CHOICES.map((mat) => {
                    const isCur = activePart.material === mat.id;
                    const swatchColor = CAD_MATERIAL_PALETTE[mat.id].color;
                    return (
                      <button
                        key={mat.id}
                        type="button"
                        data-testid={`cad-material-${mat.id}`}
                        onClick={() => onUpdatePartMaterial(activePart.id, mat.id)}
                        className="flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[10px] transition-colors"
                        style={
                          isCur
                            ? {
                                backgroundColor: 'var(--relic-accent)',
                                color: 'var(--relic-accent-ink)',
                                fontWeight: 600,
                              }
                            : {
                                border: '1px solid var(--relic-hairline-strong)',
                                color: 'var(--relic-text-secondary)',
                              }
                        }
                      >
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{
                            backgroundColor: swatchColor,
                            border: '1px solid rgba(128,128,128,0.45)',
                          }}
                          aria-hidden="true"
                        />
                        <span>{mat.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Studio Bottom Dock (38px) */}
      <div
        className="flex h-[38px] shrink-0 items-center justify-between gap-1.5 overflow-hidden px-2.5"
        style={{
          pointerEvents: 'auto',
          backgroundColor: 'var(--relic-raised)',
          borderTop: '1px solid var(--relic-hairline)',
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <div className="flex shrink-0 items-center gap-1">
          <div
            className="flex items-center gap-0.5 rounded-[8px] p-0.5"
            style={{ backgroundColor: 'var(--relic-tablist-bg)' }}
          >
            {LIGHTING_OPTIONS.map((opt) => {
              const active = lightingPreset === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`cad-mode-${opt.id}`}
                  onClick={() => onUpdateLighting(opt.id, sectionRatio, sectionAxis)}
                  className="shrink-0 whitespace-nowrap rounded-[6px] px-1.5 py-0.5 text-[10.5px] font-medium transition-colors"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--relic-accent)',
                          color: 'var(--relic-accent-ink)',
                        }
                      : { color: 'var(--relic-text-secondary)' }
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {expanded && (
            <div
              className="flex shrink-0 items-center gap-0.5 rounded-[8px] p-0.5"
              style={{ backgroundColor: 'var(--relic-tablist-bg)' }}
            >
              {CAMERA_OPTIONS.map((cam) => (
                <button
                  key={cam.id}
                  type="button"
                  data-testid={`cad-cam-${cam.id}`}
                  onClick={() => handleCameraPreset(cam.id)}
                  className="shrink-0 whitespace-nowrap rounded-[6px] px-1.5 py-0.5 text-[10.5px] transition-colors"
                  style={{ color: 'var(--relic-text-secondary)' }}
                >
                  {cam.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            data-testid="cad-dims-toggle"
            aria-pressed={dimsOpen}
            onClick={() => setDimsOpen((v) => !v)}
            title="Toggle 3D metric bounding dimensions"
            className="shrink-0 whitespace-nowrap rounded-[7px] px-1.5 py-0.5 text-[10.5px] font-medium transition-colors"
            style={
              dimsOpen
                ? {
                    border: '1px solid var(--relic-accent)',
                    backgroundColor: 'var(--relic-accent)',
                    color: 'var(--relic-accent-ink)',
                  }
                : {
                    border: '1px solid var(--relic-hairline-strong)',
                    color: 'var(--relic-text-secondary)',
                  }
            }
          >
            Dims
          </button>

          <button
            type="button"
            data-testid="cad-toggle-params"
            onClick={() => setParamsOpen((v) => !v)}
            className="shrink-0 whitespace-nowrap rounded-[7px] px-2 py-0.5 text-[10.5px] font-medium transition-colors"
            style={
              paramsOpen
                ? {
                    border: '1px solid var(--relic-accent)',
                    backgroundColor: 'var(--relic-accent)',
                    color: 'var(--relic-accent-ink)',
                  }
                : {
                    border: '1px solid var(--relic-hairline-strong)',
                    color: 'var(--relic-text-secondary)',
                  }
            }
          >
            Params
          </button>

          <button
            type="button"
            data-testid="cad-capture-4view"
            disabled={capturing}
            onClick={handleFourView}
            title="Capture 2×2 orthographic & perspective sheet onto the canvas"
            className="shrink-0 whitespace-nowrap rounded-[7px] px-2 py-0.5 text-[10.5px] font-medium transition-colors disabled:opacity-50"
            style={{
              border: '1px solid var(--relic-hairline-strong)',
              color: 'var(--relic-text-secondary)',
            }}
          >
            {capturing ? 'Saving…' : '4-View'}
          </button>

          {expanded && (
            <button
              type="button"
              data-testid="cad-turntable"
              disabled={recordingSpin}
              onClick={handleTurntableSpin}
              title="Record a 360° studio turntable WebM video"
              className="shrink-0 whitespace-nowrap rounded-[7px] px-1.5 py-0.5 text-[10.5px] font-medium transition-colors disabled:opacity-50"
              style={{
                border: '1px solid var(--relic-hairline-strong)',
                color: 'var(--relic-text-secondary)',
              }}
            >
              {recordingSpin ? '360°…' : 'Spin'}
            </button>
          )}

          <button
            type="button"
            data-testid="cad-export-glb"
            disabled={exportingGlb}
            onClick={handleExportGlb}
            title="Download PBR glTF binary (.GLB) for Blender, Unreal, Unity, or Web"
            className="shrink-0 whitespace-nowrap rounded-[7px] px-1.5 py-0.5 font-mono text-[10px] font-medium transition-colors disabled:opacity-50"
            style={{
              border: '1px solid var(--relic-hairline-strong)',
              color: 'var(--relic-text-primary)',
            }}
          >
            GLB
          </button>
          <button
            type="button"
            data-testid="cad-export-stl"
            onClick={handleExportStl}
            title="Download watertight STL for 3D printing or CAD"
            className="shrink-0 whitespace-nowrap rounded-[7px] px-1.5 py-0.5 font-mono text-[10px] transition-colors"
            style={{
              border: '1px solid var(--relic-hairline-strong)',
              color: 'var(--relic-text-secondary)',
            }}
          >
            STL
          </button>
          {expanded && (
            <button
              type="button"
              data-testid="cad-export-obj"
              onClick={handleExportObj}
              title="Download part-grouped OBJ + MTL material file for Blender or Rhino"
              className="shrink-0 whitespace-nowrap rounded-[7px] px-1.5 py-0.5 font-mono text-[10px] transition-colors"
              style={{
                border: '1px solid var(--relic-hairline-strong)',
                color: 'var(--relic-text-secondary)',
              }}
            >
              OBJ
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function CadArtifactLayer({
  layerRef,
  theme,
  items,
  selectedIds,
  initialCamera,
  pinTargetItemId,
  onSelect,
  onInspect,
  onTogglePinMode,
  onPlacePin,
  onUpdateCadParams,
  onUpdateCadLighting,
  onUpdateCadPartMaterial,
  onSeedCadFromCanvas,
  onSwitchCadVersion,
  onSwitchCadPreset,
  onCaptureFourView,
  comments = [],
  onNotice,
}: CadArtifactLayerProps) {
  const cadItems = useMemo(() => items.filter((it) => Boolean(it.cadArtifact)), [items]);
  const hasCanvasRefs = useMemo(
    () => items.some((it) => !it.cadArtifact && it.kind !== 'folder'),
    [items],
  );
  const [interactiveIds, setInteractiveIds] = useState<Record<string, boolean>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const frameRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const itemsRef = useRef(cadItems);
  itemsRef.current = cadItems;

  const lastCamRef = useRef<{
    cam: CameraState;
    vw: number;
    vh: number;
    dragPositions: ReadonlyMap<string, { x: number; y: number }>;
  }>({
    cam: initialCamera,
    vw: typeof window !== 'undefined' ? window.innerWidth : 1440,
    vh: typeof window !== 'undefined' ? window.innerHeight : 900,
    dragPositions: new Map(),
  });

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const expandedItem = useMemo(
    () => (expandedId ? cadItems.find((it) => it.id === expandedId) ?? null : null),
    [cadItems, expandedId],
  );

  const applyTransforms = useCallback(
    (
      cam: CameraState,
      vw: number,
      vh: number,
      dragPositions: ReadonlyMap<string, { x: number; y: number }>,
    ) => {
      lastCamRef.current = { cam, vw, vh, dragPositions };
      const list = itemsRef.current;
      for (let i = 0; i < list.length; i += 1) {
        const item = list[i];
        const el = frameRefs.current.get(item.id);
        if (!el) continue;
        const pos = dragPositions.get(item.id);
        const wx = pos ? pos.x : item.x;
        const wy = pos ? pos.y : item.y;
        const [sx, sy] = worldToScreen(wx, wy, cam, vw, vh);
        const sw = item.width * cam.z;
        const sh = item.height * cam.z;
        const visible =
          cam.z >= MIN_LIVE_ZOOM &&
          sx + sw >= -80 &&
          sx <= vw + 80 &&
          sy + sh >= -80 &&
          sy <= vh + 80;
        if (!visible) {
          el.style.display = 'none';
          continue;
        }
        el.style.display = 'flex';
        el.style.width = `${Math.max(1, item.width).toFixed(2)}px`;
        el.style.height = `${Math.max(1, item.height).toFixed(2)}px`;
        el.style.transform = `translate3d(${sx.toFixed(2)}px, ${sy.toFixed(2)}px, 0) scale(${cam.z.toFixed(5)})`;
      }
    },
    [],
  );

  useImperativeHandle(layerRef, () => ({ syncTransform: applyTransforms }), [applyTransforms]);

  useEffect(() => {
    const { cam, vw, vh, dragPositions } = lastCamRef.current;
    applyTransforms(cam, vw, vh, dragPositions);
  }, [applyTransforms, cadItems]);

  useEffect(() => {
    if (!expandedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setExpandedId(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [expandedId]);

  if (cadItems.length === 0) return null;

  const darkTheme = theme === 'dark';

  return (
    <>
      <div
        className="pointer-events-none fixed inset-0 z-10 overflow-hidden"
        aria-label="3D CAD studio windows"
      >
        {cadItems.map((item) => {
          const cad = item.cadArtifact!;
          const isSelected = selectedSet.has(item.id);
          const isInteractive = Boolean(interactiveIds[item.id]);
          const isPinMode = pinTargetItemId === item.id;

          return (
            <div
              key={item.id}
              ref={(el) => {
                if (el) frameRefs.current.set(item.id, el);
                else frameRefs.current.delete(item.id);
              }}
              data-testid={`cad-window-${item.id}`}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: `${item.width}px`,
                height: `${item.height}px`,
                transformOrigin: '0 0',
                display: 'none',
                willChange: 'transform',
                pointerEvents: 'none',
                borderRadius: '16px',
                border: isSelected
                  ? '1.5px solid var(--relic-accent)'
                  : '1px solid var(--relic-hairline-strong)',
                boxShadow: 'var(--relic-card-shadow)',
              }}
              className="flex-col overflow-hidden"
            >
              <CadViewportSurface
                item={item}
                cad={cad}
                darkTheme={darkTheme}
                interactive={isInteractive}
                pinMode={isPinMode}
                hasCanvasRefs={hasCanvasRefs}
                onSelect={() => onSelect([item.id])}
                onInspect={() => onInspect(item.id)}
                onToggleInteractive={() =>
                  setInteractiveIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                }
                onTogglePinMode={() => onTogglePinMode(isPinMode ? null : item.id)}
                onToggleExpand={() => setExpandedId(item.id)}
                onPlacePin={(rx, ry, surface3d) => onPlacePin(item.id, rx, ry, surface3d)}
                onUpdateParams={(params) => onUpdateCadParams(item.id, params)}
                onUpdateLighting={(preset, ratio, axis) =>
                  onUpdateCadLighting(item.id, preset, ratio, axis)
                }
                onUpdatePartMaterial={
                  onUpdateCadPartMaterial
                    ? (partId, material) => onUpdateCadPartMaterial(item.id, partId, material)
                    : undefined
                }
                onSeedFromCanvas={
                  onSeedCadFromCanvas ? () => onSeedCadFromCanvas(item.id) : undefined
                }
                onSwitchVersion={(v) => onSwitchCadVersion(item.id, v)}
                onSwitchPreset={
                  onSwitchCadPreset ? (presetId) => onSwitchCadPreset(item.id, presetId) : undefined
                }
                onCaptureFourView={(blob, title) => onCaptureFourView(item.id, blob, title)}
                openPins={comments.filter((c) => c.itemId === item.id && c.status === 'open')}
                onNotice={onNotice}
              />
            </div>
          );
        })}
      </div>

      {/* Fullscreen 3D CAD Studio Modal */}
      {expandedItem && expandedItem.cadArtifact && (
        <div
          data-testid="cad-fullscreen-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 sm:p-6"
          onClick={() => setExpandedId(null)}
        >
          <div
            className="h-[88vh] w-[92vw] max-w-[1320px] overflow-hidden rounded-[18px]"
            style={{
              border: '1px solid var(--relic-hairline-strong)',
              boxShadow: '0 24px 80px rgba(0,0,0,0.48)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <CadViewportSurface
              item={expandedItem}
              cad={expandedItem.cadArtifact}
              darkTheme={darkTheme}
              interactive
              pinMode={false}
              expanded
              hasCanvasRefs={hasCanvasRefs}
              onSelect={() => onSelect([expandedItem.id])}
              onInspect={() => onInspect(expandedItem.id)}
              onToggleInteractive={() => {}}
              onTogglePinMode={() => {}}
              onToggleExpand={() => setExpandedId(null)}
              onPlacePin={() => {}}
              onUpdateParams={(params) => onUpdateCadParams(expandedItem.id, params)}
              onUpdateLighting={(preset, ratio, axis) =>
                onUpdateCadLighting(expandedItem.id, preset, ratio, axis)
              }
              onUpdatePartMaterial={
                onUpdateCadPartMaterial
                  ? (partId, material) => onUpdateCadPartMaterial(expandedItem.id, partId, material)
                  : undefined
              }
              onSeedFromCanvas={
                onSeedCadFromCanvas ? () => onSeedCadFromCanvas(expandedItem.id) : undefined
              }
              onSwitchVersion={(v) => onSwitchCadVersion(expandedItem.id, v)}
              onSwitchPreset={
                onSwitchCadPreset
                  ? (presetId) => onSwitchCadPreset(expandedItem.id, presetId)
                  : undefined
              }
              onCaptureFourView={(blob, title) => onCaptureFourView(expandedItem.id, blob, title)}
              openPins={comments.filter(
                (c) => c.itemId === expandedItem.id && c.status === 'open',
              )}
              onNotice={onNotice}
            />
          </div>
        </div>
      )}
    </>
  );
}

export default CadArtifactLayer;
