import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CAD_PRESET_LIST,
  appendCadRevision,
  computeCadRevisionDiff,
  createArrakisCitadelSpec,
  createCadPresetSpec,
  evalCadExpr,
  evaluateCadModel,
  exportCadToMtl,
  exportCadToObj,
  exportCadToStl,
  seedCadFromReferences,
  switchCadVersion,
  updateCadParamValues,
  updateCadPartMaterial,
} from './cad';
import {
  referenceItemToSpatialObject,
  spatialObjectToReferenceItem,
} from '../runtime/types';
import type { CadArtifactMeta, ReferenceItem } from '../types/relic';

describe('parametric 3D CAD engine', () => {
  it('evaluates safe parameter arithmetic expressions without eval', () => {
    const vars = { batterDeg: 16, bastionH: 14, portalW: 6 };
    assert.equal(evalCadExpr('$bastionH * 0.5 + 3', vars), 10);
    assert.equal(evalCadExpr('max($portalW, 8)', vars), 8);
    assert.equal(evalCadExpr('floor(7.9)', vars), 7);
    assert.equal(evalCadExpr('($bastionH - 2) / 3', vars), 4);
    assert.equal(evalCadExpr(12.5, vars), 12.5);
  });

  it('compiles the Arrakis Citadel preset into watertight multi-part geometry', () => {
    const spec = createArrakisCitadelSpec(1700000000000);
    const compiled = evaluateCadModel(spec);

    assert.equal(spec.activeVersion, 2);
    assert.equal(spec.revisions?.length, 2);
    assert.ok(compiled.parts.length >= 16, `expected >= 16 architectural parts, got ${compiled.parts.length}`);
    assert.ok(compiled.telemetry.watertight, 'compiled mesh must report watertight');
    assert.ok(compiled.telemetry.triangleCount > 300, 'compiled citadel should have substantial triangle detail');
    assert.ok(compiled.telemetry.estimatedVolume > 1000, 'citadel volume should be positive and substantial');
    assert.ok(compiled.telemetry.partIds.includes('main_gate_portal'));
    assert.ok(compiled.telemetry.partIds.includes('citadel_main_bastion'));
    assert.ok(compiled.telemetry.bounds.width >= 25);
    assert.ok(compiled.telemetry.bounds.height >= 20);
  });

  it('rebuilds geometry deterministically when parametric sliders change', () => {
    const spec = createArrakisCitadelSpec(1700000000000);
    const before = evaluateCadModel(spec);

    const tallerSpec = updateCadParamValues(spec, { bastionH: 22, batterDeg: 8 });
    const after = evaluateCadModel(tallerSpec);

    assert.ok(
      after.telemetry.bounds.height > before.telemetry.bounds.height + 5,
      'increasing bastionH must increase total building height',
    );
    assert.ok(
      after.telemetry.estimatedVolume > before.telemetry.estimatedVolume,
      'taller + steeper walls must increase solid volume',
    );
  });

  it('exports valid ASCII STL and semantic part-grouped OBJ', () => {
    const spec = createArrakisCitadelSpec(1700000000000);
    const compiled = evaluateCadModel(spec);

    const stl = exportCadToStl(compiled, 'arrakis_citadel');
    assert.ok(stl.startsWith('solid arrakis_citadel\n'));
    assert.ok(stl.endsWith('\nendsolid arrakis_citadel'));
    const facetCount = (stl.match(/facet normal/g) ?? []).length;
    assert.equal(facetCount, compiled.telemetry.triangleCount);

    const obj = exportCadToObj(compiled, 'Arrakis Citadel');
    assert.ok(obj.includes('o citadel_main_bastion'));
    assert.ok(obj.includes('o main_gate_portal'));
    assert.ok(obj.includes('usemtl sandstone'));
    assert.ok(obj.includes('usemtl brass'));
  });

  it('supports v1/v2/v3 revision switching and appending', () => {
    const spec = createArrakisCitadelSpec(1700000000000);
    const v1 = switchCadVersion(spec, 1);
    assert.equal(v1.activeVersion, 1);
    assert.ok((v1.telemetry?.partCount ?? 0) < (spec.telemetry?.partCount ?? 0));

    const v3 = appendCadRevision(
      v1,
      {
        label: 'Wide desert portal',
        params: v1.params.map((p) => (p.id === 'portalW' ? { ...p, value: 9.2 } : p)),
      },
      1700000009000,
    );
    assert.equal(v3.activeVersion, 3);
    assert.equal(v3.revisions?.length, 3);
  });

  it('compiles concave extrude, lathe revolve, and pierced cutout ops into watertight solids', () => {
    const spec: CadArtifactMeta = {
      lightingPreset: 'arrakis',
      params: [{ id: 'h', label: 'Height', value: 8, min: 4, max: 16, step: 0.5, unit: 'm' }],
      parts: [
        {
          id: 'l_wing_extrude',
          label: 'Concave L-Wing',
          op: 'extrude',
          material: 'concrete',
          profile: [
            [-6, -4],
            [6, -4],
            [6, -1],
            [-2, -1],
            [-2, 5],
            [-6, 5],
          ],
          height: '$h',
          topScale: 0.92,
          pos: [0, 0, 0],
        },
        {
          id: 'observatory_dome',
          label: 'Lathe Dome',
          op: 'revolve',
          material: 'brass',
          profile: [
            [0.01, 0],
            [4.5, 0],
            [4.5, 1.5],
            [3.2, 3.8],
            [1.2, 4.9],
            [0.01, 5.2],
          ],
          segments: 24,
          pos: [10, 0, 0],
        },
        {
          id: 'pierced_facade',
          label: 'Pierced Window Wall',
          op: 'cutout',
          material: 'sandstone',
          width: 12,
          height: 6,
          depth: 1.4,
          cols: 3,
          rows: 2,
          frame: 0.5,
          sillHeight: 1.0,
          pos: [0, 0, 10],
        },
      ],
    };

    const compiled = evaluateCadModel(spec);
    assert.equal(compiled.parts.length, 3);
    assert.ok(compiled.telemetry.watertight, 'extrude + revolve + cutout must all be watertight');
    for (const part of compiled.parts) {
      assert.ok(part.triangleCount > 12, `${part.id} should produce rich geometry`);
      assert.ok(part.volume > 1, `${part.id} should have positive solid volume, got ${part.volume}`);
    }
  });

  it('compiles all 4 built-in CAD presets (v1 and v2) and computes meaningful v1 -> v2 diffs', () => {
    assert.equal(CAD_PRESET_LIST.length, 4);
    for (const entry of CAD_PRESET_LIST) {
      const spec = createCadPresetSpec(entry.id, 1700000000000);
      assert.equal(spec.presetId, entry.id);
      assert.equal(spec.activeVersion, 2);
      assert.ok((spec.revisions?.length ?? 0) >= 2, `${entry.id} should include v1 and v2`);

      const compiledV2 = evaluateCadModel(spec);
      assert.ok(compiledV2.telemetry.watertight, `${entry.id} v2 must be watertight`);
      assert.ok(compiledV2.telemetry.partCount >= 5, `${entry.id} v2 should have >= 5 parts`);
      assert.ok(compiledV2.telemetry.estimatedVolume > 50, `${entry.id} v2 volume should be positive`);

      const v1Spec = switchCadVersion(spec, 1);
      const compiledV1 = evaluateCadModel(v1Spec);
      assert.ok(compiledV1.telemetry.watertight, `${entry.id} v1 must be watertight`);

      const diff = computeCadRevisionDiff(spec);
      assert.ok(diff, `${entry.id} should compute a non-null v1 -> v2 diff`);
      assert.equal(diff!.fromVersion, 1);
      assert.equal(diff!.toVersion, 2);
      assert.ok(
        diff!.addedPartIds.length > 0 || diff!.modifiedPartIds.length > 0 || diff!.paramDeltas.length > 0,
        `${entry.id} diff must capture actual changes between v1 and v2`,
      );
      assert.ok(diff!.summary.includes('vs v1'));
    }
  });

  it('compiles loft, sweep, dome, and symmetry mirror (x/z/xz) into watertight geometry + MTL', () => {
    const spec: CadArtifactMeta = {
      lightingPreset: 'noir',
      params: [{ id: 'twist', label: 'Twist', value: 24, min: 0, max: 60, step: 2, unit: '°' }],
      parts: [
        {
          id: 'twisted_spire_loft',
          label: 'Twisted Loft Tower',
          op: 'loft',
          material: 'terracotta',
          segments: 16,
          sections: [
            { y: 0, rx: 5, rz: 4, rotY: 0 },
            { y: 6, rx: 3.8, rz: 3.2, rotY: '$twist' },
            { y: 12, rx: 2.2, rz: 2.0, rotY: '$twist * 2' },
          ],
          pos: [0, 0, 0],
        },
        {
          id: 'structural_arch_sweep',
          label: 'Swept Structural Rib',
          op: 'sweep',
          material: 'anodized',
          radius: 0.45,
          sides: 8,
          path: [
            [-6, 0, 0],
            [-4, 5, 0],
            [0, 7, 0],
            [4, 5, 0],
            [6, 0, 0],
          ],
          pos: [0, 0, 6],
        },
        {
          id: 'oculus_glass_dome',
          label: 'Oculus Glass Dome',
          op: 'dome',
          material: 'glass',
          radius: 4.5,
          height: 3.4,
          oculusRadius: 0.9,
          segments: 20,
          rings: 8,
          pos: [0, 12, 0],
        },
        {
          id: 'mirrored_fin',
          label: 'Mirrored Timber Fin',
          op: 'box',
          material: 'timber',
          size: [1.2, 6, 2.4],
          pos: [7, 0, 3],
          mirror: 'xz',
        },
      ],
    };

    const compiled = evaluateCadModel(spec);
    assert.equal(compiled.parts.length, 4);
    assert.ok(compiled.telemetry.watertight, 'loft + sweep + dome + mirrored box must be watertight');

    const mirrored = compiled.parts.find((p) => p.id === 'mirrored_fin')!;
    // 1 box = 12 tris; mirror 'xz' produces 4 quadrants = 48 tris
    assert.equal(mirrored.triangleCount, 48);
    assert.ok(mirrored.bounds.minX < -6 && mirrored.bounds.maxX > 6);
    assert.ok(mirrored.bounds.minZ < -3 && mirrored.bounds.maxZ > 3);

    const mtl = exportCadToMtl(compiled);
    assert.ok(mtl.includes('newmtl terracotta'));
    assert.ok(mtl.includes('newmtl glass'));
    assert.ok(mtl.includes('d 0.36'), 'glass material must include alpha opacity in MTL');
  });

  it('updates part materials live and seeds a tailored 3D study from canvas references', () => {
    const spec = createArrakisCitadelSpec(1700000000000);
    const updated = updateCadPartMaterial(spec, 'citadel_main_bastion', 'obsidian');
    const bastion = updated.parts.find((p) => p.id === 'citadel_main_bastion');
    assert.equal(bastion?.material, 'obsidian');

    const mockRefs: ReferenceItem[] = [
      {
        id: 'ref-pal',
        workspaceId: 'ws',
        folderId: 'root:ws',
        kind: 'typography',
        title: 'Coastal Cliff Concrete Palette',
        subtitle: '#1C1D20 · #8B8E93 · #E4DFD5',
        note: 'Ocean cliff residence cantilever in cast concrete and glass',
        tags: ['cliff', 'cantilever', 'concrete'],
        x: 0,
        y: 0,
        width: 360,
        height: 220,
        naturalWidth: 720,
        naturalHeight: 440,
        zIndex: 1,
        typography: {
          family: 'Coastal Palette',
          specimenGlyph: '#1C1D20',
          specimenLine: '#1C1D20 · #8B8E93 · #E4DFD5',
          weights: '3 swatches',
          classification: 'Color swatch',
          styleVariant: 'mono',
          backgroundHex: '#1C1D20',
        },
        provenance: { capturedAt: 1, archiveStatus: 'archived-local' },
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    const seeded = seedCadFromReferences(mockRefs, 1700000005000);
    assert.equal(seeded.presetId, 'cliff-house');
    assert.ok(seeded.usedColors.includes('#1C1D20'));
    assert.ok(seeded.cad.telemetry?.watertight);
  });

  it('preserves cadArtifact through runtime SpatialObject persistence round-trip', () => {
    const cad = createArrakisCitadelSpec(1700000000000);
    const item: ReferenceItem = {
      id: 'cad-persist-1',
      workspaceId: 'ws-test',
      folderId: 'root:ws-test',
      kind: 'website',
      title: 'Arrakis Citadel — Monolith Study',
      subtitle: '30×26×22.5m · 18 parts',
      note: cad.summary ?? '',
      tags: ['3d-cad'],
      x: 120,
      y: 80,
      width: 640,
      height: 500,
      naturalWidth: 1280,
      naturalHeight: 1000,
      zIndex: 4,
      cadArtifact: cad,
      provenance: { capturedAt: 1, archiveStatus: 'archived-local' },
      createdAt: 1,
      updatedAt: 1,
    };

    const spatial = referenceItemToSpatialObject(item);
    const restored = spatialObjectToReferenceItem(spatial);
    assert.ok(restored.cadArtifact, 'cadArtifact must never be stripped during persistence');
    assert.equal(restored.cadArtifact?.parts.length, cad.parts.length);
    assert.equal(restored.cadArtifact?.activeVersion, cad.activeVersion);
    assert.equal(restored.cadArtifact?.presetId, 'arrakis-citadel');
  });
});


