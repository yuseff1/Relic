import test from 'node:test';
import assert from 'node:assert/strict';
import { distance, fingerprint, hierarchy, modes, type Branch } from '../atlas/model';
import { sample, trials } from '../../tools/atlas-fixtures';
function leaves(branch:Branch):string[] {
  if(!branch.children.length) {assert.equal(branch.count,1);return [branch.id];}
  const children=branch.children.flatMap(leaves);
  assert.equal(branch.count,children.length);
  assert.ok(children.includes(branch.id));
  assert.ok(branch.children.length<=6);
  return children;
}
test('Atlas always retains every leaf and has stable branches across decode order',()=>{
  for(const n of [1,2,6,7,50,1460]){
    const data=Array.from({length:n},(_,i)=>({id:String(i),fp:fingerprint(sample(n===50?1:i))}));
    const original=data.map(x=>x.id);
    for(const mode of modes){
      const tree=hierarchy(data,mode);
      assert.deepEqual(leaves(tree).sort(),[...original].sort());
      assert.deepEqual(tree,hierarchy([...data].reverse(),mode));
      assert.deepEqual(data.map(x=>x.id),original);
    }
  }
});
test('Atlas normalized distances, storage, transparency and synthetic development gate',()=>{
  let wins=0,base=0;
  for(const [a,b,c] of trials(0,120).map(triple=>triple.map(fingerprint))){
    assert.ok(a.byteLength<4096);
    for(const mode of modes){
      const d=distance(a,b,mode);
      assert.equal(d,distance(b,a,mode));
      assert.ok(d>=0&&d<=1.000001);
      assert.equal(distance(a,a,mode),0);
    }
    if(distance(a,b,'Overall')+1e-7<distance(a,c,'Overall'))wins++;
    if(distance(a,b,'Color')+1e-7<distance(a,c,'Color'))base++;
  }
  assert.ok(wins>=96 && wins>base);
  const blank=new Uint8ClampedArray(4096);
  const other=blank.slice(); other[0]=255;
  assert.deepEqual(fingerprint(blank),fingerprint(other));
  assert.throws(()=>fingerprint(blank.slice(1)));
});
