import { buildSync } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { controls } from './atlas-fixtures';

const photos = controls.map(([name]) => 'data:image/jpeg;base64,'+
  readFileSync('src/assets/images/'+name).toString('base64'));
const js=buildSync({entryPoints:['src/atlas/model.ts'],bundle:true,write:false,
  format:'iife',globalName:'Atlas',minify:true}).outputFiles[0].text;
writeFileSync(process.argv[2] || 'atlas-vote.html', `<!doctype html>
<meta charset=utf-8><title>Relic · Atlas blind comparison</title>
<meta name=viewport content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:">
<style>
body{background:#101010;color:#eee;font:16px system-ui;text-align:center;margin:3vh auto;max-width:920px}
img{object-fit:contain;display:block;width:100%;height:31vh;margin:auto}
button{color:inherit;border:1px solid #444;border-radius:20px;padding:12px;background:#1a1a1a;font:inherit;width:46%;cursor:pointer;margin:1%}
button:focus-visible,button:hover{border-color:white}small{color:#aaa}pre{white-space:pre-wrap}
</style>
<main><small>RELIC / ATLAS · OFFLINE</small>
<h2>Which image looks more like the one above?</h2>
<p>Choose by overall visual appearance. Use A or B. Results stay on this device.</p>
<img id="anchor" alt="Reference"><p id="step"></p>
<button id="left"><img alt="First candidate">A</button><button id="right"><img alt="Second candidate">B</button>
</main><script>${js}
const photos=${JSON.stringify(photos)};
const triples=[];
for(let i=0;i<5;i++)for(let j=0;j<5;j++)for(let k=j+1;k<5;k++)if(j!==i&&k!==i)triples.push([i,j,k]);
let seed=741;
function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
for(let i=29;i>0;i--){const j=Math.floor(random()*(i+1));[triples[i],triples[j]]=[triples[j],triples[i]]}
for(const t of triples) if(random()<.5)[t[1],t[2]]=[t[2],t[1]];
const votes=[];
const main=document.querySelector('main'),buttons=[...document.querySelectorAll('button')];
function display(){
 const [a,l,r]=triples[votes.length];
 document.getElementById('anchor').src=photos[a];
 document.getElementById('step').textContent=(votes.length+1)+' / 30';
 buttons[0].firstChild.src=photos[l];buttons[1].firstChild.src=photos[r];
}
async function choose(i){
 if(votes.length>=30)return;
 votes.push(i);
 if(votes.length<30){display();return}
 main.textContent='Scoring…';
 const fps=await Promise.all(photos.map(async src=>{
 const img=new Image();img.src=src;await img.decode();
 const canvas=new OffscreenCanvas(32,32),ctx=canvas.getContext('2d');
 const bitmap=await createImageBitmap(img,{resizeWidth:32,resizeHeight:32,resizeQuality:'high'});
 ctx.drawImage(bitmap,0,0);bitmap.close();
 return Atlas.fingerprint(ctx.getImageData(0,0,32,32).data);
 }));
 const scores={};
 for(const mode of ['Color','Overall']){
 let wins=0,ties=0;
 triples.forEach(([a,l,r],j)=>{
 const d=Atlas.distance(fps[a],fps[l],mode)-Atlas.distance(fps[a],fps[r],mode);
 if(Math.abs(d)<1e-7)ties++;else if(Number(d>0)===votes[j])wins++;
 });
 scores[mode]={wins,ties,total:30};
 }
 const data={protocol:1,votes:votes.join(''),scores,pass:scores.Overall.wins>=24&&scores.Overall.wins>scores.Color.wins};
 main.textContent='Blind comparison complete · copy this result';
 const pre=document.createElement('pre');pre.textContent=JSON.stringify(data,null,2);main.append(pre);
}
buttons.forEach((b,i)=>b.onclick=()=>choose(i));
document.onkeydown=e=>{if(!e.repeat&&['a','b'].includes(e.key.toLowerCase()))choose(Number(e.key.toLowerCase()==='b'))};
display();
</script>`);
