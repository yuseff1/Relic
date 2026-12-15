import { createRoot } from 'react-dom/client';
import type { ReferenceItem } from '../src/types/relic';
import { liveBackdropState } from '../src/components/liquid-glass/backdrop-bridge';
import Atlas, { clearAtlas } from '../src/atlas/Atlas';
import { modes } from '../src/atlas/model';
import { relicStorage } from '../src/core/storage';
import { computeBlobSha256 } from '../src/core/sha256';
import { sample } from './atlas-fixtures';

async function wait(check:()=>boolean, name:string) {
  for(let i=0;i<200;i++){
    if(check()) return;
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  throw Error('Atlas UI: '+name);
}
function key(el:HTMLElement,value:string){
  el.dispatchEvent(new KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true}));
}
const find=(id:string)=>document.querySelector<HTMLElement>('[data-testid="'+id+'"]');
const stage=()=>document.querySelector<HTMLCanvasElement>('dialog[open] .atlas-stage');

export async function verifyAtlasUI(image:ReferenceItem) {
  const prior=liveBackdropState.canvas;
  const before=prior?.toDataURL();
  const flag=localStorage.getItem('relic.atlas.preview');
  if(flag==='1') throw Error('Preview flag leaked');
  await wait(()=>!!find('workspace-trigger'),'workspace');
  find('workspace-trigger')!.click();
  await wait(()=>!!find('atlas-toggle'),'switch');
  find('atlas-toggle')!.click();
  await wait(()=>!!find('atlas-open'),'enabled');
  find('atlas-open')!.click();
  await wait(()=>!!stage(),'single image');
  stage()!.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,clientX:240,clientY:180,bubbles:true}));
  key(stage()!,'Escape');
  await wait(()=>!document.querySelector('dialog.atlas') && liveBackdropState.canvas===prior,'Escape');
  if(before!==prior?.toDataURL()) throw Error('Original canvas changed');
  find('workspace-trigger')!.click();
  await wait(()=>!!find('atlas-toggle'),'toggle off');
  find('atlas-toggle')!.click();
  await wait(()=>!find('atlas-open'),'disabled');
  find('workspace-trigger')!.click();

  const mount=document.createElement('div');
  document.body.append(mount);
  const root=createRoot(mount);
  const items:ReferenceItem[]=[];
  try {
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=32;
    const g=canvas.getContext('2d')!;
    for(let i=0;i<18;i++){
      g.putImageData(new ImageData(sample(i*17),32,32),0,0);
      const blob=await new Promise<Blob>(resolve=>canvas.toBlob(b=>resolve(b!)));
      const id='atlas-ui-'+i,contentHash=await computeBlobSha256(blob);
      await relicStorage.saveAsset({id,blob,width:32,height:32,contentHash,mimeType:'image/png',byteSize:blob.size,createdAt:0});
      items.push({...image,id,assetId:id,title:'Sample '+i,provenance:{...image.provenance,contentHash}});
    }
    const original=JSON.stringify(items);
    const render=()=>root.render(<Atlas items={items} exit={()=>root.render(null)}/>);
    render();
    await wait(()=>!!stage(),'multiple images');
    const select=document.querySelector<HTMLSelectElement>('.atlas select')!;
    for(const mode of modes.slice(1)){
      const old=stage();
      select.value=mode;
      select.dispatchEvent(new Event('change',{bubbles:true}));
      await wait(()=>!!stage() && stage()!==old && !!document.querySelector('.atlas-info'),mode);
    }
    const info=()=>document.querySelector('.atlas-info')!.textContent!;
    key(stage()!,'ArrowRight');
    await wait(()=>info().includes('Distance to parent'),'branch explanation');
    key(stage()!,'Enter');
    await wait(()=>!document.querySelector<HTMLButtonElement>('.atlas-foot button')?.disabled,'enter');
    key(stage()!,'Backspace');
    await wait(()=>!!document.querySelector<HTMLButtonElement>('.atlas-foot button')?.disabled,'back');
    key(stage()!,'Escape');
    await wait(()=>!stage(),'exit');
    if(JSON.stringify(items)!==original) throw Error('Modified source positions');
    return {modes:modes.length,escape:true,originalPixelsUnchanged:true};
  } finally {
    root.unmount();
    mount.remove();
    clearAtlas();
    for(const item of items) await relicStorage.deleteAsset(item.assetId!);
  }
}
