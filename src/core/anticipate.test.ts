import test from 'node:test';
import assert from 'node:assert/strict';
import type { ReferenceItem } from '../types/relic';
import {
  anticipateSelectionActions,
  classifyCapturedText,
  deriveSelectionFolderName,
  pickContrastInk,
} from './anticipate';

function makeRef(overrides: Partial<ReferenceItem>): ReferenceItem {
  return {
    id: overrides.id ?? 'ref-1',
    workspaceId: 'ws-1',
    kind: overrides.kind ?? 'image',
    title: overrides.title ?? 'Reference',
    note: '',
    tags: overrides.tags ?? [],
    x: 0,
    y: 0,
    width: 300,
    height: 220,
    naturalWidth: 600,
    naturalHeight: 440,
    zIndex: 1,
    provenance: overrides.provenance ?? { capturedAt: 1, archiveStatus: 'archived-local' },
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

test('classifyCapturedText infers single URL, multi-URL batches, palettes, CSS fonts, and markdown notes', () => {
  const single = classifyCapturedText('are.na/editorial-typography');
  assert.equal(single.kind, 'url');

  const multi = classifyCapturedText('https://are.na/grid\nhttps://fontsinuse.com/uses/1\nhttps://are.na/grid');
  assert.equal(multi.kind, 'urls');
  if (multi.kind === 'urls') {
    assert.deepEqual(multi.urls, ['https://are.na/grid', 'https://fontsinuse.com/uses/1']);
  }

  const palette = classifyCapturedText('#d9381e, #111 #f5f2eb');
  assert.equal(palette.kind, 'palette');
  if (palette.kind === 'palette') {
    assert.deepEqual(palette.colors, ['#D9381E', '#111111', '#F5F2EB']);
    assert.equal(palette.primaryHex, '#D9381E');
    assert.equal(palette.inkHex, '#FFFFFF');
  }

  assert.equal(pickContrastInk('#F5F2EB'), '#111111');
  assert.equal(pickContrastInk('#141414'), '#FFFFFF');

  const font = classifyCapturedText('font-family: "Fraunces", Georgia, serif;');
  assert.equal(font.kind, 'typography');
  if (font.kind === 'typography') {
    assert.equal(font.family, 'Fraunces');
    assert.equal(font.styleVariant, 'serif');
  }

  const note = classifyCapturedText('# Swiss Grid Notes\nKeep vertical rhythm calm.');
  assert.equal(note.kind, 'note');
  if (note.kind === 'note') {
    assert.equal(note.title, 'Swiss Grid Notes');
    assert.equal(note.body, 'Keep vertical rhythm calm.');
  }
});

test('deriveSelectionFolderName infers meaningful folder titles without asking the user', () => {
  const swiss = [
    makeRef({ id: '1', kind: 'image', tags: ['swiss', 'poster'] }),
    makeRef({ id: '2', kind: 'typography', tags: ['swiss', 'grid'] }),
  ];
  assert.equal(deriveSelectionFolderName(swiss), 'Swiss');

  const types = [
    makeRef({ id: '1', kind: 'typography', tags: ['typography'] }),
    makeRef({ id: '2', kind: 'typography', tags: ['typography'] }),
  ];
  assert.equal(deriveSelectionFolderName(types), 'Type study');

  const mixed = [
    makeRef({ id: '1', kind: 'typography', tags: [] }),
    makeRef({ id: '2', kind: 'image', tags: [] }),
  ];
  assert.equal(deriveSelectionFolderName(mixed), 'Editorial direction');
});

test('anticipateSelectionActions stays empty at rest and adapts cleanly to selection mix', () => {
  assert.deepEqual(anticipateSelectionActions([]), []);

  const draft = makeRef({
    id: 'dir-1',
    kind: 'image',
    creativeDirection: {
      version: 1,
      status: 'draft',
      format: 'linkedin-portrait',
      angle: 'Editorial',
      prompt: 'test',
      kicker: 'K',
      headline: 'H',
      subhead: 'S',
      caption: 'C',
      typography: { displayFamily: 'sans', bodyFamily: 'sans', scaleRatio: 2, tracking: -0.02, headlineWeight: 600 },
      layout: { gridPreset: 'asymmetric-swiss', paddingRatio: 0.1, alignment: 'left', frameStyle: 'hairline', showGridRules: false },
      palette: { background: '#fff', surface: '#f5f5f5', ink: '#111', muted: '#666', accent: '#111' },
      restraintScore: 0.9,
      providerId: 'local',
      modelId: 'local-studio',
      attributions: [],
      appliedTasteRuleIds: [],
      generatedAt: 1,
    },
  });
  assert.deepEqual(
    anticipateSelectionActions([draft]).map((a) => a.kind),
    ['accept-direction', 'export-png', 'reject-direction'],
  );

  const swatch = makeRef({
    id: 'sw-1',
    kind: 'typography',
    title: 'Palette · 3 tones',
    typography: {
      family: 'Palette · 3 tones',
      specimenGlyph: '#D9381E',
      specimenLine: '#D9381E · #171717 · #F5F2EB',
      weights: '3 swatches',
      classification: 'Color swatch',
      styleVariant: 'mono',
      backgroundHex: '#D9381E',
      inkHex: '#FFFFFF',
    },
  });
  assert.equal(anticipateSelectionActions([swatch])[0].label, '3 directions with this palette');

  const pair = [
    makeRef({ id: '1', kind: 'image', tags: ['brutalist'] }),
    makeRef({ id: '2', kind: 'typography', tags: ['brutalist'] }),
  ];
  const pairActions = anticipateSelectionActions(pair);
  assert.equal(pairActions.length, 2);
  assert.equal(pairActions[0].label, 'Synthesize type & framing');
  assert.equal(pairActions[1].kind, 'group-folder');
  assert.equal(pairActions[1].folderName, 'Brutalist');
});
