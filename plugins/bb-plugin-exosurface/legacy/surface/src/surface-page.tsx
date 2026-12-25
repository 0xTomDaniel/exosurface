// The page in view and its page strip, on whichever host shows them (screen-host.ts): what the person sees of the live page
// (live-page.ts) and where the view scrolls.
import {useEffect,useInsertionEffect,useRef,useState,type ReactNode} from 'react';
import {A2uiSurface,MarkdownContext} from '@a2ui/react';
import {renderBlock} from './markdown';
import type {WorkspaceView} from './workspace-view';
import {LivePage} from './live-page';
import {useScreenHost} from './screen-host';
import {moduleNodes,moduleIds} from './workspace';
import {stagePlan,nativeFocus,surfaceTitle} from './stage';
import {exoReactCatalog,basicReactCatalog} from './exo-components';
import {bundleCatalogs} from './bundle-tags';
import {documentStyle} from '../lib/document-style';
import {exoTheme} from '../lib/exo-theme';
import {ExoBlock,SurfaceInput,onSend} from './exo-turn';
import {SurfaceTitle} from './surface-title';
export type Local={id:string;nativeFocus:string|undefined}|null;
// The catalogs pages render with: their elements under this bundle's own tag names (bundle-tags.ts).
export const PAGE_CATALOGS=bundleCatalogs([basicReactCatalog,exoReactCatalog]);
// The canvas is a stage that follows the conversation: one page in view (S13). Every surface stays
// mounted (drafts intact); receded ones are one click away on the shelf.
function Canvas({view,local}:{view:WorkspaceView;local:Local}){
 const snapshot=view.displayed,ids=snapshot?moduleIds(snapshot):[],plan=stagePlan(ids,snapshot?.layout,local);
 const surfaces=view.processor.getSurfaces(),edits=[...view.drafts.edits.values()];
 const render=(id:string)=>{const s=surfaces.get(id);if(!s)return null;return <section key={id} aria-label={snapshot?surfaceTitle(moduleNodes(snapshot,id),id):id} data-surface={id} className={`exo-generated${snapshot&&moduleNodes(snapshot,id).some(n=>typeof n.id==='string'&&n.id.startsWith('doc_'))?' exo-document':''}`}><MarkdownContext.Provider value={renderBlock}><A2uiSurface surface={s}/></MarkdownContext.Provider></section>;};
 return <>
  {view.error&&<p role="alert" className="exo-alert exo-before-page">{view.error}</p>}
  {view.orphan.length>0&&<details className="exo-small exo-before-page exo-unsent"><summary>Unsent edits no longer fit the new controls; copy them before leaving.</summary><pre>{JSON.stringify(view.orphan.map(({surfaceId,path,value})=>({surfaceId,path,value})),null,2)}</pre></details>}
  {plan&&<>
   <div className="exo-stage-grid">
    <div key={plan.focus} className="exo-stage exo-enter">{render(plan.focus)}</div>
   </div>
   <div className="exo-hidden" aria-hidden="true">{plan.receded.map(render)}</div>
  </>}
  {edits.length>0&&<p role="status" className="exo-small exo-after-page" style={{color:'var(--exo-quiet)'}}>Saving your changes…</p>}
 </>;
}
// The page strip: the surface's other pages as pills, under the title (owner walkthrough on PR #89). Same plan as the
// Canvas, so the page in view and the pills never disagree.
function PageStrip({view,local,setLocal,onKeep}:{view:WorkspaceView;local:Local;setLocal:(l:Local)=>void;onKeep:(id:string)=>void}){
 const[allEarlier,setAllEarlier]=useState(false);
 const snapshot=view.displayed,ids=snapshot?moduleIds(snapshot):[],plan=stagePlan(ids,snapshot?.layout,local);
 const dirty=new Set([...view.drafts.edits.values()].map(e=>e.surfaceId));
 const title=(id:string)=>snapshot?surfaceTitle(moduleNodes(snapshot,id),id):id;
 if(!plan)return null;
 const kept=snapshot?.kept??[];
 return <nav className="exo-shelf" aria-label="Earlier in this conversation">
    {kept.map(id=><button key={id} type="button" className="exo-pill" aria-label={`${title(id)} (kept)`} aria-pressed={plan.focus===id} onClick={()=> { setLocal({id,nativeFocus:plan.native}); }}><span>{title(id)}</span><span aria-hidden="true"> ★</span></button>)}
    {kept.length>0&&!kept.includes(plan.native)&&<button type="button" className="exo-pill" aria-pressed={plan.focus===plan.native} onClick={()=> { setLocal(null); }}>{title(plan.native)}</button>}
    {!kept.includes(plan.focus)&&<button type="button" className="exo-keep" onClick={()=> { onKeep(plan.focus); }}>Keep</button>}
    <span>Earlier</span>
    {(()=>{const recent=[...plan.receded].filter(id=>!kept.includes(id)&&(kept.length===0||id!==plan.native)).reverse(),shown=allEarlier?recent:recent.filter((id,i)=>i<3||dirty.has(id));return <>{shown.map(id=><button key={id} type="button" className="exo-pill" aria-pressed={false} title={dirty.has(id)?'Has unsent edits':undefined} onClick={()=> { setLocal({id,nativeFocus:plan.native}); }}><span>{title(id)}</span>{dirty.has(id)&&<span className="exo-dot" aria-label="unsent edits"/>}</button>)}{recent.length>shown.length&&<button type="button" className="exo-more" onClick={()=> { setAllEarlier(true); }}>{recent.length-shown.length} more</button>}{allEarlier&&recent.length>3&&<button type="button" className="exo-more" onClick={()=> { setAllEarlier(false); }}>Fewer</button>}</>;})()}
    {local&&<button type="button" className="exo-follow" onClick={()=> { setLocal(null); }}>Back to the current topic</button>}
   </nav>;
}
/** Exo's look, on the document while the page is shown: a stylesheet of its own, since a host may refuse a <style> element.
 *  First among the adopted sheets, so A2UI's element styles, adopted as pages draw, win over it at equal weight; adopted
 *  sheets come after the host's own. In place before anything is laid out. */
function useLook(){
 useInsertionEffect(()=>{
  const look=new CSSStyleSheet();look.replaceSync(documentStyle+exoTheme);
  document.adoptedStyleSheets=[look,...document.adoptedStyleSheets];
  return()=>{document.adoptedStyleSheets=document.adoptedStyleSheets.filter(sheet=>sheet!==look);};
 },[]);
}
/** What the host shows in place of the live page, if anything: an earlier version of a page (BB: bring-back.tsx). */
export type EarlierSlot=((at:Earlier)=>ReactNode)|null;
/** `revision`: the live page's; `onCurrent`: it is the page on stage after all; `press`: its pressed button, by its label
 *  and how to send it; whether the host accepted it (live-page.ts `pressed`). */
export interface Earlier{threadId:string;revision:number;onCurrent:(page:string)=>void;press:LivePage['pressed']}
/** `threadId`: a bound thread in view (a surface other than Home, #68), on its own page state. */
export function SurfacePage({threadId,local,setLocal,earlier}:{threadId?:string|undefined;local:Local;setLocal:(value:Local)=>void;earlier:EarlierSlot}){
 useLook();
 const host=useScreenHost(),[live,setLive]=useState<LivePage|null>(null),[,tick]=useState(0);
 // A send brings the top of the surface into view (title, page strip, the new bubble), wherever the person had scrolled
 // (owner walkthrough on PR #89; spec E8, F1/F4: each send starts following). The browser's eased scroll, or an instant
 // jump for a person who asked for reduced motion. A press BB accepted takes the same scroll (F6, owner ruling on #138:
 // a press must not jump).
 const scroller=useRef<HTMLElement>(null);
 const toTop=()=>scroller.current?.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 useEffect(()=>{const page=new LivePage(host,threadId,{changed:()=>{tick(n=>n+1);},accepted:toTop},PAGE_CATALOGS);setLive(page);
  const unsend=onSend(id=>{if(id===page.now.threadId){toTop();page.refresh();}});
  return()=>{unsend();page.close();};},[host,threadId]);
 const now=live?.now,v=now?.view,busy=now?.busy??false,thread=now?.threadId??null,revision=v?.committed?.revision??0;
 const instead=thread!==null&&live&&earlier?earlier({threadId:thread,revision,press:(label,send)=>live.pressed(label,send),onCurrent:id=>{setLocal({id,nativeFocus:v?.displayed?nativeFocus(moduleIds(v.displayed),v.displayed.layout):undefined});}}):null;
 // The page in view: its Exo block shows its own latest turn (#134), and a send from the input is on it (E10).
 const inView=!earlier&&v?.displayed?stagePlan(moduleIds(v.displayed),v.displayed.layout,local)?.focus:undefined;
 return <div className="exo-page">
  <main ref={scroller} aria-label="Exo" className="exo-canvas" style={{containerType:'inline-size',containerName:'exo-canvas'}}><div className="exo-frame">
   <div className="exo-top">
    <div className="exo-topline"><SurfaceTitle {...(threadId?{threadId}:{})}/><p aria-label="Surface revision">Revision {revision}</p></div>
    {/* Inert while Exo is busy, as the page is (unchanged from when the strip sat above the page). */}
    {!instead&&live&&v&&v.processor.getSurfaces().size>0&&<div inert={busy}><PageStrip view={v} local={local} setLocal={setLocal} onKeep={id=>{void live.keep(id);}}/></div>}
   </div>
   <ExoBlock threadId={thread} {...(inView?{page:inView}:{})}/>
   <p role="status" aria-live="polite" className="exo-status" data-busy={busy?'true':'false'}>{v?.preview?'Exo is drawing a page — controls wake up when it finishes.':busy?'Exo is updating a page…':now?.ready?null:'Exo is detached or starting.'}</p>
   <div inert={busy}>{instead??(v&&v.processor.getSurfaces().size>0?<Canvas view={v} local={local}/>:<p className="exo-small exo-hint" style={{color:'var(--exo-quiet)'}}>Talk with Exo below. When a picture helps, a page appears here.</p>)}</div>
   {now?.error&&<p role="alert" className="exo-alert exo-failed">{now.error}</p>}
   <SurfaceInput threadId={thread} {...(inView?{page:inView}:{})}/>
  </div></main>
 </div>;
}
