import {readFileSync} from 'node:fs';
import {modes} from '../src/atlas/model';
const controls=JSON.parse(readFileSync(process.argv[2],'utf8')).controlDistances as number[][];
const votes=process.argv[3];
if(!/^[01]{30}$/.test(votes)) throw Error('Expected complete v1 ballot');
const triples:number[][]=[];
for(let i=0;i<5;i++)for(let j=0;j<5;j++)for(let k=j+1;k<5;k++)if(j!==i&&k!==i)triples.push([i,j,k]);
let seed=741;
function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
for(let i=29;i>0;i--){const j=Math.floor(random()*(i+1));[triples[i],triples[j]]=[triples[j],triples[i]]}
for(const t of triples) if(random()<.5)[t[1],t[2]]=[t[2],t[1]];

const pairs:string[]=[];
for(let i=0;i<5;i++) for(let j=i+1;j<5;j++)pairs.push(''+i+j);
const choices=triples.map(([a,l,r],i)=>{
  if(votes[i]==='1') [l,r]=[r,l];
  return [l,r].map(x=>pairs.indexOf([a,x].sort().join('')));
});
const dp=[0];
for(let mask=1;mask<1024;mask++){
  let best=0;
  for(let i=0;i<10;i++) if(mask>>i&1){
    const hits=choices.filter(([a,b])=>b===i&&(mask>>a&1)).length;
    best=Math.max(best,dp[mask^(1<<i)]+hits);
  }
  dp.push(best);
}
console.log('Maximum for any symmetric distance on this ballot',dp.at(-1));
console.log('Individual distances, diagnostic only');
for(const [k,m] of modes.entries()){
  const byAnchor=[0,0,0,0,0];
  for(const [i,[a,b]] of choices.entries()) if(controls[a][k]+1e-7<controls[b][k]) byAnchor[triples[i][0]]++;
  console.log(m,byAnchor.reduce((a,b)=>a+b),byAnchor);
}
console.log('Strongest observed preferences');
for(const [i,pair] of pairs.entries()){
  const wins=choices.filter(([a])=>a===i).length;
  if(wins>=4)console.log(pair,wins,'of 6',controls[i].map(n=>n.toFixed(2)));
}
// In-sample diagnostic only. This sweep never changes the shipped weights.
let combinations=0,best=0;
for(let a=0;a<=20;a++) for(let b=0;b<=20-a;b++)
for(let c=0;c<=20-a-b;c++) for(let d=0;d<=20-a-b-c;d++){
  const weights=[a,b,c,d,20-a-b-c-d];
  const values=controls.map(r=>weights.reduce((s,k,j)=>s+k*r[j+1],0));
  const score=choices.filter(([l,r])=>values[l]<values[r]-2e-6).length;
  best=Math.max(best,score);
  combinations++;
}
console.log('5 percentage point grid, retrospective only',combinations,best);
