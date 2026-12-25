// BB as the screen's host (screen-host.ts): the page server's calls and realtime channels. A channel only repeats what a call
// answers, so a state it missed is caught up by polling: every 5 s with the window in view, every 10 s hidden.
import {useRef,useState,type ReactNode} from 'react';
import {useRpc,useRealtime,type PluginRpcResult} from '@get-bb/plugin-sdk/app';
import type {rpcContract} from '../../../server';
import {z} from 'zod';
import {deliverySchema} from './delivery';
import {CATALOGS,type PressAction} from './workspace';
import {ScreenHostContext,type Named,type ScreenHost,type Turn} from './screen-host';
type Rpc=ReturnType<typeof useRpc<typeof rpcContract>>;
type Channel='surface-main'|'surface-thread';
// A realtime signal: a page state or an error; on surface-thread it names its thread.
type Signal={threadId?:unknown;message?:unknown}|null|undefined;
/** What the page server's `action` call takes besides the thread and revision. */
export const pressCall=(action:PressAction)=>({event:{version:'1.0' as const,action},actionId:crypto.randomUUID(),metadata:{a2uiClientCapabilities:{'1.0':{supportedCatalogIds:CATALOGS}}}});
// `exo_block` as the page server answers it; its contract names `messageId` once #418 is in (#417).
const answered=z.object({messageId:z.string().nullable().optional()});
function bbHost(rpc:()=>Rpc){
 const turn=async(threadId:string,page?:string):Promise<Turn>=>{const now=await rpc().call('exo_block',{threadId,...(page?{page}:{})});return {...now,...answered.parse(now)};};
 const follows=new Set<{channel:Channel;surface:string|undefined;pushed:(payload:unknown)=>void;failed:(message:string)=>void}>();
 const following=(channel:Channel,payload:unknown)=>[...follows].filter(f=>f.channel===channel&&(!f.surface||(payload as Signal)?.threadId===f.surface));
 const listening=new Set<(named?:Named)=>void>();
 const host:ScreenHost={
  followPage(surface,have,on){
   let stopped=false,timer:ReturnType<typeof setTimeout>|undefined,inFlight=false,again=false,pushes=0;
   const show=(raw:PluginRpcResult<typeof rpcContract.workspace>)=>{on.page({threadId:raw.threadId,ready:raw.ready,streaming:raw.streaming,delivery:deliverySchema.parse(raw.delivery)});};
   const poll=async()=>{
    inFlight=true;const before=pushes;
    // A push that arrived meanwhile is newer than this answer.
    try{const answer=await rpc().call('workspace',{deployment:'main',...(surface?{threadId:surface}:{}),cursor:have()});if(!stopped&&before===pushes)show(answer);}
    catch(e){if(!stopped)on.failed(String(e));}
    finally{inFlight=false;if(!stopped){timer=setTimeout(()=>{void poll();},again?0:document.hidden?10000:5000);again=false;}}
   };
   const refresh=()=>{if(stopped)return;clearTimeout(timer);if(inFlight){again=true;return;}void poll();};
   const follow={channel:surface?'surface-thread' as const:'surface-main' as const,surface,failed:on.failed,
    pushed:(payload:unknown)=>{pushes++;try{show(payload as PluginRpcResult<typeof rpcContract.workspace>);}catch(e){on.failed(String(e));refresh();}}};
   follows.add(follow);void poll();
   return {refresh,stop(){stopped=true;clearTimeout(timer);follows.delete(follow);}};
  },
  // BB pushes nothing about a turn: asked again 1 s after an answer that Exo works, else 4 s. Only the answer to the latest
  // question counts: an earlier one still on its way is older.
  followTurn(threadId,page,on){
   let stopped=false,timer:ReturnType<typeof setTimeout>|undefined,working=false,asked=0;
   const read=async()=>{clearTimeout(timer);const mine=++asked,old=()=>stopped||mine!==asked;try{const now=await turn(threadId,page);if(old())return;working=now.working;on.turn(now);}catch(e){if(!old())on.failed(String(e));}
    finally{if(!old())timer=setTimeout(()=>{void read();},working?1000:4000);}};
   void read();
   return {refresh(){working=true;void read();},stop(){stopped=true;clearTimeout(timer);}};
  },
  turn,
  async press(threadId,revision,action){return (await rpc().call('action',{threadId,revision,...pressCall(action)})).accepted;},
  async send(threadId,text,page){await rpc().call('exo_send',{threadId,text,...(page?{page}:{})});},
  async edit(threadId,revision,change){await rpc().call('edit',{threadId,revision,...change,mutationId:crypto.randomUUID()});},
  surfaces:{
   async list(){return (await rpc().call('thread_list',null)).threads;},
   onChange(heard){listening.add(heard);return()=>{listening.delete(heard);};},
   async create(){return (await rpc().call('thread_new',null)).threadId;},
   rename(threadId,name){return rpc().call('thread_rename',{threadId,name});},
  },
 };
 return {host,
  /** A surface named (from its first message, #82, or by the person): the signal carries the name. A malformed one still counts as a change. */
  named(payload:unknown){const v=payload as {threadId?:unknown;title?:unknown}|null|undefined,named=typeof v?.threadId==='string'&&typeof v.title==='string'?{threadId:v.threadId,title:v.title}:undefined;for(const heard of listening)heard(named);},
  /** A send, a press, or a turn Exo finished moves its surface up (N9). */
  moved(){for(const heard of listening)heard();},
  pushed(channel:Channel,payload:unknown){for(const f of following(channel,payload))f.pushed(payload);},
  failed(channel:Channel,payload:unknown){const message:unknown=(payload as Signal)?.message??'Workspace stream failed';for(const f of following(channel,payload))f.failed(String(message));}};
}
/** Gives the screen below it BB as its host. BB offers its calls and channels as hooks only; the host object is one for the
 *  life of the tab, so a new rpc client never closes a page being edited. */
export function BbScreenHost({children}:{children:ReactNode}){
 const rpc=useRpc<typeof rpcContract>(),latest=useRef(rpc);latest.current=rpc;
 const[bb]=useState(()=>bbHost(()=>latest.current));
 useRealtime('surface-main',v=>{bb.pushed('surface-main',v);});
 useRealtime('surface-main-error',v=>{bb.failed('surface-main',v);});
 useRealtime('surface-thread',v=>{bb.pushed('surface-thread',v);});
 useRealtime('surface-thread-error',v=>{bb.failed('surface-thread',v);});
 useRealtime('surface-names',v=>{bb.named(v);});
 useRealtime('surface-activity',()=>{bb.moved();});
 return <ScreenHostContext.Provider value={bb.host}>{children}</ScreenHostContext.Provider>;
}
