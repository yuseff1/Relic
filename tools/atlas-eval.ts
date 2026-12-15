import { sample, trials } from './atlas-fixtures';
import { fingerprint, distance, hierarchy, modes } from '../src/atlas/model';
import assert from 'node:assert/strict';
const rows = trials(0, 120).map(triple => triple.map(fingerprint));
for (const mode of modes) {
  let wins = 0, ties = 0;
  for (const [a,b,c] of rows) {
    const d = distance(a,b,mode) - distance(a,c,mode);
    if (d < -1e-7) wins++;
    else if (Math.abs(d) <= 1e-7) ties++;
  }
  console.log(mode, { wins, ties, total: rows.length });
}
const pixels = Array.from({length:1460}, (_,i) => sample(i));
const times: number[] = [];
for(let pass=0; pass<11; pass++) {
  const start=performance.now();
  const data = pixels.map((p,i) => ({ id: String(i), fp: fingerprint(p) }));
  const tree = hierarchy(data, 'Overall');
  if (pass) times.push(performance.now()-start);
  assert.equal(tree.count,1460);
  assert.ok(data[0].fp.byteLength < 4096);
}
console.log('32px RGBA to tree ms, warm', times.sort((a,b)=>a-b));
