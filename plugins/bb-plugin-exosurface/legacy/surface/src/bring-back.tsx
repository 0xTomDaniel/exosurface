// Bring-back, BB's own extra beside the screen: BB has a chat next to the page, so a card there opens an earlier version of a
// page in place of the live one (RewindView), and a pill in BB's composer carries it with the next message.
import {useEffect,useRef,useState} from 'react';
import {useRpc,useRealtime,useBbNavigate,useComposer,type ComposerMention,type PluginMessageDirectiveProps,type PluginRpcResult} from '@get-bb/plugin-sdk/app';
import {A2uiSurface,MarkdownContext} from '@a2ui/react';
import type {rpcContract} from '../server';
import {pressCall} from './bb-screen-host';
import {deliverySchema} from './delivery';
import {renderBlock} from './markdown';
import {useRewind,setRewind,when,panelOf,type VersionRef} from './rewind-store';
import {PAGE_CATALOGS,type Earlier,type EarlierSlot} from './surface-page';
import {WorkspaceView} from './workspace-view';
import type {PressAction} from './workspace';
import {pressedLabel} from './canvas-memory';
// What the server answers and publishes (server.ts): a surface version, the pending bring-back ('pending-restore' too).
type SurfaceAt=PluginRpcResult<typeof rpcContract.surfaceAt>;type Pending=PluginRpcResult<typeof rpcContract.pending>;
// A surface card in the chat, where Exo drew or edited it. Clicking shows that version on the canvas.
export function ExoSurfaceCard({attributes,message}:PluginMessageDirectiveProps){
 const rpc=useRpc<typeof rpcContract>(),nav=useBbNavigate(),surface=attributes["surface"]??'',revision=Number(attributes["revision"]),valid=/^[a-zA-Z0-9_-]{1,80}$/.test(surface)&&Number.isInteger(revision);
 const[meta,setMeta]=useState<{title:string;at:string}|null>(null),active=useRewind();
 useEffect(()=>{if(valid)rpc.call('surfaceAt',{threadId:message.threadId,surface,revision}).then(m=> { setMeta({title:m.title,at:m.at}); }).catch(()=>undefined);},[surface,revision,message.threadId]);
 if(!valid)return null;const on=active?.surface===surface&&active.revision===revision;
 const open=async()=>{
  // Only the latest card of the surface on stage just loads it. Any other card opens a historical surface being worked on:
  // a pill appears in the input and the next message brings it to the stage; ✕ or removing the pill cancels.
  // Always ask fresh: what is current or on stage changes as the conversation moves.
  const m=await rpc.call('surfaceAt',{threadId:message.threadId,surface,revision}).catch(()=>null);if(!m)return;
  const deployment=m.panel==='surface'?'main' as const:'clone' as const;setRewind({surface,revision,deployment});nav.toPluginPanel(m.panel);
  // Going back to the current stage ends any bring-back in progress (its pill and edits go with it).
  if(m.onStage){setRewind(null);await rpc.call('pending',{threadId:message.threadId,op:'clear'}).catch(()=>undefined);return;}
  await rpc.call('pending',{threadId:message.threadId,op:'set',version:{surface,revision:m.revision}}).catch(()=>undefined);
 };
 return <button type="button" aria-pressed={on} aria-label={`Open page ${meta?.title??surface}`} onClick={()=>{void open();}}
  className={`my-1 flex w-full max-w-md items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors hover:bg-accent ${on?'border-primary':'border-border'}`}>
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="shrink-0 opacity-70"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/></svg>
  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{meta?.title??surface}</span><span className="block text-xs text-muted-foreground">{attributes["action"]==='edited'?'Page edited':'Page'}{meta?` · ${when(meta.at)}`:''}</span></span>
 </button>;
}
// An earlier version of a surface, shown in place of the live canvas. Editing it prepares a bring-back
// (carried with the next message); pressing one of its buttons brings it back right away. ✕ returns to now.
function RewindView({threadId,at:ref,revision,onCurrent,press:send}:Earlier&{at:VersionRef}){
 const rpc=useRpc<typeof rpcContract>();
 const[meta,setMeta]=useState<SurfaceAt|null>(null),[error,setError]=useState(''),[ticks,tick]=useState(0),[pending,setPending]=useState(false);
 const view=useRef<WorkspaceView|null>(null),press=useRef<(a:PressAction)=>Promise<void>>(()=>Promise.resolve());
 useEffect(()=>{let alive=true;setMeta(null);setError('');
  rpc.call('surfaceAt',{threadId,surface:ref.surface,revision:ref.revision}).then(async m=>{if(!alive)return;if(m.onStage){setRewind(null);onCurrent(m.surface);return;}
   const v=new WorkspaceView(a=>{void press.current(a);},()=> { tick(n=>n+1); },PAGE_CATALOGS);v.accept(deliverySchema.parse({epoch:`rewind-${m.surface}-${String(m.revision)}`,checkpoint:m.snapshot as unknown,updates:[],preview:null}));
   const p=await rpc.call('pending',{threadId,op:'get'}).catch(()=>null);if(p?.surface===m.surface&&p.revision===m.revision)for(const u of p.updates)v.processor.getSurfaces().get(m.surface)?.dataModel.set(u.path,u.value);
   view.current?.dispose();view.current=v;setMeta(m);}).catch((e:unknown)=>{if(alive)setError(String(e));});
  return()=>{alive=false;view.current?.dispose();view.current=null;};},[ref.surface,ref.revision,threadId]);
 // Edits to the earlier version become the pending bring-back (the composer shows it).
 useEffect(()=>{const v=view.current;if(!v||!meta)return;const edits=[...v.drafts.edits.values()].filter(e=>e.surfaceId===meta.surface);if(!edits.length)return;
  const t=setTimeout(()=>{rpc.call('pending',{threadId,op:'set',version:{surface:meta.surface,revision:meta.revision},updates:edits.slice(0,16).map(({path,value})=>({path,value}))}).catch((e:unknown)=>{setError(String(e));});},500);return()=> { clearTimeout(t); };},[ticks,meta]);
 press.current=async(a:PressAction)=>{const page=view.current?.committed;if(pending||!meta||!page)return;setPending(true);setError('');
  if(await send(pressedLabel(page,a),async()=>(await rpc.call('action',{threadId,revision,rewind:{surface:meta.surface,revision:meta.revision},...pressCall(a)})).accepted))setRewind(null);setPending(false);};
 const cancel=async()=>{setRewind(null);await rpc.call('pending',{threadId,op:'clear'}).catch(()=>undefined);};
 const surface=meta?view.current?.processor.getSurfaces().get(meta.surface):null;
 return <div>
  <div className="mb-4 flex items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm" role="status">
   <span className="min-w-0 flex-1"><strong>{meta?.current?'Not on stage':'Earlier version'}</strong>{meta?<> · {meta.action==='edited'?'edited':'drawn'} {when(meta.at)} · it comes to the stage with your next message (✕ to keep the current stage)</>:' · loading…'}</span>
   <button type="button" aria-label="Back to the current stage" onClick={()=>{void cancel();}} className="rounded px-2 py-1 hover:bg-accent">✕</button>
  </div>
  {error&&<p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}
  <div inert={pending}>{surface&&meta&&<section data-surface={meta.surface} aria-label={meta.title} className="exo-generated min-w-0"><MarkdownContext.Provider value={renderBlock}><A2uiSurface surface={surface}/></MarkdownContext.Provider></section>}</div>
 </div>;
}
/** The earlier version open in place of the live page, for the page's slot. */
export function useEarlier():EarlierSlot{
 const at=useRewind();
 useRealtime('pending-restore',v=>{if(!v)setRewind(null);});
 return at?.deployment==='main'?live=><RewindView {...live} at={at}/>:null;
}
// The bring-back lives in the input box as a pill (like an attachment). Inserted when a pending bring-back appears;
// removing the pill cancels it; sending resolves it (the server brings the surface back first). Falls back to a
// small card above the input if the pill can't be inserted.
const pillKey=(p:NonNullable<Pending>)=>`${p.deployment}|${p.surface}@${String(p.revision)}`;
const isPill=(m:ComposerMention,key:string)=>m.kind==='plugin'&&m.provider==='surface'&&m.id===key;
export function BringBackPill(){
 const composer=useComposer(),rpc=useRpc<typeof rpcContract>(),nav=useBbNavigate(),threadId=composer.scope.kind==='thread'?composer.scope.threadId:null;
 const[p,setP]=useState<Pending>(null),[fallback,setFallback]=useState(false),inserted=useRef<string|null>(null),sent=useRef<string|null>(null);
 useEffect(()=>{if(threadId)rpc.call('pending',{threadId,op:'get'}).then(setP).catch(()=> { setP(null); });},[threadId]);
 useRealtime('pending-restore',v=> { setP(v as Pending); });
 useEffect(()=>composer.onSubmitted(()=>{sent.current=inserted.current;}),[composer]);
 const mentions=composer.draft.mentions;
 useEffect(()=>{
  if(!threadId)return;const key=p?.threadId===threadId?pillKey(p):null;
  const ours=composer.draft.mentions.filter(m=>m.kind==='plugin'&&m.provider==='surface');
  // One bring-back at a time: keep only the pending surface's pill (or, with nothing pending, the latest one typed).
  // A pill we inserted for a bring-back that has since been cancelled goes too.
  const keep=key?ours.find(m=>isPill(m,key)):ours.filter(m=>m.kind==='plugin'&&m.id!==inserted.current).at(-1);
  const remove=ours.filter(m=>m!==keep);
  if(remove.length){composer.replace(cur=>{let text=cur.text,ms=[...cur.mentions];
   for(const m of [...remove].sort((x,y)=>y.from-x.from)){const cut=m.to-m.from+(text[m.to]===' '?1:0);text=text.slice(0,m.from)+text.slice(m.from+cut);ms=ms.filter(x=>!(x.from===m.from&&x.to===m.to)).map(x=>x.from>m.from?{...x,from:x.from-cut,to:x.to-cut}:x);}
   return {...cur,text,mentions:ms};});return;}
  if(p&&key&&!keep){
   if(inserted.current!==key){try{composer.insert([{provider:'surface',id:key,label:`↺ ${p.title} (${when(p.at)})`},' '],{at:'end'});inserted.current=key;setFallback(false);}catch{setFallback(true);}}
   else if(sent.current!==key){inserted.current=null;setRewind(null);rpc.call('pending',{threadId,op:'clear'}).catch(()=>undefined);}
  }
  if(!key){inserted.current=null;sent.current=null;}
 },[p,mentions,threadId]);
 if(!fallback||!p||!threadId||p.threadId!==threadId)return null;
 const stop=async()=>{setRewind(null);setP(null);await rpc.call('pending',{threadId,op:'clear'}).catch(()=>undefined);};
 return <div className="flex items-center gap-2 text-sm">
  <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" onClick={()=>{setRewind({surface:p.surface,revision:p.revision,deployment:p.deployment});nav.toPluginPanel(panelOf(p.deployment));}}>↺ Bringing back <strong>{p.title}</strong> ({when(p.at)} version)</button>
  <button type="button" aria-label="Stop bringing it back" className="rounded px-2 py-0.5 hover:bg-accent" onClick={()=>{void stop();}}>✕</button>
 </div>;
}
// A ✕ inside the input box (next to send) that cancels the bring-back; shown only while one is pending.
export function BringBackCancel(){
 const composer=useComposer(),rpc=useRpc<typeof rpcContract>(),threadId=composer.scope.kind==='thread'?composer.scope.threadId:null;
 const[p,setP]=useState<Pending>(null);
 useEffect(()=>{if(threadId)rpc.call('pending',{threadId,op:'get'}).then(setP).catch(()=> { setP(null); });},[threadId]);
 useRealtime('pending-restore',v=> { setP(v as Pending); });
 if(!p||!threadId||p.threadId!==threadId)return null;
 const stop=async()=>{setRewind(null);setP(null);await rpc.call('pending',{threadId,op:'clear'}).catch(()=>undefined);};
 return <button type="button" aria-label={`Stop bringing back ${p.title}`} title={`Stop bringing back “${p.title}”`} onClick={()=>{void stop();}}
  className="inline-flex h-8 items-center gap-1 rounded-full border border-border px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">↺ <span aria-hidden="true">✕</span></button>;
}
