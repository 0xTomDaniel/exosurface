// Surfaces as conversation history: every version of every surface, derived from the
// native session (never a second source of truth), plus the system's rule for keeping
// the live canvas small. The agent never manages the past; nothing is ever deleted.
import {z} from 'zod';
import {applyDelta,moduleIds,moduleNodes,validateSnapshot,prop,MAX_BYTES,MAX_SURFACES,type Snapshot,type Delta,type PageMessage} from './workspace.ts';
import {surfaceTitle} from './stage.ts';

const action=z.enum(['drew','edited','changed','brought back','retired','withdrawn']);
type Action=z.infer<typeof action>;
export interface Version {revision:number;at:string;surface:string;title:string;action:Action;messages:PageMessage[]}
// A tool result's cards as the update tool writes them; a card of another shape names no action.
export const card=z.object({surface:z.string(),action});
export type Card=z.infer<typeof card>;
/** Who changed the pages: Exo; the person's edit, press values, bring-back or stage; the clone's observer, for Exo. */
export type Source='agent'|'edit'|'press'|'restore'|'stage'|'observer';
/** A delta's messages, each still to be read (applyDelta parses them). */
const messagesOf=(delta:Delta):readonly unknown[]=>delta.messages;

const surfaceMessages=(s:Snapshot,id:string)=>s.messages.filter(m=>(m.createSurface??m.updateComponents??m.updateDataModel)?.surfaceId===id);
const touched=(delta:Delta)=>{const t=new Set<string>(),created=new Set<string>(),deleted=new Set<string>();
 for(const m of messagesOf(delta)){const b=prop(m,'createSurface')??prop(m,'updateComponents')??prop(m,'updateDataModel')??prop(m,'deleteSurface'),id=prop(b,'surfaceId');if(!b||typeof id!=='string')continue;if(prop(m,'deleteSurface'))deleted.add(id);else{t.add(id);if(prop(m,'createSurface'))created.add(id);}}
 return {t,created,deleted};};

/** Versions produced by one committed change. `cards` (from the tool result) names the agent's actions. */
export function versionsOf(prev:Snapshot|null,next:Snapshot,delta:Delta,source:Source,at:string,cards?:Card[],retired:string[]=[]):Version[]{
 const {t,created,deleted}=touched(delta),out:Version[]=[],live=new Set(moduleIds(next));
 for(const id of t)if(live.has(id)){
  const action:Action=cards?.find(c=>c.surface===id)?.action??(source==='agent'||source==='observer'?(created.has(id)?'drew':'edited'):source==='restore'?'brought back':'changed');
  out.push({revision:next.revision,at,surface:id,title:surfaceTitle(moduleNodes(next,id),id),action,messages:surfaceMessages(next,id)});
 }
 for(const id of deleted)if(!live.has(id)&&prev&&moduleIds(prev).includes(id))
  out.push({revision:next.revision,at,surface:id,title:surfaceTitle(moduleNodes(prev,id),id),action:retired.includes(id)?'retired':'withdrawn',messages:surfaceMessages(prev,id)});
 return out;
}

/** The surface as it was at `revision` (latest version at or before it). */
export function versionAt(versions:readonly Version[],surface:string,revision:number):Version|null{
 let hit:Version|null=null;for(const v of versions)if(v.surface===surface&&v.revision<=revision&&v.action!=='retired'&&v.action!=='withdrawn')hit=v;return hit;
}
/** That version, whether it is current (its page's latest, and live) and whether its page is then on stage, as the pages now are. */
export function versionNow({snapshot,stage}:{snapshot:Snapshot|null;stage:string|null},versions:readonly Version[],surface:string,revision:number):{version:Version;current:boolean;onStage:boolean}|null{
 const version=versionAt(versions,surface,revision);if(!version)return null;
 const current=!!snapshot&&moduleIds(snapshot).includes(surface)&&versionAt(versions,surface,Infinity)===version;
 return {version,current,onStage:current&&stage===surface};
}
/** Latest known version of every surface not on the live canvas (most recent first). */
export function archived(versions:readonly Version[],live:readonly string[]):Version[]{
 const last=new Map<string,Version>();for(const v of versions)if(v.action!=='retired'&&v.action!=='withdrawn')last.set(v.surface,v);
 const gone=new Set<string>();for(const v of versions)if(v.action==='withdrawn')gone.add(v.surface);else if(v.action!=='retired')gone.delete(v.surface);
 return [...last.values()].filter(v=>!live.includes(v.surface)&&!gone.has(v.surface)).sort((a,b)=>b.revision-a.revision);
}
/** One historical version as a single-surface snapshot the renderer and translator accept. */
export const versionSnapshot=(v:Version):Snapshot=>validateSnapshot({revision:v.revision,messages:v.messages,incremental:true});

const idsAfter=(current:Snapshot|null,messages:readonly unknown[])=>{const order=current?moduleIds(current):[];for(const m of messages){const id=prop(prop(m,'createSurface')??prop(m,'deleteSurface'),'surfaceId');if(typeof id!=='string'||!id)continue;const i=order.indexOf(id);if(i>=0)order.splice(i,1);if(prop(m,'createSurface'))order.push(id);}return order;};
/** The live canvas holds what is in view. When a change would leave more than MAX_SURFACES surfaces
 *  (or exceed the byte bound), the system retires the least recently changed ones that are not
 *  protected (stage, beside, just changed). Retired surfaces stay in history and can be reopened. */
export function retirement(current:Snapshot|null,messages:unknown[],layout:Delta['layout'],protect:readonly string[]):{messages:unknown[];retired:string[]}{
 const baseRevision=current?.revision??0,retired:string[]=[];let all=messages;
 for(let guard=0;guard<64;guard++){
  let next:Snapshot|null;try{next=applyDelta(current,{baseRevision,revision:baseRevision+1,messages:all,...(layout?{layout}:{})});}
  catch(e){const tooMany=String(e).includes('too_big')||String(e).includes('exceeds 40KB');if(!tooMany)throw e;next=null;}
  const ids=next?moduleIds(next):idsAfter(current,all);
  const bytes=next?JSON.stringify(next).length:Infinity;
  if(next&&ids.length<=MAX_SURFACES&&bytes<=MAX_BYTES*0.9)return {messages:all,retired};
  const keep=new Set([...protect,...(current?.kept??[]),...(next?.layout?.focus?[next.layout.focus]:[]),...(next?.layout?.beside??[])]);
  const victim=ids.find(id=>!keep.has(id)&&!retired.includes(id));if(!victim){if(next)return {messages:all,retired};throw Error('Canvas bound exceeded by the surfaces in this call alone; split it into smaller surfaces');}
  retired.push(victim);all=[...all,{version:'1.0',deleteSurface:{surfaceId:victim}}];
 }
 throw Error('Retirement did not converge');
}
