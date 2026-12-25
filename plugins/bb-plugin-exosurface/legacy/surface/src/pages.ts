// Pages (#381): the only holder of page state in the page extension. A change is decided on the current state, kept in the
// commit store, and only then becomes the state. One function, follow, turns a commit into state, live and read back.
import {randomUUID} from 'node:crypto';
import {applyDelta,moduleIds,validateSnapshot,type Delta,type Snapshot} from './workspace.ts';
import {archived,versionAt,versionsOf,type Card,type Source,type Version} from './canvas-history.ts';
import {planData,planRestore,type DataRequest} from './canvas-input.ts';
import type {CanvasRestore} from './canvas-client.ts';
import {describeEdits} from './canvas-memory.ts';
import {admit} from './page-admission.ts';
import {planCall,readPages,type PageCall} from './exo-pages.ts';
import {nativeFocus} from './stage.ts';

/** One page change as a store keeps it: made from `baseRevision`, at `at` (ISO time). `journal`: facts a store keeps beside
 *  it that make no state. A `clear`, or a legacy `checkpoint`, starts over from its snapshot: no version before it reads again. */
export type Commit={baseRevision:number;at:string}&(
 |{source:Source;delta:Delta;cards?:Card[]|undefined;retired?:string[]|undefined;journal?:Readonly<Record<string,unknown>>}
 |{source:'clear'|'checkpoint';snapshot:Snapshot;delta?:never;cards?:never;retired?:never});
/** Where commits are kept, oldest first. `append` keeps a commit or refuses it with a reason, at once. */
export interface CommitStore {read():readonly Commit[];append(commit:Commit):{ok:true}|{ok:false;reason:string}}

export interface PagesState {
 snapshot:Snapshot|null;
 /** The snapshot's revision, 0 before the first page. */
 revision:number;
 /** The page on stage: the focused page, else the newest; null when there is none. */
 stage:string|null;
 /** Every page version since the last clear, oldest first. */
 versions:readonly Version[];
 /** The latest version of each page no longer on the surface, newest first. */
 earlier:readonly Version[];
 /** What a view needs to catch up: the last changes of this epoch, bounded. An older view, or one of another epoch, starts from the snapshot. */
 epoch:string;updates:readonly Delta[];
}
/** Page messages made by the older page tool or, for Exo, by the clone's observer. */
interface PageMessages {source:'agent'|'observer';delta:Delta;journal?:Readonly<Record<string,unknown>>}
/** What the person asks for: an edit, press values or Keep; an earlier version brought back, with edits; the page a send or
 *  press came from (its id) put on stage; the surface cleared. */
type PersonChange=DataRequest|{restore:CanvasRestore}|{stage:string}|{clear:true};
/** The person's change; Exo's page call or ready messages. */
export type Change=PersonChange|PageCall|PageMessages;
/** `said`: what a page call of Exo's did, as its result tells Exo; empty for any other change. */
export type Decision={ok:true;commit:Commit;state:PagesState;said:string}|{ok:false;reason:string};
export interface Pages {
 readonly state:PagesState;
 /** The pages as Exo reads them: one page (on the surface, else from history), its version made by revision `version`, or all. Throws what Exo is told when there is no such page. */
 read(page?:string,version?:number):string;
 /** Decides only: the commit and the state it would make, or why not. Nothing is kept. */
 propose(change:Change):Decision;
 /** Decides, keeps the commit in the store, then becomes it. Refused, by the rules or the store, nothing has changed. */
 change(change:Change):Decision;
 /** Becomes a commit the store already holds. Throws, unchanged, on one that does not follow the current revision. */
 recorded(commit:Commit):void;
 /** Reads the store again, with no changes to catch up on; a new epoch unless one is given. */
 reload(epoch?:string):void;
}

const MAX_UPDATES=128,MAX_UPDATES_UNITS=512*1024;
type Held=Pick<PagesState,'snapshot'|'versions'|'epoch'|'updates'>;
const stateOf=(held:Held):PagesState=>{
 const ids=held.snapshot?moduleIds(held.snapshot):[];
 return {...held,revision:held.snapshot?.revision??0,stage:nativeFocus(ids,held.snapshot?.layout)??null,earlier:archived(held.versions,ids)};
};

/** The state a commit makes of the one before it. */
function follow(held:Held,commit:Commit):Held{
 if('snapshot' in commit)return {snapshot:commit.snapshot,versions:[],epoch:randomUUID(),updates:[]};
 const {delta,source,at,cards,retired}=commit,snapshot=applyDelta(held.snapshot,delta),updates=[...held.updates,delta];
 while(updates.length>MAX_UPDATES||JSON.stringify(updates).length>MAX_UPDATES_UNITS)updates.shift();
 return {snapshot,versions:[...held.versions,...versionsOf(held.snapshot,snapshot,delta,source,at,cards,retired)],epoch:held.epoch,updates};
}

/** Decides the person's change on these pages, keeping nothing: the commit and the surface it makes. Throws the refusal, in the
 *  words shown. The person's turn (persons-turn.ts) asks it for a press, a send's page and a bring-back, the BB server before
 *  an edit; Pages asks it for the change itself. */
export function decide({snapshot,versions}:Pick<PagesState,'snapshot'|'versions'>,change:PersonChange):{commit:Commit;next:Snapshot}{
 const at=new Date().toISOString();
 if('restore' in change){
  const r=change.restore,v=versionAt(versions,r.surfaceId,r.revision);if(!v)throw Error(`No version of ${r.surfaceId} at revision ${String(r.revision)}`);
  const {delta,next,retired}=planRestore(snapshot,v,r);
  // What Exo is told on its next turn.
  const changes=describeEdits(next,r.updates.length?[{messages:r.updates.map(u=>({updateDataModel:{surfaceId:r.surfaceId,path:u.path,value:u.value}}))}]:[]);
  return {next,commit:{source:'restore',delta,baseRevision:delta.baseRevision,at,retired,journal:{mutationId:r.mutationId,surfaceId:r.surfaceId,fromRevision:v.revision,at:v.at,title:v.title,changes,retired,announced:r.announced===true}}};
 }
 if('stage' in change){
  const focus=change.stage;if(!snapshot||!moduleIds(snapshot).includes(focus))throw Error('The initiating page must be brought back before sending');
  const {delta,next}=admit(snapshot,{baseRevision:snapshot.revision,revision:snapshot.revision+1,messages:[],layout:{...snapshot.layout,focus,beside:(snapshot.layout?.beside??[]).filter(id=>id!==focus)}});
  return {next,commit:{source:'stage',delta,baseRevision:delta.baseRevision,at}};
 }
 if('clear' in change){const baseRevision=snapshot?.revision??0,next=validateSnapshot({revision:baseRevision+1,messages:[]});return {next,commit:{source:'clear',baseRevision,at,snapshot:next}};}
 if(!snapshot)throw Error('No pages to change');
 const {delta,next}=planData(snapshot,change);
 return {next,commit:{source:change.source,delta,baseRevision:delta.baseRevision,at,journal:{mutationId:change.mutationId}}};
}

export function openPages(store:CommitStore):Pages{
 const read=(epoch:string=randomUUID())=>stateOf({...store.read().reduce<Held>((held,commit)=>({...follow(held,commit),updates:[]}),{snapshot:null,versions:[],epoch,updates:[]}),epoch});
 let state=read();
 const next=(commit:Commit)=>{
  if(commit.baseRevision!==state.revision)throw Error(`A page change made from revision ${String(commit.baseRevision)} does not follow revision ${String(state.revision)}`);
  return stateOf(follow(state,commit));
 };
 const decided=(change:Change):{commit:Commit;said?:string}=>{
  const at=new Date().toISOString();
  if('delta' in change){const {delta}=admit(state.snapshot,change.delta);return {commit:{...change,delta,baseRevision:delta.baseRevision,at}};}
  if('source' in change&&change.source==='agent'){const {said,...made}=planCall(state,change);return {commit:{source:'agent',...made,baseRevision:made.delta.baseRevision,at},said};}
  return {commit:decide(state,change).commit};
 };
 const propose=(change:Change):Decision=>{
  try{const {commit,said=''}=decided(change);return {ok:true,commit,state:next(commit),said};}
  catch(e){return {ok:false,reason:e instanceof Error?e.message:String(e)};}
 };
 return {
  get state(){return state;},
  read:(page,version)=>readPages(state,page,version),
  propose,
  change(change){
   const decision=propose(change);if(!decision.ok)return decision;
   const kept=store.append(decision.commit);if(!kept.ok)return kept;
   state=decision.state;return decision;
  },
  recorded(commit){state=next(commit);},
  reload(epoch){state=read(epoch);},
 };
}
