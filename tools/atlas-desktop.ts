import { atlasClient } from '../src/atlas/client';
import { sample } from './atlas-fixtures';

export async function verifyAtlas(full:boolean) {
  const c=document.createElement('canvas');
  c.width=c.height=32;
  const g=c.getContext('2d')!;
  const sources: import('../src/atlas/worker').Source[]=[];
  for(let i=0;i<(full?1460:12);i++){
    g.putImageData(new ImageData(sample(i),32,32),0,0);
    const blob=await new Promise<Blob>((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('PNG'))));
    sources.push({id:String(i),key:'bench-v1-'+i,blob});
  }
  const client=atlasClient();
  const runs:Record<string,number[]>={decode:[],disk:[],ram:[]};
  const measure=async (phase:string)=>{
    const start=performance.now();
    const r=await client.load(sources,'Overall',phase==='decode');
    if(r.failed.length || r.tree?.count!==sources.length || r.points.length!==sources.length ||
      (phase==='disk' && r.hits!==sources.length) || r.cacheError) throw Error('Atlas coverage or cache failure');
    runs[phase]?.push(performance.now()-start);
    return r;
  };
  try {
    const first=await measure('prime');
    const golden=JSON.stringify(first.tree);
    for(let i=0;i<(full?10:1);i++) {
      for(const phase of ['decode','disk','ram']) {
        if(phase!=='ram') client.close();
        const result=await measure(phase);
        if(JSON.stringify(result.tree)!==golden) throw Error('Atlas unstable tree');
      }
    }
    const reopen=await client.load(sources,'Color');
    if(reopen.tree?.count!==sources.length) throw Error('Atlas mode failure');
    client.close();
    const bad=await client.load([{id:'bad',blob:new Blob(['bad'])},sources[0]],'Structure');
    if(bad.failed[0]!=='bad'||bad.tree?.count!==1) throw Error('Atlas corrupt source');
    return {runs,images:sources.length,signatureBytes:first.points[0].fp.byteLength};
  } finally {client.close();}
}
