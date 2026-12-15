import type { ReferenceItem } from '../src/types/relic';
import { WorkerSearchClient } from '../src/core/searchClient';

export async function measureSearch(size: number, syncOnTyping = false) {
  const items = Array.from({length:size}, (_,i): ReferenceItem => ({
    id: 'id'+i, workspaceId:'bench', kind:i%2 ? 'note':'image',
    title: (i%97 === 0 ? 'Quartz' : 'Studio')+' design '+i, note:'Local inspiration',
    tags:['layout'], x:i,y:0,width:200,height:200,naturalWidth:200,naturalHeight:200,
    zIndex:i,provenance:{capturedAt:i,archiveStatus:'archived-local'},createdAt:i,updatedAt:i
  }));
  const cases = ['qua','quar','quartz','design quartz','kind:image quartz','studio','design','missing'];
  const expected = cases.map(q=>items.filter((_,i)=>q==='missing'?false:q==='design'?true:
    q==='studio'?i%97!==0:i%97===0 && (q!=='kind:image quartz'||i%2===0)).reverse().map(it=>it.id));
  const rows: {query:string,sync:number,total:number,hits:number}[] = [];
  const client = new WorkerSearchClient();
  try {
    client.syncItems(items);
    for(let i=0;i<cases.length*6;i++){
      const n=i%cases.length, query=cases[n];
      const start = performance.now();
      if (syncOnTyping) client.syncItems(items);
      const synced = performance.now();
      const {rankedIds,matchedIds} = await client.query(query);
      const end = performance.now();
      if(rankedIds.length!==expected[n].length || matchedIds?.size!==rankedIds.length ||
         rankedIds.some((id,j)=>id!==expected[n][j] || !matchedIds.has(id))) throw Error('Wrong results '+query);
      if(i>=cases.length) rows.push({query,sync:synced-start,total:end-start,hits:rankedIds.length});
    }
    const percentile = (values:number[],p:number)=>values.sort((a,b)=>a-b)[Math.ceil(values.length*p)-1];
    const stats = (samples:typeof rows)=>({
      p50:percentile(samples.map(r=>r.total),0.5),p95:percentile(samples.map(r=>r.total),0.95),
      syncP50:percentile(samples.map(r=>r.sync),0.5)
    });
    return {size,errors:0,queries:rows.length,hits:rows.reduce((a,b)=>a+b.hits,0),
      narrow:stats(rows.filter(r=>r.hits<size/2)),broad:stats(rows.filter(r=>r.hits>=size/2)),rows};
  } finally { client.destroy(); }
}
