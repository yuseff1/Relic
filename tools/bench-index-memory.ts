import assert from 'node:assert/strict';
import { LocalSearchIndex } from '../src/core/searchIndex';
import type { ReferenceItem } from '../src/types/relic';

if (!global.gc) throw Error('Run with node --expose-gc --import tsx');
const count = 10000;
const refs = Array.from({length:count}, (_,i):ReferenceItem => ({
  id:'ref-'+i, workspaceId:'main', kind:i%2?'note':'image',
  title:'Local design study '+i, note:'Lighting and typography reference in folder '+(i%37),
  tags:['design','tag'+(i%17)],x:i,y:0,width:20,height:20,naturalWidth:20,naturalHeight:20,
  zIndex:i,provenance:{capturedAt:i,archiveStatus:'archived-local',domain:'studio.example',originalFilename:'photo-'+i+'.png'},
  createdAt:i,updatedAt:i
}));
const idx = new LocalSearchIndex();
const samples = [];
for(let trial=0;trial<6;trial++){
  idx.clear();
  global.gc();
  const start = process.memoryUsage().heapUsed;
  const t = performance.now();
  idx.rebuild(refs);
  const buildMs = performance.now()-t;
  global.gc();
  const retainedMiB = (process.memoryUsage().heapUsed-start)/1048576;
  assert.equal(idx.query('study').matchedIds.length,count);
  const del = performance.now();
  for(let i=0;i<100;i++) idx.remove(refs[i].id);
  const delete100Ms = performance.now()-del;
  assert.equal(idx.query('study').matchedIds.length,count-100);
  if(trial) samples.push({buildMs,retainedMiB,delete100Ms});
}
console.log(JSON.stringify({count,errors:0,samples}));
