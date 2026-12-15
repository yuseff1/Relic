import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CanvasEngine } from '../canvas/CanvasEngine';
import type { CameraState, ReferenceItem } from '../types/relic';
import { worldToScreen } from '../core/camera';
import { Button, Glass } from '../components/RelicPrimitives';
import { liveBackdropState, registerGlassBackdropCanvas } from '../components/liquid-glass/backdrop-bridge';
import { atlasClient, type Result } from './client';
import { describe, distance, modes, type Mode, type Branch } from './model';
import './atlas.css';

let reportProgress: ((count: number)=>void) | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;
const client = atlasClient(count=>reportProgress?.(count));
export function clearAtlas() { client.close(); }

function frame(items: ReferenceItem[], w:number,h:number) {
  const width=Math.max(1,items.length-1)*238;
  const z=Math.max(.04,Math.min(1.6,(w-40)/width,(h-182)/(items.length===1?204:530)));
  return {x:0,y:items.length===1?24/z:169+24/z,z};
}
function drawLines(g:CanvasRenderingContext2D,cam:CameraState,w:number,h:number,
  items:ReferenceItem[],nodes:Branch[],focus:number) {
  if(!items.length) return;
  const [x,y]=worldToScreen(0,items[0].height/2,cam,w,h);
  const gap=cam.z*238;
  g.save();
  g.textAlign='center';
  g.font='500 12px system-ui';
  items.forEach((item,i)=>{
    const [cx,top]=worldToScreen(item.x+item.width/2,item.y,cam,w,h);
    const bottom=top+item.height*cam.z;
    if(i>0){
      const mid=(y+top)/2+12;
      g.strokeStyle=i===focus?'#d4d4d4':'#626262';
      g.beginPath();
      g.moveTo(x,y+24);
      g.bezierCurveTo(x,mid,cx,mid,cx,top);
      g.stroke();
    }
    const label=nodes[i].count>1 ? nodes[i].count+' images' : item.title;
    g.fillStyle=focus===i?'#fff':'#c4c4c4';
    const width=Math.min(208,gap-6);
    if(width>24) {
      let text=label.slice(0,36);
      while(text && g.measureText(text+'…').width>width) text=text.slice(0,-1);
      g.fillText(text+(text.length<label.length?'…':''),cx,bottom+17);
    }
  });
  g.restore();
}

function Tree({images, result, mode}:{images:ReferenceItem[];result:Result;mode:Mode}) {
  const [path,setPath]=useState<Branch[]>([]);
  const [focus,setFocus]=useState(0);
  const canvas=useRef<HTMLCanvasElement>(null);
  const engine=useRef<CanvasEngine|null>(null);
  const root=path.at(-1) ?? result.tree!;
  const byId=useMemo(()=>new Map(images.map(i=>[i.id,i])),[images]);
  const fps=useMemo(()=>new Map(result.points.map(p=>[p.id,p.fp])),[result]);
  const nodes=useMemo(()=>[root,...root.children],[root]);
  const items=useMemo(()=>nodes.map((node,i)=>{
    const image=byId.get(node.id)!;
    const k=180/Math.max(1,image.naturalHeight,image.naturalWidth);
    const width=Math.max(8,image.naturalWidth*k),height=Math.max(8,image.naturalHeight*k);
    return {...image,id:String(i),width,height,x:(i?(i-nodes.length/2)*238:0)-width/2,
      y:(i?310:0)-height/2,sourceVideoId:undefined,capabilityType:undefined};
  }),[nodes,byId]);
  const back=()=>{setFocus(0);setPath(p=>p.slice(0,-1));};
  function open(i:number) {
    if(!i){ if(path.length) back(); return; }
    setFocus(0);
    setPath(p=>[...p,nodes[i]]);
  }
  const live=useRef({items,nodes,focus,open});
  live.current={items,nodes,focus,open};
  const fit=()=>{
    const el=canvas.current!;
    engine.current?.setCamera(frame(live.current.items,el.clientWidth,el.clientHeight));
  };
  useLayoutEffect(()=>{
    const old=liveBackdropState.canvas;
    const instance=new CanvasEngine(canvas.current!,{
      onSelect:()=>{},onMoveCommit:async()=>false,onCameraChange:()=>{},onSelectionScreenRect:()=>{},
      onHoverChange:id=>{if(id!==null)setFocus(Number(id));},
      onInspect:id=>live.current.open(Number(id)),
      drawRelations:(g,cam,w,h)=>drawLines(g,cam,w,h,live.current.items,live.current.nodes,live.current.focus),
    }, async id=>(await (await import('../core/storage')).relicStorage.getAsset(id))?.blob ?? null);
    engine.current=instance;
    const resize=new ResizeObserver(fit);
    resize.observe(canvas.current!);
    return ()=>{ resize.disconnect(); instance.destroy(); engine.current=null; registerGlassBackdropCanvas(old); };
  },[]);
  useLayoutEffect(()=>{ engine.current?.setItems(items); fit(); },[items]);
  useLayoutEffect(()=>{ engine.current?.setSelectedIds(focus?[String(focus)]:[]); },[focus,items]);
  const selected=nodes[focus] ?? root;
  const fp=fps.get(selected.id)!;
  const parent=focus ? root : path.at(-2) ?? result.tree!;
  const base=fps.get(parent.id)!;
  const delta=distance(base,fp,mode);
  const label=parent.spread<0?'Page in stable order':
    selected===parent ? 'Mean distance to center '+root.spread.toFixed(3) :
    'Distance to parent image '+delta.toFixed(3);
  const explanation=mode==='Overall' ? modes.slice(1).map(m=>m+' '+distance(base,fp,m).toFixed(2)).join(' · ')
    : 'Parent: '+describe(base,mode);
  return <>
    <canvas className="atlas-stage" ref={canvas} aria-label="Visual tree. Use arrow keys to select and Enter to open." tabIndex={0}
      onKeyDown={e=>{
        if(e.key==='ArrowRight'||e.key==='ArrowDown') setFocus((focus+1)%nodes.length);
        else if(e.key==='ArrowLeft'||e.key==='ArrowUp') setFocus((focus+nodes.length-1)%nodes.length);
        else if(e.key==='Enter') open(focus);
        else if(e.key==='Backspace') back();
        else return;
        e.preventDefault();
      }}/>
    <div className="atlas-foot">
      <Glass className="relic-glass-card atlas-info">
        <div className="flex flex-wrap items-center justify-center gap-1">
          <Button disabled={!path.length} onClick={back}>Back</Button>
          <Button onClick={fit}>Fit</Button>
          <Button disabled={!focus} onClick={()=>open(focus)}>Open</Button>
          <Button aria-label="Zoom out" onClick={()=>engine.current?.zoomBy(0.8,false)}>−</Button>
          <Button aria-label="Zoom in" onClick={()=>engine.current?.zoomBy(1.25,false)}>+</Button>
        </div>
        <div aria-live="polite">
          <div className="truncate font-medium">{byId.get(selected.id)?.title} · {describe(fp,mode)}</div>
          <div className="text-[#bcbcbc]">{label}</div>
          {selected!==parent && <div className="text-[#bcbcbc]">{explanation}</div>}
        </div>
      </Glass>
    </div>
  </>;
}

export default function Atlas({items,exit}:{items:ReferenceItem[];exit:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [mode,setMode]=useState<Mode>('Overall');
  const [result,setResult]=useState<Result>();
  const [error,setError]=useState(false);
  const [processed,setProcessed]=useState(0);
  const images=useMemo(()=>items.filter(item=>item.kind==='image'),[items]);
  const sources=useMemo(()=>images.map(i=>({id:i.id,assetId:i.assetId,key:i.provenance.contentHash})),[images]);
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  useEffect(()=>{
    let canceled=false, complete=false;
    clearTimeout(expiry);
    reportProgress=setProcessed;
    setProcessed(0);
    setError(false);
    client.load(sources,mode).then(r=>{complete=true;if(!canceled)setResult(r);},
      ()=>{if(!canceled)setError(true);});
    return ()=>{
      canceled=true;
      reportProgress=undefined;
      if(!complete) client.close();
      else expiry=setTimeout(clearAtlas,120000);
    };
  },[mode,sources]);
  const missing=new Set(result?.failed);
  return <dialog ref={dialog} className="atlas" aria-label="Atlas visual tree"
      onCancel={e=>{e.preventDefault();exit();}} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape')exit();}}
      onPaste={e=>e.stopPropagation()} onDrop={e=>e.preventDefault()} onDragOver={e=>e.preventDefault()}>
    {result?.tree ? <Tree key={mode} mode={mode} result={result} images={images}/> :
      <p className="absolute inset-0 grid place-items-center text-sm" role="status">
        {error?'Analysis failed. Close Atlas and try again.':result?'No readable local images.':`Analyzing ${processed} of ${images.length} images…`}
      </p>}
    <div className="atlas-head">
      <Glass className="relic-glass-card flex items-center gap-2 px-3 py-1.5">
        <strong className="font-medium">Atlas</strong>
        <span className="tabular text-[#bcbcbc]">{result?.tree?.count ?? 0}/{images.length}</span>
        <select aria-label="Group by" value={mode} onChange={e=>{setResult(undefined);setMode(e.target.value as Mode);}}>
          {modes.map(m=><option key={m}>{m}</option>)}
        </select>
      </Glass>
      <Button onClick={exit}>Done</Button>
    </div>
    {!!missing.size && <details className="atlas-missing"><summary>{missing.size} unavailable</summary>
      {images.filter(i=>missing.has(i.id)).map(i=><p key={i.id}>{i.title}</p>)}</details>}
    {result?.cacheError && <p className="absolute right-4 top-20 text-sm">Cache unavailable</p>}
  </dialog>;
}
