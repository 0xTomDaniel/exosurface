// What Exo asks of Pages (pages.ts): one call that changes pages, planned on the current state, and one read, both in the
// snapshot format and in the words Exo reads. Decides only: nothing here keeps a change.
import {z} from 'zod';
import {moduleIds,type Delta,type Snapshot} from './workspace.ts';
import {admit} from './page-admission.ts';
import {changeMessages,readVersion,surfaceSnapshot,type Edit} from './snapshot-format.ts';
import {retirement,versionSnapshot,type Card,type Version} from './canvas-history.ts';
import {nativeFocus} from './stage.ts';

/** Exo's page call, made from `baseRevision`: pages to draw (snapshot format), edits by ref, pages to withdraw, and what to
 *  put on stage and beside it. */
export interface PageCall {source:'agent';baseRevision:number;snapshot?:string|undefined;edits?:Edit[]|undefined;delete?:string[]|undefined;focus?:string|undefined;beside?:string[]|undefined}
interface Held {snapshot:Snapshot|null;revision:number;versions:readonly Version[];earlier:readonly Version[]}

const fromHistory=({earlier}:Held,page:string)=>{const v=earlier.find(x=>x.surface===page);return v?versionSnapshot(v):null;};
// A validator's error: its issues, told as plain words, never raw schema JSON (which misled the model into cutting content).
const validationFailure=z.object({issues:z.array(z.object({path:z.array(z.unknown()),message:z.string()}))});
const plainWords=(error:unknown)=>{
 const failed=validationFailure.safeParse(error);
 if(failed.success)return `Page rejected: ${failed.data.issues.slice(0,3).map(i=>`${i.path.join('.')||'canvas'}: ${i.message}`).join('; ')}`;
 return error instanceof Error?error.message:String(error);
};

/** The change Exo's call makes, which pages it slides into history, and what its result says. Throws a refusal in plain words. */
export function planCall(held:Held,call:PageCall):{delta:Delta;cards:Card[];retired:string[];said:string}{
 const {snapshot:current,revision}=held;
 try{
  if(call.baseRevision!==revision)throw Error(`stale baseRevision ${String(call.baseRevision)}; the surface is at revision ${String(revision)} (see the outline)`);
  const {drawn,edited,deleted,...change}=changeMessages(current,call,page=>fromHistory(held,page));
  // Drawing moves the stage by default; edits and deletes leave it where it is.
  const stays=(id:string)=>!deleted.includes(id),was=drawn.length?undefined:current?.layout;
  const layout=call.focus||call.beside?{...(call.focus?{focus:call.focus}:{}),...(call.beside?{beside:call.beside}:{})}
   :was&&{...(was.focus&&stays(was.focus)?{focus:was.focus}:{}),...(was.beside?{beside:was.beside.filter(stays)}:{})};
  // The system keeps the live canvas small: older surfaces retire into history (never deleted, never the agent's job).
  const {messages,retired}=retirement(current,change.messages,layout,[...drawn,...edited,...(call.focus?[call.focus]:[]),...(call.beside??[])]);
  const {delta,next}=admit(current,{baseRevision:revision,revision:revision+1,messages,...(layout?{layout}:{})}),stage=nativeFocus(moduleIds(next),next.layout);
  const did=Object.entries({drew:drawn,edited,withdrew:deleted}).flatMap(([verb,pages])=>pages.length?[`${verb} page ${pages.join(', ')}`]:[]).join('; ');
  return {delta,retired,cards:[...drawn.map(surface=>({surface,action:'drew' as const})),...edited.map(surface=>({surface,action:'edited' as const}))],
   said:`Surface revision ${String(next.revision)}: ${did}.${stage?` On stage: ${stage}.`:''}`};
 }catch(error){throw Error(plainWords(error),{cause:error});}
}

/** What Exo reads: the page on the surface or from history, one of its versions by the revision that made it, or every page. */
export function readPages(held:Held,page?:string,version?:number):string{
 const {snapshot,versions}=held,revision=String(held.revision),ids=snapshot?moduleIds(snapshot):[];
 // A version by its identity (page ref, revision): read only, nothing on the surface changes.
 if(version!==undefined){
  if(!page)throw Error('Name the page whose version to read');
  return `Page ${page}, version ${String(version)} (as committed then; the surface is at revision ${revision}):\n${readVersion(versions,page,version)}`;
 }
 if(!snapshot||!ids.length)return `No pages on the surface (revision ${revision}).`;
 if(page&&!ids.includes(page)){
  const old=fromHistory(held,page);if(!old)throw Error(`No page ${page} on the surface or in its history`);
  return `From history (not on the surface now; editing or redrawing it brings it back):\n${surfaceSnapshot(old,page)}`;
 }
 return `Revision ${revision}.\n${(page?[page]:ids).map(id=>surfaceSnapshot(snapshot,id)).join('\n')}`;
}
