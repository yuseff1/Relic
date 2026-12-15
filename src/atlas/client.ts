import type { Branch, Mode, Point } from './model';
import type { Source } from './worker';
export type Result = {tree: Branch|null; points: Point[]; failed:string[]; hits:number; cacheError:boolean};
export function atlasClient(progress?: (value:number)=>void) {
  let worker: Worker | undefined;
  let previous: Source[]=[];
  const views=new Map<Mode,Result>();
  let token=0;
  let stats: Omit<Result,'tree'> | undefined;
  let pending: ((error: Error)=>void) | undefined;
  function close() {
    pending?.(new DOMException('Canceled','AbortError'));
    pending=undefined;
    worker?.terminate();
    worker=undefined;
    previous=[];
    stats=undefined;
    views.clear();
  }
  async function load(sources:Source[],mode:Mode,bypass=false):Promise<Result> {
    const same=!bypass && !pending && previous.length===sources.length && sources.every((s,i)=>
      s.id===previous[i].id && s.key===previous[i].key && s.assetId===previous[i].assetId && s.blob===previous[i].blob);
    if(!same) close();
    const cached=views.get(mode);
    if(cached) return cached;
    const initial=!worker;
    worker ??= new Worker(new URL('./worker.ts', import.meta.url),{type:'module'});
    const active=worker;
    const id=++token;
    return new Promise<Result>((resolve,reject)=>{
      pending=reject;
      const fail=(message:string)=>{ pending=undefined; close(); reject(Error(message)); };
      active.onerror=e=>fail(e.message);
      active.onmessage=({data})=>{
        if(data.progress!=null){progress?.(data.progress);return;}
        if(id!==data.token) return;
        if(data.error){fail(data.error);return;}
        pending=undefined;
        if(data.stats) stats=data.stats;
        previous=sources;
        if(!stats) return fail('Missing analysis');
        const result={...stats,tree:data.tree};
        views.set(mode,result);
        resolve(result);
      };
      active.postMessage({token:id,mode,bypass,sources:initial?sources:undefined});
    });
  }
  return {load,close};
}
