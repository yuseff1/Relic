import { invoke } from '@tauri-apps/api/core';
import type { LibrarySession } from './hooks/useLibrarySession';
import type { useCaptureActions } from './hooks/useCaptureActions';
import { restoreEmptyLibrary } from './core/validateBackup';
import type { ReferenceItem, SpatialFolder, AssetRecord } from './types/relic';
import { openRelicDb, relicStorage, S_WS, S_FOLDER, S_REF, S_ASSET, txDone, reqRes } from './core/storage';
import { computeBlobSha256 } from './core/sha256';
import { transfer } from './hooks/libraryBackup';
import { HUMAN_UI_ACTOR } from './runtime/types';

// Invoked exclusively in the isolated Windows verification profile.
export async function verify(session: LibrarySession, capture: ReturnType<typeof useCaptureActions>) {
  const hostReadyMs = await invoke<number|null>('verification_active');
  if (hostReadyMs === null) return;
  const metrics: Record<string, unknown> = { hostReadyMs, readyMs: performance.now() };
  const requireCheck = (v: unknown, name: string) => { if (!v) throw Error(name); };
  try {
    requireCheck(document.querySelector('canvas'), 'missing canvas');

    const ws = session.activeWorkspace.id;
    const listed = await session.runtime.storage.listFolders(ws);
    let nested = listed.find(f => f.name === 'Native smoke');
    metrics.phase = nested ? 'restart' : 'create';
    if (!nested) {
      requireCheck(session.itemsRef.current.length === 0, 'test profile must start empty');
      await session.createFolder('Native smoke');
      nested = (await session.runtime.storage.listFolders(ws)).find(f => f.name === 'Native smoke');
      if (!nested) throw Error('folder creation');
      const targetId = nested.id;
      const portal = session.itemsRef.current.find(item => item.folderPortal?.targetFolderId === targetId);
      if (!portal) throw Error('folder portal');
      const move = (x: number) => session.handleMoveCommit(new Map([[portal.id, { x, y: 81 }]]));
      requireCheck((await Promise.all([move(110), move(275)])).every(Boolean), 'consecutive drops');
      await session.enterFolder(nested.id);
      capture.handleCaptureNote('Quartz', 'Offline restart marker');
      for (let i=0; i<100 && !session.itemsRef.current.some(o => o.title === 'Quartz'); i++)
        await new Promise(r => setTimeout(r, 25));
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const png = await new Promise<Blob>((resolve,reject) => canvas.toBlob(b => b ? resolve(b) : reject(Error('PNG'))));
      await capture.handleCaptureFiles([new File([png], 'probe.png', {type:'image/png'})]);
    }
    requireCheck(session.activeFolderIdRef.current === nested.id, 'active folder');
    const rootItems = await session.runtime.storage.listObjects(ws, nested.parentFolderId!);
    const dropped = rootItems.find(item => item.payload.kind === 'folder' && item.payload.targetFolderId === nested.id);
    requireCheck(dropped?.bounds.x === 275 && dropped.bounds.y === 81, 'folder drop persistence');
    metrics.folderDrop = true;
    const objects = await session.runtime.storage.listObjects(ws, nested.id);
    requireCheck(objects.some(o=>o.title === 'Quartz'), 'note');
    const image = objects.find(o=>o.assetId);
    if (!image?.assetId) throw Error('image capture');
    const asset = await relicStorage.getAsset(image.assetId);
    requireCheck(asset && await computeBlobSha256(asset.blob) === asset.contentHash, 'image integrity');
    const hits = await session.runtime.storage.searchObjects(ws, 'Quartz', 10, {folderId:nested.id});
    requireCheck(hits.length === 1, 'scoped search');
    if (await invoke<boolean>('verification_idle')) await new Promise(r => setTimeout(r, 20000));
    const start = performance.now();
    const result = await session.runtime.queryObjects(HUMAN_UI_ACTOR,ws,{folderId:nested.id});
    metrics.queryMs = performance.now()-start;
    requireCheck(result.ok && result.data.objects.length === 2,'runtime query');
    metrics.libraryVerifiedMs = await invoke<number>('verification_active');
    // Check drawing separately from storage and search. Don't gate user work on glass.
    const glass = () => document.querySelectorAll('[data-glass-ready]').length;
    const until = performance.now() + 12000;
    while (!glass() && performance.now() < until) await new Promise(resolve => setTimeout(resolve, 16));
    metrics.glassCount = glass();
    metrics.glassObservedHostMs = glass() ? await invoke<number>('verification_active') : null;
    const data = new Blob([new Uint8Array(17*1024*1024+1)]);
    const t = performance.now();
    const digest = await transfer(data,false);
    metrics.hashWithIpcMs = performance.now()-t;
    const referenceStart = performance.now();
    const reference = await computeBlobSha256(data, {disableSubtle:true});
    metrics.referenceMs = performance.now() - referenceStart;
    requireCheck(digest === reference, 'Rust digest mismatch');
    const {blob} = await relicStorage.exportLibraryBlob();
    metrics.backupPath = await transfer(blob,true);
    metrics.backupSha256 = await computeBlobSha256(blob);
    metrics.references = objects.length;
    if (metrics.phase === 'restart') {
      const {measureSearch} = await import('../tools/measure-search');
      metrics.search = await measureSearch(10000);
    }
    if (metrics.phase === 'create') {
      const db = await openRelicDb('relic-restore-probe');
      try {
        const bad = new Blob([(await blob.text()).replace(asset!.contentHash, '0'.repeat(64))]);
        const rejected = async (input:Blob) => restoreEmptyLibrary(db,input).then(()=>false,()=>true);
        requireCheck(await rejected(bad), 'corrupt backup accepted');
        const corruptAsset = new Blob([(await blob.text()).replace(/"base64":"./, '"base64":"A')]);
        requireCheck(await rejected(corruptAsset), 'corrupt image accepted');
        const restored = await restoreEmptyLibrary(db,blob);
        requireCheck(restored.itemCount === 3 && restored.assetCount >= 1, 'restore counts');
        requireCheck(await rejected(blob), 'overwriting an existing library');
        for (let i=0;i<1000;i++) {
          const tx = db.transaction(['assets','references'],'readwrite');
          const finished = new Promise<void>((resolve,reject) => {
            tx.onabort = () => resolve();
            tx.oncomplete = () => reject(Error('unexpected commit'));
          });
          tx.objectStore('references').delete(image.id);
          tx.objectStore('assets').delete(image.assetId).onsuccess = () => tx.abort();
          await finished;
          const read = db.transaction(['assets','references']);
          const a = read.objectStore('assets').get(image.assetId);
          const r = read.objectStore('references').get(image.id);
          await new Promise<void>((resolve,reject) => {
            read.oncomplete = () => resolve();
            read.onabort = () => reject(Error('read aborted'));
          });
          requireCheck(r.result?.assetId === image.assetId && a.result?.contentHash === asset!.contentHash,'rollback');
          if (i===999) requireCheck(await computeBlobSha256(a.result.blob) === asset!.contentHash,'restored bytes');
        }
        metrics.abortTrials = 1000;
      } finally { db.close(); }
    }
    // A separate verification database keeps the existing backup fixture independent.
    const tree = await openRelicDb('relic-folder-import-probe');
    try {
      if (metrics.phase === 'create') {
        const seed = tree.transaction([S_WS, S_FOLDER], 'readwrite');
        seed.objectStore(S_WS).add({ id: ws, revision: 0 });
        seed.objectStore(S_FOLDER).add({ id: 'destination', workspaceId: ws });
        await txDone(seed);
        const { importDirectory } = await import('./core/importDirectory');
        await importDirectory(tree, [
          { path: 'Collection/Photos/probe.png', file: new File([asset!.blob], 'probe.png', { type: 'image/png' }) },
          { path: 'Collection/readme.txt', file: new File(['Local file'], 'readme.txt', { type: 'text/plain' }) },
          { path: 'Collection/Empty' },
        ], { workspaceId: ws, parentId: 'destination', anchor: { x: 0, y: 0 },
          viewport: { width: 1240, height: 780 }, signal: new AbortController().signal });
      }
      const read = tree.transaction([S_REF, S_FOLDER, S_ASSET]);
      const [refs, folders, bytes] = await Promise.all([
        reqRes<ReferenceItem[]>(read.objectStore(S_REF).getAll()),
        reqRes<SpatialFolder[]>(read.objectStore(S_FOLDER).getAll()),
        reqRes<AssetRecord[]>(read.objectStore(S_ASSET).getAll()),
      ]);
      const picture = refs.find(r => r.kind === 'image');
      const original = bytes.find(b => b.id === picture?.assetId);
      requireCheck(folders.length === 4 && refs.length === 5 && picture?.naturalWidth === 64 &&
        picture.folderId === folders.find(f => f.name === 'Photos')?.id &&
        original && await computeBlobSha256(original.blob) === asset!.contentHash &&
        refs.some(r => r.note === 'Local file'), 'nested import persistence');
      metrics.directoryImport = true;
    } finally { tree.close(); }
    // Exercise the packaged SVG through WebView2, including its local fragment references.
    const folder = new Image();
    folder.src = '/assets/rare-folder.svg';
    await folder.decode();
    const probe = document.createElement('canvas');
    probe.width = 174;
    probe.height = 138;
    const ctx = probe.getContext('2d')!;
    ctx.drawImage(folder, 0, 0, probe.width, probe.height);
    const pixel = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data;
    requireCheck(pixel(0, 0)[3] === 0 && pixel(87, 67)[0] > 100 && pixel(87, 67)[3] === 255,
      'folder artwork missing or opaque background');
    metrics.folderArt = true;
    const source = session.itemsRef.current.find(r=>r.kind==='image');
    if (!source) throw Error('Atlas fixture');
    metrics.atlasUI = await (await import('../tools/atlas-ui')).verifyAtlasUI(source);
    if ('__ATLAS_BENCH__' in window) metrics.controlDistances = await (await import('../tools/atlas-controls')).controlDistances();
    metrics.atlas = await (await import('../tools/atlas-desktop')).verifyAtlas('__ATLAS_BENCH__' in window);

    // Desktop parity verification: embedded MCP server, scoped tokens, OS keyring, URL guard, CAD, and local board store
    const rtInfo = await invoke<{ endpoint: string; port: number; authRequired: boolean; manifestPath?: string }>('mcp_runtime_info');
    requireCheck(rtInfo.endpoint.startsWith('http://127.0.0.1:') && rtInfo.port > 0 && rtInfo.authRequired, 'mcp_runtime_info');
    const createdCli = await invoke<{ client: { id: string; scope: string }; token: string }>('mcp_create_client', { name: 'verify-agent', scope: 'read' });
    requireCheck(createdCli.client.id && createdCli.token.startsWith('rlc_'), 'mcp_create_client');
    const afterRevoke = await invoke<Array<{ id: string; revokedAt?: number }>>('mcp_revoke_client', { clientId: createdCli.client.id });
    requireCheck(afterRevoke.some((c) => c.id === createdCli.client.id && Boolean(c.revokedAt)), 'mcp_revoke_client');
    const credStatus = await invoke<{ storage: string }>('ai_credentials_status');
    requireCheck(credStatus.storage === 'os-keyring', 'ai_credentials_status');
    const privateBlocked = await invoke('capture_url', { url: 'http://127.0.0.1:80/' }).then(() => false, () => true);
    requireCheck(privateBlocked, 'capture_url must reject loopback');
    const boardSnap = await invoke<{ slug: string }>('board_publish', {
      payload: {
        title: 'Desktop Verify Board',
        theme: 'dark',
        items: [{ id: 'verify-item-1', title: 'Quartz', kind: 'note', x: 0, y: 0, width: 240, height: 140 }],
        connections: [],
        comments: [],
      },
    });
    const loadedBoard = await invoke<{ slug: string } | null>('board_load', { slug: boardSnap.slug });
    requireCheck(loadedBoard?.slug === boardSnap.slug, 'board_publish/board_load');
    const { executeDesktopMcpRpc } = await import('./core/desktopMcpWorker');
    const cadProbe = executeDesktopMcpRpc({
      jsonrpc: '2.0',
      id: 'verify-cad',
      method: 'tools/call',
      params: { name: 'relic_create_cad', arguments: { title: 'Verify Monolith', preset: 'arrakis-citadel', x: 0, y: 0 } },
    });
    requireCheck(cadProbe && !cadProbe.error, 'desktop CAD MCP execution');
    metrics.desktopParity = true;
    metrics.mcpPort = rtInfo.port;

    await invoke('desktop_report',{report:{ok:true,...metrics}});
  } catch (err) {
    await invoke('desktop_report',{report:{ok:false,...metrics,error:String(err)}});
  }
}
