// Pages (#381): the only holder of page state in the page extension. A change is decided on the current state, kept in the
// commit store, and only then becomes the state. One function, follow, turns a commit into state, live and read back.
import {randomUUID} from 'node:crypto';
import {applyDelta,moduleIds,type Delta,type Snapshot} from './workspace.ts';
import {archived,versionsOf,type Card,type Source,type Version} from './canvas-history.ts';
import {planData,type DataRequest} from './canvas-input.ts';

/** One page change as a store keeps it: made from `baseRevision`, at `at` (ISO time). `journal`: facts a store keeps beside
 *  it that make no state. A `clear`, or a legacy `checkpoint`, starts over from its snapshot: no version before it reads again. */
export type Commit={baseRevision:number;at:string}&(
 |{source:Source;delta:Delta;cards?:Card[]|undefined;retired?:string[]|undefined;journal?:Readonly<Record<string,unknown>>}
 |{source:'clear'|'checkpoint';snapshot:Snapshot});
/** Where commits are kept, oldest first. `append` keeps a commit or refuses it with a reason, at once. */
export interface CommitStore {read():readonly Commit[];append(commit:Commit):{ok:true}|{ok:false;reason:string}}

export interface PagesState {
 snapshot:Snapshot|null;
 /** The snapshot's revision, 0 before the first page. */
 revision:number;
 /** Every page version since the last clear, oldest first. */
 versions:readonly Version[];
 /** The latest version of each page no longer on the surface, newest first. */
 earlier:readonly Version[];
 /** What a view needs to catch up: the last changes of this epoch, bounded. An older view, or one of another epoch, starts from the snapshot. */
 epoch:string;updates:readonly Delta[];
}
/** The person's edit, press values or Keep; or a change whose commit its caller has already decided. */
export type Change=DataRequest|{commit:Commit};
export type Decision={ok:true;commit:Commit;state:PagesState}|{ok:false;reason:string};
export interface Pages {
 readonly state:PagesState;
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
const stateOf=(held:Held):PagesState=>({...held,revision:held.snapshot?.revision??0,earlier:archived(held.versions,held.snapshot?moduleIds(held.snapshot):[])});

/** The state a commit makes of the one before it. */
function follow(held:Held,commit:Commit):Held{
 if('snapshot' in commit)return {snapshot:commit.snapshot,versions:[],epoch:randomUUID(),updates:[]};
 const {delta,source,at,cards,retired}=commit,snapshot=applyDelta(held.snapshot,delta),updates=[...held.updates,delta];
 while(updates.length>MAX_UPDATES||JSON.stringify(updates).length>MAX_UPDATES_UNITS)updates.shift();
 return {snapshot,versions:[...held.versions,...versionsOf(held.snapshot,snapshot,delta,source,at,cards,retired)],epoch:held.epoch,updates};
}

export function openPages(store:CommitStore):Pages{
 const read=(epoch:string=randomUUID())=>stateOf({...store.read().reduce<Held>((held,commit)=>({...follow(held,commit),updates:[]}),{snapshot:null,versions:[],epoch,updates:[]}),epoch});
 let state=read();
 const next=(commit:Commit)=>{
  if(commit.baseRevision!==state.revision)throw Error(`A page change made from revision ${String(commit.baseRevision)} does not follow revision ${String(state.revision)}`);
  return stateOf(follow(state,commit));
 };
 const decide=(request:DataRequest):Commit=>{
  if(!state.snapshot)throw Error('No pages to change');
  const {delta}=planData(state.snapshot,request);
  return {source:request.source,delta,baseRevision:delta.baseRevision,at:new Date().toISOString(),journal:{mutationId:request.mutationId}};
 };
 const propose=(change:Change):Decision=>{
  try{const commit='commit' in change?change.commit:decide(change);return {ok:true,commit,state:next(commit)};}
  catch(e){return {ok:false,reason:e instanceof Error?e.message:String(e)};}
 };
 return {
  get state(){return state;},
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
