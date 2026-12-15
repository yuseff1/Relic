import 'fake-indexeddb/auto';
import { strict as assert } from 'node:assert';
import { relicStorage } from '../src/core/storage';
import { IndexedDbRuntimeBridge } from '../src/runtime/indexedDbBridge';
import { RelicRuntime } from '../src/runtime/engine';
import { makeRootFolder, HUMAN_UI_ACTOR } from '../src/runtime/types';
import { FlatSpatialIndex } from '../src/runtime/spatialSoa';

function stats(values:number[]) {
  const sorted = [...values].sort((a,b)=>a-b);
  const p = (n:number) => +sorted[Math.ceil(n*sorted.length)-1].toFixed(4);
  return {samples:values.length,p50:p(.5),p95:p(.95),p99:p(.99),max:p(1)};
}
async function main(){
  const start = process.cpuUsage();
  const results = [];
  for(const n of [100,1000,10000,100000,250000,1000000]){
    for(const shape of ['sparse','dense','overlap','clusters']){
      const t = performance.now();
      const idx = new FlatSpatialIndex(n);
      for(let i=0;i<n;i++){
        const step = shape==='dense'?2:shape==='sparse'?500:shape==='clusters'?14:0;
        const x=(i%1000)*step, y=Math.floor(i/1000)*step+(shape==='clusters'? (i%7)*9000:0);
        idx.add(x,y,x+40,y+40);
      }
      const filled = performance.now();
      idx.finish();
      const built=performance.now();
      const times=[];
      let hits=0;
      for(let k=0;k<12;k++){
        const a=performance.now();
        hits=idx.search(0,0,320,240).length;
        times.push(performance.now()-a);
      }
      results.push({n,shape,fill:filled-t,finish:built-filled,build:built-t,hits,query:stats(times),bytes:idx.byteLength});
    }
  }
  await relicStorage.init();
  const bridge=new IndexedDbRuntimeBridge(relicStorage);
  const runtime = new RelicRuntime({ storage: bridge, isolationMode: 'browser-preview' });
  await runtime.init();
  const ws = (await bridge.listWorkspaces())[0];
  const root = makeRootFolder(ws);
  await bridge.saveFolder(root);
  await bridge.saveFolder({ ...root, id: 'focus', name: 'Focus', parentFolderId: root.id });
  const folders=[];
  for(const n of [100,1000,10000]){
    const items=Array.from({length:n},(_,i)=>({
      id:'item-'+i,workspaceId:'library-default',folderId:i<40?'focus':'outside',kind:'image' as const,
      title:'Photo '+i,note:'',tags:[],x:i,y:0,width:20,height:30,naturalWidth:20,naturalHeight:30,
      zIndex:i,createdAt:1,updatedAt:2,provenance:{capturedAt:1,archiveStatus:'archived-local' as const}
    }));
    await relicStorage.saveReferencesBatch(items);
    const times=[];
    for(let i=0;i<21;i++){
      const t=performance.now();
      const rows=await bridge.listObjects('library-default','focus');
      times.push(performance.now()-t);
      assert.deepEqual(rows.map(o=>o.id),items.slice(0,40).map(o=>o.id));
    }
    const enter = [];
    for(let i=0;i<21;i++){
      const back = await runtime.dispatch({ type: 'folder.enter', actor: HUMAN_UI_ACTOR, workspaceId: ws.id, folderId: root.id });
      assert(back.ok);
      const t=performance.now();
      const res = await runtime.dispatch<{objects: unknown[]}>({
        type: 'folder.enter', actor: HUMAN_UI_ACTOR, workspaceId: ws.id, folderId: 'focus',
        saveLeavingState: { folderId: root.id, camera: root.camera },
      });
      enter.push(performance.now()-t);
      assert(res.ok && res.data.objects.length === 40);
    }
    folders.push({n,first:times[0],warm:stats(times.slice(1)),firstEnter:enter[0],warmEnter:stats(enter.slice(1))});
  }
  console.log(JSON.stringify({results,folders,cpu:process.cpuUsage(start),memory:process.memoryUsage()},null,2));
}
void main();
