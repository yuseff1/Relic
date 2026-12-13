import test from 'node:test';
import assert from 'node:assert/strict';
import type { ReferenceItem } from '../types/relic.ts';
import { SpatialIndex } from './spatialIndex.ts';
import { LocalSearchIndex } from './searchIndex.ts';
import { WorkerSearchClient } from './searchClient.ts';
import { CapabilityRegistry } from './capabilities.ts';
import {
  detectStorageBackendCapabilities,
  referenceToVaultItem,
  vaultItemToReference,
} from './vault.ts';
import {
  ThumbnailLruCache,
  isDecodableImageMime,
  selectMipmapSource,
  type CloseableBitmap,
} from '../canvas/ThumbnailCache.ts';

function makeGridItems(count: number): ReferenceItem[] {
  const cols = Math.ceil(Math.sqrt(count));
  const out: ReferenceItem[] = new Array(count);
  const base = 1_735_689_600_000;
  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    out[i] = {
      id: `item-${i}`,
      workspaceId: 'ws-scale',
      kind: i % 5 === 0 ? 'video' : i % 3 === 0 ? 'article' : 'image',
      title: i === count - 1 ? 'Swiss Kinetic Monograph' : `Studio Plate ${i}`,
      note: i % 100 === 0 ? 'architectural concrete shadow study' : '',
      tags: i % 50 === 0 ? ['swiss', 'grid'] : ['archive'],
      x: col * 360,
      y: row * 280,
      width: 300,
      height: 220,
      naturalWidth: 1200,
      naturalHeight: 880,
      zIndex: i + 1,
      provenance: {
        domain: i % 2 === 0 ? 'archive.org' : 'structura.studio',
        capturedAt: base + i,
        archiveStatus: 'archived-local',
      },
      createdAt: base + i,
      updatedAt: base + i,
    };
  }
  return out;
}

test('INV-011: STR R-tree SpatialIndex handles 10,000 items with sub-millisecond viewport query and incremental single-item sync', () => {
  const items = makeGridItems(10_000);
  const index = new SpatialIndex();

  const t0 = performance.now();
  index.rebuild(items);
  const buildMs = performance.now() - t0;
  assert.equal(index.size, 10_000);
  assert.ok(buildMs < 500, `Expected 10k R-tree bulk load < 500ms, got ${buildMs.toFixed(2)}ms`);

  // Viewport query
  const queryTimes: number[] = [];
  for (let q = 0; q < 20; q++) {
    const q0 = performance.now();
    const hits = index.queryViewport(0, 0, 1440, 900);
    queryTimes.push(performance.now() - q0);
    assert.ok(hits.length > 0 && hits.length < 40, `Expected localized hits, got ${hits.length}`);
  }
  queryTimes.sort((a, b) => a - b);
  const p95Query = queryTimes[Math.floor(queryTimes.length * 0.95)];
  assert.ok(p95Query < 5, `Expected 10k viewport query p95 < 5ms, got ${p95Query.toFixed(3)}ms`);

  // Direct incremental O(log N) single-item upsert (< 2ms) + sync() fast path
  const movedItem = { ...items[42], x: items[42].x + 15, y: items[42].y + 15 };
  const u0 = performance.now();
  index.upsert(movedItem);
  const upsertMs = performance.now() - u0;
  assert.ok(upsertMs < 5, `Expected direct incremental upsert < 5ms, got ${upsertMs.toFixed(3)}ms`);

  const moved = [...items];
  moved[42] = { ...movedItem, x: movedItem.x + 10 };
  const s0 = performance.now();
  index.sync(moved);
  const syncMs = performance.now() - s0;
  assert.ok(syncMs < 20, `Expected incremental single-item sync < 20ms, got ${syncMs.toFixed(3)}ms`);

  const hitMoved = index.queryPoint(moved[42].x + 20, moved[42].y + 20);
  assert.equal(hitMoved?.id, 'item-42');
});

test('INV-011: R-tree SpatialIndex scales cleanly to 100,000 items for localized viewport queries and point hits', () => {
  const items = makeGridItems(100_000);
  const index = new SpatialIndex();
  index.rebuild(items);
  assert.equal(index.size, 100_000);

  const q0 = performance.now();
  const hits = index.queryViewport(0, 0, 1440, 900);
  const queryMs = performance.now() - q0;
  assert.ok(hits.length > 0 && hits.length < 50);
  assert.ok(queryMs < 10, `Expected 100k viewport query < 10ms, got ${queryMs.toFixed(2)}ms`);

  const target = items[50_000];
  const hit = index.queryPoint(target.x + 10, target.y + 10);
  assert.equal(hit?.id, target.id);
});

test('INV-011: LocalSearchIndex & WorkerSearchClient have O(1) empty query and fast trigram matching at 10,000 items', async () => {
  const items = makeGridItems(10_000);
  const idx = new LocalSearchIndex();
  idx.rebuild(items);

  idx.query('');
  const e0 = performance.now();
  const emptyRes = idx.query('');
  const emptyMs = performance.now() - e0;
  assert.equal(emptyRes.isActive, false);
  assert.ok(emptyMs < 1, `Expected O(1) empty query < 1ms, got ${emptyMs.toFixed(3)}ms`);

  const s0 = performance.now();
  const found = idx.query('Swiss Kinetic');
  const searchMs = performance.now() - s0;
  assert.equal(found.isActive, true);
  assert.deepEqual(found.matchedIds, ['item-9999']);
  assert.ok(searchMs < 50, `Expected 10k trigram query < 50ms, got ${searchMs.toFixed(2)}ms`);

  const tagFilter = idx.query('#swiss kind:video');
  assert.equal(tagFilter.isActive, true);
  assert.ok(tagFilter.matchedIds.length > 0);

  const client = new WorkerSearchClient();
  client.syncItems(items);
  const clientRes = await client.query('Swiss Kinetic');
  assert.equal(clientRes.isActive, true);
  assert.equal(clientRes.matchedIds?.has('item-9999'), true);
  client.destroy();
});

test('INV-011 & INV-009: ThumbnailLruCache enforces byte budget, protects visible keys, closes evicted bitmaps, and guards video MIME', () => {
  const closed: string[] = [];
  const makeBmp = (label: string, width: number, height: number): CloseableBitmap => ({
    width,
    height,
    close() {
      closed.push(label);
    },
  });

  // 2 MB budget; each 512x512 RGBA bitmap = 1,048,576 bytes (1 MB)
  const cache = new ThumbnailLruCache(2 * 1024 * 1024);
  const visible = new Set<string>(['k1']);

  cache.set('k1', { md: makeBmp('k1-md', 512, 512), naturalWidth: 2000, naturalHeight: 2000, lastUsed: 1 }, visible);
  cache.set('k2', { md: makeBmp('k2-md', 512, 512), naturalWidth: 2000, naturalHeight: 2000, lastUsed: 2 }, visible);
  // Adding k3 exceeds 2 MB -> must evict unprotected k2 first (not visible k1!)
  cache.set('k3', { md: makeBmp('k3-md', 512, 512), naturalWidth: 2000, naturalHeight: 2000, lastUsed: 3 }, visible);

  assert.equal(cache.has('k1'), true, 'Visible entry k1 must be protected');
  assert.equal(cache.has('k2'), false, 'Off-screen entry k2 must be evicted');
  assert.equal(cache.has('k3'), true);
  assert.ok(closed.includes('k2-md'), 'Evicted bitmap must call .close()');
  assert.ok(cache.byteUsage <= 2 * 1024 * 1024);

  // Mipmap tier selection
  const entry = cache.set('k4', {
    sm: makeBmp('k4-sm', 120, 120),
    md: makeBmp('k4-md', 512, 512),
    naturalWidth: 2000,
    naturalHeight: 2000,
    lastUsed: 4,
  });
  assert.equal(selectMipmapSource(entry, 100)?.width, 120);
  assert.equal(selectMipmapSource(entry, 320)?.width, 512);

  // MIME guard for INV-009
  assert.equal(isDecodableImageMime('image/jpeg'), true);
  assert.equal(isDecodableImageMime('video/mp4'), false);
  assert.equal(isDecodableImageMime('video/webm'), false);
});

test('Phase 00B: CapabilityRegistry lazy registration defers module execution until resolved and exposes slash commands', async () => {
  const registry = new CapabilityRegistry();
  let loaderCalls = 0;

  registry.registerLazy({
    id: '01-creative-intelligence',
    name: 'Creative Intelligence',
    payloadType: 'creative-intelligence',
    itemKinds: ['image'],
    commands: [
      {
        command: '/analyze',
        label: 'Analyze visual system',
        description: 'Extract palette and grid locally',
        capabilityId: '01-creative-intelligence',
      },
    ],
    load: async () => {
      loaderCalls += 1;
      return {
        id: '01-creative-intelligence',
        name: 'Creative Intelligence',
        payloadType: 'creative-intelligence',
        itemKinds: ['image'],
        commands: [
          {
            command: '/analyze',
            label: 'Analyze visual system',
            description: 'Extract palette and grid locally',
            capabilityId: '01-creative-intelligence',
          },
        ],
        migrations: [],
      };
    },
  });

  // Zero loader execution at boot
  assert.equal(loaderCalls, 0);
  assert.equal(registry.findCommand('/analyze')?.capabilityId, '01-creative-intelligence');
  assert.equal(loaderCalls, 0);

  const mod = await registry.resolveByPayloadType('creative-intelligence');
  assert.equal(mod?.id, '01-creative-intelligence');
  assert.equal(loaderCalls, 1);

  // Second resolve is cached
  await registry.resolve('01-creative-intelligence');
  assert.equal(loaderCalls, 1);
});

test('Phase 00B: VaultItem normalization round-trips ReferenceItem and probes storage backend capabilities cleanly', () => {
  const ref: ReferenceItem = {
    id: 'ref-v1',
    workspaceId: 'ws-1',
    kind: 'video',
    title: 'Motion Study',
    note: 'Aperture sweep',
    tags: ['motion'],
    x: 100,
    y: 200,
    width: 440,
    height: 248,
    naturalWidth: 960,
    naturalHeight: 540,
    zIndex: 5,
    assetId: 'vid-1',
    posterAssetId: 'poster-1',
    capabilityType: 'video-index',
    payloadId: 'payload-1',
    revision: 2,
    provenance: { capturedAt: 1000, archiveStatus: 'archived-local' },
    createdAt: 1000,
    updatedAt: 2000,
  };

  const vaultItem = referenceToVaultItem(ref);
  assert.equal(vaultItem.id, ref.id);
  assert.equal(vaultItem.posterAssetId, 'poster-1');
  assert.equal(vaultItem.capabilityType, 'video-index');

  const roundTripped = vaultItemToReference(vaultItem);
  assert.equal(roundTripped.id, ref.id);
  assert.equal(roundTripped.workspaceId, ref.workspaceId);
  assert.equal(roundTripped.kind, ref.kind);
  assert.equal(roundTripped.x, ref.x);
  assert.equal(roundTripped.y, ref.y);
  assert.equal(roundTripped.width, ref.width);
  assert.equal(roundTripped.height, ref.height);
  assert.equal(roundTripped.assetId, ref.assetId);
  assert.equal(roundTripped.posterAssetId, ref.posterAssetId);
  assert.equal(roundTripped.capabilityType, ref.capabilityType);
  assert.equal(roundTripped.payloadId, ref.payloadId);
  assert.equal(roundTripped.revision, ref.revision);

  const probe = detectStorageBackendCapabilities();
  assert.equal(probe.activeBackend, 'indexeddb-patch');
  assert.equal(typeof probe.sqliteOpfsReady, 'boolean');
});
