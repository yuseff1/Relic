import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryRuntimeStorage } from '../runtime/storagePort';
import { RelicRuntime } from '../runtime/engine';
import {
  HUMAN_UI_ACTOR,
  referenceItemToSpatialObject,
  rootFolderId,
  spatialObjectToReferenceItem,
  type Workspace,
} from '../runtime/types';
import type { ReferenceItem } from '../types/relic';
import {
  createDetailRegion,
  exportDirectionCssTokens,
  computeContrastRatio,
} from './directionModel';
import {
  addConfirmedRule,
  createEmptyTasteLedger,
  deleteConfirmedRule,
  deriveRuleDraftFromDirection,
  getApplicableConfirmedRules,
  loadTasteLedger,
  promoteSignalToConfirmedRule,
  recordInferredSignal,
  saveTasteLedger,
  updateConfirmedRule,
} from './tasteMemory';
import { assembleCreativeContext, measureContextReduction } from './contextBuilder';
import { runCreativeDirectionAgent } from '../ai/agentHarness';

function makeFounderReferences(wsId: string, folderId: string): ReferenceItem[] {
  const now = 1_700_000_000_000;
  return [
    {
      id: 'ref-swiss-poster',
      workspaceId: wsId,
      folderId,
      kind: 'image',
      title: 'Zurich Exhibition Poster 1962',
      note: 'Extreme typographic scale ratio, tight grotesque headline tracking, disciplined asymmetry.',
      tags: ['swiss', 'poster', 'typography', 'grid'],
      x: 0,
      y: 0,
      width: 300,
      height: 420,
      naturalWidth: 1200,
      naturalHeight: 1680,
      zIndex: 1,
      provenance: { archiveStatus: 'archived-local', capturedAt: now },
      detailRegions: [
        createDetailRegion({
          id: 'reg-swiss-type',
          label: 'Headline type scale',
          quality: 'typography',
          note: 'Tight -0.03em tracking and 2.4x display hierarchy',
          x: 0.08,
          y: 0.06,
          w: 0.84,
          h: 0.28,
        }),
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ref-concrete-interior',
      workspaceId: wsId,
      folderId,
      kind: 'image',
      title: 'Tadao Ando Concrete Gallery',
      note: 'Architectural framing, matte charcoal concrete tonality, calm negative space.',
      tags: ['concrete', 'architecture', 'interior', 'restraint'],
      x: 340,
      y: 0,
      width: 360,
      height: 270,
      naturalWidth: 1600,
      naturalHeight: 1200,
      zIndex: 2,
      provenance: { archiveStatus: 'archived-local', capturedAt: now },
      detailRegions: [
        createDetailRegion({
          id: 'reg-concrete-frame',
          label: 'Inset architectural frame',
          quality: 'framing',
          note: 'Generous matte perimeter quiets the composition',
          x: 0.14,
          y: 0.18,
          w: 0.72,
          h: 0.64,
        }),
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ref-studio-website',
      workspaceId: wsId,
      folderId,
      kind: 'website',
      title: 'Minimal Product Studio Site',
      note: 'Clean split editorial rhythm, hairline rules, zero decorative pills.',
      tags: ['website', 'interface', 'minimal'],
      x: 0,
      y: 460,
      width: 360,
      height: 225,
      naturalWidth: 1440,
      naturalHeight: 900,
      zIndex: 3,
      provenance: { archiveStatus: 'canonical-link', domain: 'studio.example', capturedAt: now },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ref-industrial-audio',
      workspaceId: wsId,
      folderId,
      kind: 'image',
      title: 'Braun Atelier Industrial Audio',
      note: 'Dieter Rams functional restraint, matte black housing, single high-contrast accent.',
      tags: ['braun', 'industrial', 'audio', 'restraint'],
      x: 400,
      y: 310,
      width: 320,
      height: 240,
      naturalWidth: 1280,
      naturalHeight: 960,
      zIndex: 4,
      provenance: { archiveStatus: 'archived-local', capturedAt: now },
      detailRegions: [
        createDetailRegion({
          id: 'reg-braun-restraint',
          label: 'Matte dial restraint',
          quality: 'restraint',
          note: 'No ornamental gradients, crisp monochrome contrast',
          x: 0.12,
          y: 0.2,
          w: 0.76,
          h: 0.6,
        }),
      ],
      createdAt: now,
      updatedAt: now,
    },
  ];
}

describe('Phase 5 Creative Workflow, Taste Memory & 100k Context Scaling', () => {
  it('runs the full 4-reference Swiss/Concrete/Website/Audio workflow with exact attribution, editing, Taste Memory confirmation, and reload persistence', async () => {
    const storage = new MemoryRuntimeStorage();
    const runtime = new RelicRuntime({ storage });
    await runtime.init();

    const ws: Workspace = {
      id: 'ws-founder',
      name: 'Brand Launch',
      camera: { x: 0, y: 0, z: 1 },
      revision: 1,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
    };
    const rootId = rootFolderId(ws.id);
    await runtime.dispatch({ type: 'workspace.create', workspace: ws, actor: HUMAN_UI_ACTOR });

    const refs = makeFounderReferences(ws.id, rootId);
    for (const ref of refs) {
      await runtime.dispatch({
        type: 'object.create',
        workspaceId: ws.id,
        folderId: rootId,
        object: referenceItemToSpatialObject(ref),
        actor: HUMAN_UI_ACTOR,
      });
    }

    // 1. Generate 3 LinkedIn directions from the 4 selected references + marked detail regions
    const res1 = await runCreativeDirectionAgent({
      runtime,
      workspaceId: ws.id,
      folderId: rootId,
      prompt: 'Create 3 LinkedIn visual directions for our quiet architectural product launch',
      selectedIds: refs.map((r) => r.id),
      modelId: 'local-studio',
      consentGranted: false,
    });
    assert.equal(res1.ok, true);
    if (!res1.ok) return;

    assert.equal(res1.createdItems.length, 3);
    assert.equal(res1.offline, true);
    assert.equal(res1.usage.estimatedCostUsd, 0);

    // Every generated direction must be editable, linkedin-portrait, accessible contrast >=4.5:1, and cite real selected sources/regions
    const allowedIds = new Set(refs.map((r) => r.id));
    let citedMarkedRegion = false;
    for (const dir of res1.createdItems) {
      assert.ok(dir.creativeDirection);
      const spec = dir.creativeDirection!;
      assert.equal(spec.format, 'linkedin-portrait');
      assert.ok(computeContrastRatio(spec.palette.ink, spec.palette.background) >= 4.5);
      assert.ok(spec.attributions.length >= 2);
      for (const a of spec.attributions) {
        assert.ok(allowedIds.has(a.sourceReferenceId), `hallucinated source ID ${a.sourceReferenceId}`);
        if (a.regionId) citedMarkedRegion = true;
      }
      const css = exportDirectionCssTokens(dir.title, spec);
      assert.ok(css.includes('--direction-bg:'));
      assert.ok(css.includes('--direction-scale-ratio:'));
    }
    assert.equal(citedMarkedRegion, true, 'At least one attribution must cite a marked detail region');

    // 2. Verify inferred Taste Signals are NEVER auto-applied until explicitly confirmed
    let ledger = createEmptyTasteLedger(ws.id);
    const chosen = res1.createdItems[1]; // Architectural Monolith (serif, inset, charcoal)
    const draft = deriveRuleDraftFromDirection(chosen.id, chosen.creativeDirection!);
    ledger = recordInferredSignal(ledger, {
      polarity: 'positive',
      dimension: draft.dimension,
      summary: draft.statement,
      directionId: chosen.id,
      folderId: rootId,
      sourceReferenceIds: draft.sourceReferenceIds,
      suggestedConstraint: { displayFamily: 'mono', preferredBackground: '#171716', minRestraint: 92 },
    });
    assert.equal(getApplicableConfirmedRules(ledger, rootId).length, 0, 'Inferred signals must NEVER auto-apply');

    // 3. Explicitly promote / confirm a Taste Rule and persist across simulated restart (loadTasteLedger)
    ledger = promoteSignalToConfirmedRule(ledger, ledger.inferredSignals[0].id, 'folder', rootId);
    ledger = addConfirmedRule(ledger, {
      scope: 'workspace',
      dimension: 'restraint',
      statement: 'Keep restraint high with matte charcoal ground',
      constraint: { minRestraint: 90, preferredBackground: '#151515' },
      sourceReferenceIds: ['ref-industrial-audio'],
    });
    ledger = updateConfirmedRule(ledger, ledger.confirmedRules[1].id, {
      statement: 'High restraint matte charcoal ground',
    });
    await saveTasteLedger(storage, ledger);

    const reloadedLedger = await loadTasteLedger(storage, ws.id);
    assert.equal(reloadedLedger.confirmedRules.length, 2);
    assert.equal(reloadedLedger.inferredSignals.length, 0);

    // 4. Re-run creative direction synthesis with confirmed rules active -> must apply constraints!
    const res2 = await runCreativeDirectionAgent({
      runtime,
      workspaceId: ws.id,
      folderId: rootId,
      prompt: 'Create 3 LinkedIn directions for our second release note',
      selectedIds: refs.map((r) => r.id),
      modelId: 'local-studio',
      consentGranted: false,
      tasteLedger: reloadedLedger,
    });
    assert.equal(res2.ok, true);
    if (!res2.ok) return;
    for (const dir of res2.createdItems) {
      const spec = dir.creativeDirection!;
      assert.equal(spec.typography.displayFamily, 'mono', 'Confirmed displayFamily constraint must apply');
      assert.ok(spec.restraintScore >= 92, 'Confirmed minRestraint constraint must apply');
      assert.equal(spec.appliedTasteRuleIds.length, 2);
    }

    // 5. Reload objects from storage and confirm creativeDirection & detailRegions survive lossless roundtrip
    const persisted = (await storage.listObjects(ws.id, rootId)).map(spatialObjectToReferenceItem);
    const reloadedRef = persisted.find((it) => it.id === 'ref-swiss-poster');
    const reloadedDir = persisted.find((it) => it.id === res2.createdItems[0].id);
    assert.equal(reloadedRef?.detailRegions?.[0].id, 'reg-swiss-type');
    assert.equal(reloadedDir?.creativeDirection?.typography.displayFamily, 'mono');

    // 6. Delete confirmed rule cleanly
    const pruned = deleteConfirmedRule(reloadedLedger, reloadedLedger.confirmedRules[0].id);
    assert.equal(pruned.confirmedRules.length, 1);
  });

  it('assembles compact context over a 100,000-reference library with >= 99% byte reduction and < 100 ms p95 latency', () => {
    const wsId = 'ws-scale-100k';
    const folderId = rootFolderId(wsId);
    const selectedRefs = makeFounderReferences(wsId, folderId);

    // Representative naive serialization baseline for 100,000 references (~550 B JSON metadata per reference = ~55 MB)
    const sampleItemBytes = new TextEncoder().encode(JSON.stringify(selectedRefs[0])).byteLength;
    const naive100kBaselineBytes = sampleItemBytes * 100_000;

    let ledger = createEmptyTasteLedger(wsId);
    for (let i = 0; i < 5; i++) {
      ledger = addConfirmedRule(ledger, {
        scope: 'workspace',
        dimension: 'restraint',
        statement: `Confirmed studio rule ${i + 1}`,
        constraint: { minRestraint: 85 },
        sourceReferenceIds: [selectedRefs[0].id],
      });
    }

    const timingsMs: number[] = [];
    let lastPacket = assembleCreativeContext({
      workspaceId: wsId,
      folderId,
      prompt: 'Create 3 LinkedIn directions from these 4 references',
      selectedItems: selectedRefs,
      librarySize: 100_000,
      tasteLedger: ledger,
    });

    for (let i = 0; i < 60; i++) {
      const t0 = performance.now();
      lastPacket = assembleCreativeContext({
        workspaceId: wsId,
        folderId,
        prompt: 'Create 3 LinkedIn directions from these 4 references',
        selectedItems: selectedRefs,
        librarySize: 100_000,
        tasteLedger: ledger,
      });
      timingsMs.push(performance.now() - t0);
    }

    timingsMs.sort((a, b) => a - b);
    const p95 = timingsMs[Math.floor(timingsMs.length * 0.95)];
    const reduction = measureContextReduction(lastPacket, naive100kBaselineBytes);

    assert.ok(
      reduction.reductionPct >= 99.0,
      `Expected >= 99% context byte reduction at 100k refs, got ${reduction.reductionPct}%`,
    );
    assert.ok(p95 < 100, `Expected < 100 ms p95 context assembly, got ${p95.toFixed(2)} ms`);
    assert.ok(lastPacket.stats.compactBytes < 6_000, `Compact packet should stay small, got ${lastPacket.stats.compactBytes} B`);
  });
});
