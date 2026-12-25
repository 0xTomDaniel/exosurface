// The person's turn (#382): a message the person sends, a button they press, or an earlier version they bring back, goes in as
// one step with its page changes.
// This module decides what goes in, in which order, and what is refused; a host takes the whole turn as one. It knows no
// host: BB's is legacy/primary/src/turn-host.ts.
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {decide,type Commit,type PagesState} from './pages.ts';
import {versionAt} from './canvas-history.ts';
import {boundUpdates,describePress,pressedLabel} from './canvas-memory.ts';
import {validateAction} from './workspace.ts';
import type {CanvasRestore} from './canvas-client.ts';

const updates=z.array(z.strictObject({path:z.string(),value:z.unknown().optional()}));
/** What a person's act keeps and starts, plain data: it crosses to the process that keeps the pages. `id`: the same act
 *  delivered again carries the same id. `bringBack`: an earlier version, with the person's edits. `values`: the inputs a press
 *  changed, on the revision the pages have once the version is back. `input`: what Exo reads and the page it came from; for a
 *  press also the button, its action and every value it offers, changed or not, for a host that takes data with its input. None:
 *  a version comes back alone, and Exo is not started; `announced`: Exo is told of it another way. */
export const turnSchema=z.strictObject({
 id:z.string(),
 bringBack:z.strictObject({surfaceId:z.string(),revision:z.number().int(),updates,mutationId:z.string(),announced:z.boolean().optional()}).optional(),
 values:z.strictObject({revision:z.number().int(),surfaceId:z.string(),updates,mutationId:z.string(),source:z.literal('press')}).optional(),
 input:z.strictObject({text:z.string(),page:z.string().optional(),press:z.strictObject({label:z.string(),action:z.string(),button:z.string(),context:z.record(z.string(),z.unknown())}).optional()}).optional(),
});
export type Turn=z.infer<typeof turnSchema>;
type TurnPages=Pick<PagesState,'snapshot'|'versions'>;

/** The page changes a turn makes, in their one order (version back, values, its page on stage), decided together: any refusal
 *  is thrown, in the words shown, and refuses all. */
export function turnCommits(pages:TurnPages,{bringBack,values,input}:Turn):Commit[]{
 const page=input?.page,commits:Commit[]=[];let now=pages;
 // Only the bring-back reads versions.
 const change=(what:Parameters<typeof decide>[1])=>{const {commit,next}=decide(now,what);commits.push(commit);now={snapshot:next,versions:[]};};
 if(bringBack)change({restore:bringBack});
 if(values)change(values);
 // Kept as the stage even when it is in view only for being the newest page, so it stays in view when a newer one is drawn.
 if(page!==undefined&&now.snapshot?.layout?.focus!==page)change({stage:page});
 return commits;
}

/** A turn the host took. `over`: it ended (answered, failed or stopped), or it will not start. */
interface Taken { over():boolean }
/** The host of one or more surfaces. */
export interface TurnHost {
 /** `drawing`: a page Exo has not finished is shown. */
 now(surface:string):{pages:TurnPages;exo:'ready'|'working'|'drawing'};
 /** Keeps all of the turn's page changes (turnCommits) or none, then starts Exo on its input, if any. `busy`: Exo is at work,
  *  nothing was kept and nothing started; never for an input that names no page. A rejection carries the reason the person is told. */
 start(surface:string,turn:Turn):Promise<Taken|'busy'>;
}
/** A press: `action`, as the page's renderer sends it, from the pages at `revision`, or `from` an earlier version with the
 *  person's edits (`revision` is then not read). */
interface Press {id:string;revision:number;action:unknown;from?:Pick<CanvasRestore,'surfaceId'|'revision'|'updates'>|undefined}
/** Each act is accepted, or refused with its reason. The same press delivered again gets its first answer, unless that was a
 *  refusal: then it may be made again. Another press on the surface is refused until the turn of the one before is over. */
export interface PersonsTurn {
 send(surface:string,act:{id:string;text:string;page?:string|undefined}):Promise<void>;
 press(surface:string,act:Press):Promise<void>;
 /** With no message: Exo is not started. The host alone says whether Exo is at work. */
 bringBack(surface:string,act:CanvasRestore):Promise<void>;
}

const BUSY='Idle Exo with pages required',ANSWERS=100;

export function personsTurn(host:TurnHost):PersonsTurn{
 // This process's memory only: presses taken, by id, and each surface's last one.
 const answers=new Map<string,Promise<void>>(),pressed=new Map<string,Taken>();
 const takePress=async(surface:string,{id,revision,action,from}:Press)=>{
  const {pages,exo}=host.now(surface);
  if(exo==='working'||!pages.snapshot)throw Error(BUSY);
  if(exo==='drawing')throw Error('Provisional UI cannot submit actions');
  if(from&&!versionAt(pages.versions,from.surfaceId,from.revision))throw Error('Unknown bring-back version');
  // The press is read on the pages as the person sees them: with the earlier version back, when it is on one.
  const bringBack=from&&{...from,mutationId:randomUUID()},seen=bringBack?decide(pages,{restore:bringBack}).next:pages.snapshot;
  const a=validateAction(seen,from?seen.revision:revision,action),changed=boundUpdates(seen,a);
  const turn:Turn={id,...(bringBack?{bringBack}:{}),...(changed.length?{values:{revision:seen.revision,surfaceId:a.surfaceId,updates:changed,mutationId:randomUUID(),source:'press'}}:{}),
   input:{text:describePress(seen,a),page:a.surfaceId,press:{label:pressedLabel(seen,a),action:a.name,button:a.sourceComponentId,context:a.context}}};
  turnCommits(pages,turn);
  if(pressed.get(surface)?.over()===false)throw Error('Page action already pending or stale');
  pressed.set(surface,{over:()=>false});
  try{const taken=await host.start(surface,turn);if(taken==='busy')throw Error(BUSY);pressed.set(surface,taken);}
  catch(e){pressed.delete(surface);throw e;}
 };
 return {
  async send(surface,{id,text,page}){
   if(page!==undefined){
    const turn={id,input:{text,page}},{pages,exo}=host.now(surface);
    if(exo==='ready')turnCommits(pages,turn);
    if(await host.start(surface,turn)!=='busy')return;
   }
   // No page, or Exo is at work: the message goes alone, and its turn is read by the page on stage.
   await host.start(surface,{id,input:{text}});
  },
  async press(surface,act){
   const known=answers.get(act.id);if(known)return known;
   const answer=takePress(surface,act);answers.set(act.id,answer);
   for(const id of answers.keys()){if(answers.size<=ANSWERS)break;answers.delete(id);}
   try{await answer;}catch(e){answers.delete(act.id);throw e;}
  },
  async bringBack(surface,act){if(await host.start(surface,{id:act.mutationId,bringBack:act})==='busy')throw Error(BUSY);},
 };
}
