import { cloneReferences } from '../core/history';
import { MemoryRuntimeStorage } from '../runtime/storagePort';
import { RelicRuntime } from '../runtime/engine';
import { HUMAN_UI_ACTOR, referenceItemToSpatialObject, rootFolderId } from '../runtime/types';
import type { ReferenceItem, SpatialFolder, Workspace } from '../types/relic';

export const DEMO_WORKSPACE_ID = 'demo-studio-fixtures';

export function createDemoWorkspace(): Workspace {
  const now = 1735689600000;
  return {
    id: DEMO_WORKSPACE_ID,
    name: 'Demo Studio',
    isDemo: true,
    camera: { x: 40, y: 10, z: 0.72 },
    revision: 0,
    createdAt: now,
    updatedAt: now,
  };
}

let cachedDemoFixtures: ReferenceItem[] | null = null;

/**
 * Lazy-loads the 5 Demo Studio JPEGs (~3.96 MB) via dynamic import() ONLY when
 * Demo Studio is opened (`?demo=1` or Workspace menu), keeping 0 kB of demo media
 * in the initial canvas boot chunk (INV-024).
 */
export async function loadDemoFixtures(): Promise<ReferenceItem[]> {
  if (cachedDemoFixtures) {
    return cachedDemoFixtures.map((it) => ({
      ...it,
      tags: [...it.tags],
      provenance: { ...it.provenance },
      typography: it.typography ? { ...it.typography } : undefined,
      article: it.article ? { ...it.article } : undefined,
      video: it.video ? { ...it.video } : undefined,
    }));
  }

  const [
    { default: brutalistConcreteImg },
    { default: swissPosterImg },
    { default: editorialFashionImg },
    { default: industrialAudioImg },
    { default: websiteEditorialImg },
  ] = await Promise.all([
    import('../assets/images/fixture_brutalist_concrete_1797085448728.jpg'),
    import('../assets/images/fixture_swiss_poster_1797085447037.jpg'),
    import('../assets/images/fixture_editorial_fashion_1797085449585.jpg'),
    import('../assets/images/fixture_industrial_audio_1797085448962.jpg'),
    import('../assets/images/fixture_website_editorial_1797085448215.jpg'),
  ]);

  const base = 1735689600000;
  cachedDemoFixtures = [
    {
      id: 'demo-brutalist',
      workspaceId: DEMO_WORKSPACE_ID,
      kind: 'image',
      title: 'Concrete Atrium Light Shaft',
      subtitle: 'Architectural Study · 35mm',
      note: 'Diagonal afternoon sun slicing raw board-formed concrete. Study how a single bright plane carries the entire tonal range.',
      tags: ['architecture', 'light', 'brutalism', 'photography'],
      x: -540,
      y: -300,
      width: 285,
      height: 380,
      naturalWidth: 900,
      naturalHeight: 1200,
      zIndex: 1,
      fixtureSrc: brutalistConcreteImg,
      provenance: {
        author: 'Archive Study 14',
        capturedAt: base + 1000,
        archiveStatus: 'demo-fixture',
        originalFilename: 'concrete-atrium-35mm.jpg',
        mimeType: 'image/jpeg',
      },
      createdAt: base + 1000,
      updatedAt: base + 1000,
    },
    {
      id: 'demo-swiss-poster',
      workspaceId: DEMO_WORKSPACE_ID,
      kind: 'image',
      title: 'Internationale Grafik Ausstellung 1962',
      subtitle: 'Kunsthalle Zürich · Offset Poster',
      note: 'Saved for the red circle cutting across the vertical charcoal column and the crisp diagonal tension line.',
      tags: ['swiss', 'poster', 'grid', 'graphic-design', 'color'],
      x: -215,
      y: -335,
      width: 278,
      height: 370,
      naturalWidth: 900,
      naturalHeight: 1200,
      zIndex: 2,
      fixtureSrc: swissPosterImg,
      provenance: {
        author: 'Forum für Form',
        domain: 'archive.kunsthallezurich.ch',
        capturedAt: base + 2000,
        archiveStatus: 'demo-fixture',
        originalFilename: 'internationale-grafik-1962.jpg',
        mimeType: 'image/jpeg',
      },
      createdAt: base + 2000,
      updatedAt: base + 2000,
    },
    {
      id: 'demo-website',
      workspaceId: DEMO_WORKSPACE_ID,
      kind: 'website',
      title: 'Structura — Architectural Monograph 07',
      subtitle: 'Niels Olsen Architects · The Nordic Light',
      note: 'Restrained dark editorial grid. Quiet top bar, serif monograph display against hairline rules.',
      tags: ['website', 'editorial', 'dark-ui', 'architecture'],
      x: 105,
      y: -305,
      width: 440,
      height: 274,
      naturalWidth: 1600,
      naturalHeight: 900,
      zIndex: 3,
      fixtureSrc: websiteEditorialImg,
      provenance: {
        sourceUrl: 'https://structura.studio/monograph-07',
        domain: 'structura.studio',
        platform: 'Web',
        capturedAt: base + 3000,
        archiveStatus: 'demo-fixture',
      },
      createdAt: base + 3000,
      updatedAt: base + 3000,
    },
    {
      id: 'demo-video',
      workspaceId: DEMO_WORKSPACE_ID,
      kind: 'video',
      title: 'Light Study 04 — Architectural Aperture',
      subtitle: '24 fps Motion Reference · 00:08.0',
      note: 'Observe the pacing of the sweeping light bar against the stationary concrete column. Extract frame at 00:03.2 for transition composition.',
      tags: ['video', 'motion', 'light', 'pacing'],
      x: 105,
      y: 12,
      width: 440,
      height: 248,
      naturalWidth: 960,
      naturalHeight: 540,
      zIndex: 4,
      video: {
        durationSec: 8,
        fps: 24,
        syntheticPreset: 'bauhaus-light',
        currentPreviewSec: 2.6,
      },
      provenance: {
        author: 'Motion Archive',
        capturedAt: base + 4000,
        archiveStatus: 'demo-fixture',
        originalFilename: 'light-study-04.webm',
        mimeType: 'video/webm',
      },
      createdAt: base + 4000,
      updatedAt: base + 4000,
    },
    {
      id: 'demo-industrial',
      workspaceId: DEMO_WORKSPACE_ID,
      kind: 'image',
      title: 'Audio 01 — Anodized Rotary Control',
      subtitle: 'Industrial Hardware Reference',
      note: 'Single vermilion indicator notch on knurled aluminum. Tactile affordance without visual clutter.',
      tags: ['industrial', 'hardware', 'rams', 'tactile'],
      x: -540,
      y: 120,
      width: 285,
      height: 285,
      naturalWidth: 1024,
      naturalHeight: 1024,
      zIndex: 5,
      fixtureSrc: industrialAudioImg,
      provenance: {
        author: 'Industrial Design Archive',
        capturedAt: base + 5000,
        archiveStatus: 'demo-fixture',
        originalFilename: 'audio-01-hardware.jpg',
        mimeType: 'image/jpeg',
      },
      createdAt: base + 5000,
      updatedAt: base + 5000,
    },
    {
      id: 'demo-still-life',
      workspaceId: DEMO_WORKSPACE_ID,
      kind: 'image',
      title: 'Pleated Linen & Raw Vessel',
      subtitle: 'Medium Format Still Life',
      note: 'Raking side window light revealing woven textile rhythm beside matte unglazed clay.',
      tags: ['photography', 'texture', 'monochrome', 'editorial'],
      x: -215,
      y: 78,
      width: 278,
      height: 208,
      naturalWidth: 1200,
      naturalHeight: 900,
      zIndex: 6,
      fixtureSrc: editorialFashionImg,
      provenance: {
        author: 'Atelier Nord',
        capturedAt: base + 6000,
        archiveStatus: 'demo-fixture',
        originalFilename: 'pleated-linen-vessel.jpg',
        mimeType: 'image/jpeg',
      },
      createdAt: base + 6000,
      updatedAt: base + 6000,
    },
    {
      id: 'demo-typography',
      workspaceId: DEMO_WORKSPACE_ID,
      kind: 'typography',
      title: 'Neue Haas Unica · Specimen',
      subtitle: 'Neo-Grotesque · Optical Tracking Study',
      note: 'Tight -0.02em display tracking paired with open tabular numerals for tool interfaces.',
      tags: ['typography', 'swiss', 'specimen', 'interface'],
      x: -215,
      y: 320,
      width: 278,
      height: 175,
      naturalWidth: 556,
      naturalHeight: 350,
      zIndex: 7,
      typography: {
        family: 'System Neo-Grotesque',
        foundry: 'Optical Study · 1980',
        specimenGlyph: 'Ag',
        specimenLine: '0123456789 · Quiet precision',
        weights: '400 · 500 · 600',
        classification: 'Neo-Grotesque Sans',
        styleVariant: 'sans',
      },
      provenance: {
        sourceUrl: 'https://fontsinuse.com',
        domain: 'fontsinuse.com',
        platform: 'Fonts In Use',
        capturedAt: base + 7000,
        archiveStatus: 'demo-fixture',
      },
      createdAt: base + 7000,
      updatedAt: base + 7000,
    },
    {
      id: 'demo-article',
      workspaceId: DEMO_WORKSPACE_ID,
      kind: 'article',
      title: 'On Spatial Memory in Creative Tools',
      subtitle: 'Why Designers Remember Where They Left Things',
      note: 'Key idea: never silently auto-sort a creative table. Spatial coordinates are part of the user’s thought structure.',
      tags: ['article', 'interaction', 'spatial', 'essay'],
      x: 105,
      y: 298,
      width: 440,
      height: 196,
      naturalWidth: 880,
      naturalHeight: 392,
      zIndex: 8,
      article: {
        publication: 'Interfaces Monograph · Issue 11',
        excerpt:
          'When references live in flat chronological feeds, recall depends on remembering names. On an infinite canvas, peripheral vision and physical position do the remembering for you.',
        readingMinutes: 6,
        publishedYear: '2026',
      },
      provenance: {
        sourceUrl: 'https://interfaces.dev/essays/spatial-memory',
        domain: 'interfaces.dev',
        author: 'M. Lindholm',
        capturedAt: base + 8000,
        archiveStatus: 'demo-fixture',
      },
      createdAt: base + 8000,
      updatedAt: base + 8000,
    },
  ];

  return loadDemoFixtures();
}

export async function bootstrapDemoRuntime(
  existingRuntime: RelicRuntime | null,
  cachedFixtures: ReferenceItem[] | null,
  demoWorkspace: Workspace,
): Promise<{ runtime: RelicRuntime; fixtures: ReferenceItem[]; folders: SpatialFolder[]; rootId: string }> {
  const fixtures = cachedFixtures ?? await loadDemoFixtures();
  const runtime = existingRuntime ?? new RelicRuntime({ storage: new MemoryRuntimeStorage(), isolationMode: 'browser-preview' });
  await runtime.init();
  await runtime.dispatch({ type: 'workspace.create', actor: HUMAN_UI_ACTOR, workspace: demoWorkspace, provenance: { source: 'ui' } });
  const rootId = rootFolderId(DEMO_WORKSPACE_ID);
  await runtime.dispatch({
    type: 'object.replaceAll',
    workspaceId: DEMO_WORKSPACE_ID,
    folderId: rootId,
    actor: HUMAN_UI_ACTOR,
    objects: fixtures.map((f) => referenceItemToSpatialObject(f)),
    recordHistory: false,
    provenance: { source: 'ui' },
  });
  runtime.clearWorkspaceHistory(DEMO_WORKSPACE_ID);
  const folders = await runtime.storage.listFolders(DEMO_WORKSPACE_ID);
  return { runtime, fixtures: cloneReferences(fixtures), folders, rootId };
}
