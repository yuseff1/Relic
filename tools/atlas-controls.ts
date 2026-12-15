import { loadDemoFixtures } from '../src/fixtures/demoStudio';
import { distance, fingerprint, modes } from '../src/atlas/model';
import { controls } from './atlas-fixtures';

export async function controlDistances(){
  const fixtures=await loadDemoFixtures();
  const urls=fixtures.map(f=>f.fixtureSrc).filter((s):s is string=>!!s);
  const vectors: Float32Array[]=[];
  for(const [name] of controls) {
    const prefix=name.split('_').slice(0,2).join('_');
    const url=urls.find(s=>s.includes(prefix));
    if(!url) throw Error('Missing fixture '+prefix);
    const img=new Image();
    img.src=url;
    await img.decode();
    const bitmap=await createImageBitmap(img,{resizeWidth:32,resizeHeight:32,resizeQuality:'high'});
    const ctx=new OffscreenCanvas(32,32).getContext('2d')!;
    ctx.drawImage(bitmap,0,0);
    bitmap.close();
    vectors.push(fingerprint(ctx.getImageData(0,0,32,32).data));
  }
  const pairs=[];
  for(let i=0;i<5;i++) for(let j=i+1;j<5;j++)
    pairs.push(modes.map(m=>distance(vectors[i],vectors[j],m)));
  return pairs;
}
