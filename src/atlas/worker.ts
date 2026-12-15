import { fingerprint, hierarchy, type Point, type Mode } from './model';
import { openRelicDb, reqRes, S_ASSET, txDone } from '../core/storage';
import type { AssetRecord } from '../types/relic';

export type Source = { id: string; key?: string; assetId?: string; blob?: Blob };
let points: Point[] = [];
const surface = new OffscreenCanvas(32,32);
const ctx = surface.getContext('2d',{ willReadFrequently:true })!;
const cacheName = 'relic-atlas-v1';
async function openCache() {
  const request = indexedDB.open(cacheName,1);
  request.onupgradeneeded = () => request.result.createObjectStore('signatures');
  return reqRes(request);
}
async function pixels(blob: Blob) {
  const bitmap=await createImageBitmap(blob,{resizeWidth:32,resizeHeight:32,resizeQuality:'high'});
  try {
    ctx.clearRect(0,0,32,32);
    ctx.drawImage(bitmap,0,0,32,32);
    return fingerprint(ctx.getImageData(0,0,32,32).data);
  } finally { bitmap.close(); }
}

async function analyze(sources: Source[], bypass: boolean) {
  const db=await openRelicDb();
  const cache=bypass ? null : await openCache().catch(()=>null);
  const failed:string[]=[];
  let hits=0, cacheError=!cache && !bypass;
  points=[];
  try {
    for(let i=0;i<sources.length;i+=32) {
      const slice=sources.slice(i,i+32);
      const store=cache?.transaction('signatures').objectStore('signatures');
      const saved=await Promise.all(slice.map(async ({key}) => {
        if (!store || !key) return;
        const val=await reqRes(store.get(key)).catch(()=>undefined);
        if(val instanceof Float32Array && val.length===228 && val.every(Number.isFinite)) return val;
      }));
      const updates=new Map<string,Float32Array>();
      // Limit simultaneous full-resolution decodes, even for enormous originals.
      for(let j=0;j<slice.length;j+=2) {
        await Promise.all(slice.slice(j,j+2).map(async (s,k)=>{
          try {
            let fp=saved[j+k];
            if(fp) hits++;
            else {
              const blob=s.blob ?? (s.assetId ? (await reqRes<AssetRecord|undefined>(
                db.transaction(S_ASSET).objectStore(S_ASSET).get(s.assetId)))?.blob : null);
              if(!blob) throw Error('Missing local asset');
              fp=await pixels(blob);
              if(s.key) updates.set(s.key,fp);
            }
            points.push({id:s.id,fp});
          } catch { failed.push(s.id); }
        }));
      }
      if(cache && updates.size) {
        try {
          const tx=cache.transaction('signatures','readwrite');
          for(const [key,fp] of updates) tx.objectStore('signatures').put(fp,key);
          await txDone(tx);
        } catch { cacheError=true; }
      }
      postMessage({progress:points.length+failed.length});
    }
  } finally { cache?.close(); db.close(); }
  return {failed,hits,cacheError,points};
}
// One bounded, replaceable snapshot avoids thousands of IDB lookups on reopen.
// Never persist titles, original bytes or locations in this derived store.
async function run(sources:Source[],mode:Mode,bypass:boolean) {
  const persist=!bypass && sources.length<=5000 && sources.every(s=>s.key);
  const cache=persist ? await openCache().catch(()=>null) : null;
  try {
    const key=cache ? JSON.stringify([mode,sources.map(s=>[s.id,s.key,s.assetId])]) : '';
    if(cache){
      const snapshot=await reqRes(cache.transaction('signatures').objectStore('signatures').get('last:v2')).catch(()=>null);
      if(snapshot?.key===key && snapshot.tree?.count===sources.length && snapshot.points?.length===sources.length){
        points=snapshot.points;
        return {tree:snapshot.tree,stats:{points,hits:points.length,failed:[],cacheError:false}};
      }
    }
    const stats=await analyze(sources,bypass);
    const tree=points.length ? hierarchy(points,mode) : null;
    if(cache && tree && !stats.failed.length){
      try{
        const tx=cache.transaction('signatures','readwrite');
        tx.objectStore('signatures').put({key,points,tree},'last:v2');
        await txDone(tx);
      } catch {stats.cacheError=true;}
    }
    return {stats,tree};
  } finally {cache?.close();}
}

self.onmessage=async ({data}:{data:{sources?:Source[];mode:Mode;bypass?:boolean;token:number}})=>{
  const {token,mode,sources}=data;
  try {
    const result=sources ? await run(sources,mode,!!data.bypass) : {tree:hierarchy(points,mode)};
    postMessage({token,...result});
  } catch (e) { postMessage({token,error:String(e)}); }
};
