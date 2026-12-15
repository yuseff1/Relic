export const modes = ['Overall','Color','Composition','Structure','Texture','Contrast'] as const;
export type Mode = typeof modes[number];
export type Point = { id: string; fp: Float32Array };
export type Branch = { id: string; count: number; spread: number; children: Branch[] };

// Disjoint blocks: RGB frequencies, spatial lightness, edge orientations,
// fine detail, local RMS contrast. The last slots hold descriptive statistics.
const ends = [0,64,128,192,208,224];
const scales = [2,92,5,4,5];
const weights = [0.10,0.39375,0.225,0.1125,0.16875];
export function fingerprint(rgba: Uint8ClampedArray): Float32Array {
  if (rgba.length !== 4096) throw Error('Expected 32 × 32 RGBA');
  const f = new Float32Array(228), light = new Float32Array(1024);
  let sum = 0, squares = 0;
  for (let i=0; i<1024; i++) {
    const k=i*4, a=rgba[k+3]/255, bg=16*(1-a);
    const r=rgba[k]*a+bg, g=rgba[k+1]*a+bg, b=rgba[k+2]*a+bg;
    f[(r>>6)*16+(g>>6)*4+(b>>6)] += 1/1024;
    const l=light[i]=(0.2126*r+0.7152*g+0.0722*b)/255;
    sum+=l; squares+=l*l;
    f[64+(i>>7)*8+((i%32)>>2)] += l/16;
  }
  const mean=sum/1024, sd=Math.sqrt(Math.max(0,squares/1024-mean*mean));
  for (let i=64;i<128;i++) f[i]=Math.max(-2, Math.min(2,(f[i]-mean)/Math.max(sd,0.06)));
  const local = new Float32Array(16);
  for (let i=0;i<1024;i++) {
    const x=i%32,y=i>>5, cell=(y>>3)*4+(x>>3);
    const dx=light[x===31?i:i+1]-light[x?i-1:i];
    const dy=light[y===31?i:i+32]-light[y?i-32:i];
    const power=Math.hypot(dx,dy);
    const direction=Math.round(Math.atan2(dy,dx)*4/Math.PI)&3;
    f[128+cell*4+direction]+=power/64;
    const lap=4*light[i]-light[x===31?i:i+1]-light[x?i-1:i]-light[y===31?i:i+32]-light[y?i-32:i];
    f[192+cell]+=Math.abs(lap)/64;
    local[cell]+=light[i]/64;
    f[208+cell]+=light[i]*light[i]/64;
    if(power>0.15) f[226]+=1/1024;
    f[227]+=Math.abs(lap)/1024;
  }
  for(let i=0;i<16;i++) f[208+i]=Math.sqrt(Math.max(0,f[208+i]-local[i]*local[i]));
  f[224]=mean; f[225]=sd;
  return f;
}

export function distance(a:Float32Array,b:Float32Array,mode:Mode) {
  let total=0;
  const single=modes.indexOf(mode)-1;
  for(let k=0;k<5;k++) {
    if(single>=0 && single!==k) continue;
    let d=0;
    for(let i=ends[k];i<ends[k+1];i++) d+=Math.abs(a[i]-b[i]);
    const v=Math.min(1,d/scales[k]);
    if(single===k) return v;
    total+=weights[k]*v;
  }
  return total;
}

export function describe(fp:Float32Array, mode:Mode) {
  const pct=(n:number)=>Math.round(n*100)+'%';
  switch(mode){
    case 'Color': {
      let k=0;
      for(let i=1;i<64;i++) if(fp[i]>fp[k]) k=i;
      const hex=[k>>4,(k>>2)&3,k&3].map(x=>(x*64+32).toString(16)).join('');
      return `#${hex} bin · ${pct(fp[k])}`;
    }
    case 'Composition': {
      let best=0;
      for(let i=1;i<64;i++) if(fp[64+i]>fp[64+best]) best=i;
      return fp[64+best]<0.01 ? 'Even light' : `Brightest cell · ${best%8+1}, ${(best>>3)+1} of 8×8`;
    }
    case 'Structure': return `${pct(fp[226])} edge pixels`;
    case 'Texture': return `Fine detail · ${fp[227].toFixed(3)}`;
    case 'Contrast': return `Lightness σ · ${fp[225].toFixed(3)}`;
    default: return `${pct(fp[224])} light · ${pct(fp[226])} edges`;
  }
}

// Deterministic divisive clustering. Select a real image nearest the centroid,
// split around distant examples and keep ties together until the display limit.
export function hierarchy(input: Point[], mode: Mode): Branch {
  if (!input.length) throw Error('No readable images');
  const leaf=(p:Point):Branch=>({id:p.id,count:1,spread:0,children:[]});
  function group(rows:Point[], depth:number):Branch {
    if(rows.length===1) return leaf(rows[0]);
    const center=new Float32Array(rows[0].fp.length);
    for(const p of rows) for(let j=0;j<center.length;j++) center[j]+=p.fp[j]/rows.length;
    let rep=rows[0], min=Infinity, sum=0;
    for(const p of rows) {
      const d=distance(center,p.fp,mode);
      if(d<min){ rep=p; min=d; }
      sum+=d;
    }
    const node:Branch={ id:rep.id,count:rows.length,spread:sum/rows.length,children:[] };
    if(rows.length<=6) { node.children=rows.map(leaf); return node; }
    const nearest=new Float64Array(rows.length).fill(Infinity);
    const assignments=new Uint8Array(rows.length);
    let pivot=rep;
    const partitions:Point[][]=[];
    if(depth<12) for(let k=0;k<4;k++){
      partitions.push([]);
      let far=0;
      const seed=pivot;
      for(let i=0;i<rows.length;i++){
        const d=distance(rows[i].fp,seed.fp,mode);
        if(d<nearest[i]) {nearest[i]=d; assignments[i]=k;}
        if(nearest[i]>far){far=nearest[i];pivot=rows[i];}
      }
      if(far<1e-7) break;
    }
    if(partitions.length>1) rows.forEach((p,i)=>partitions[assignments[i]].push(p));
    else {
      partitions.length=0;
      const size=Math.ceil(rows.length/4);
      for(let i=0;i<rows.length;i+=size) partitions.push(rows.slice(i,i+size));
      node.spread=-1; // pagination, explicitly not a similarity claim
    }
    node.children=partitions.map(part=>group(part,depth+1));
    return node;
  }
  return group([...input].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0),0);
}
