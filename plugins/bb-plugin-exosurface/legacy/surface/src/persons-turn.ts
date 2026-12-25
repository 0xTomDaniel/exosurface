// The person's turn (#382): a message the person sends goes in as one step with the page it came from. This module decides
// what goes in, in which order, and what is refused; a host takes the whole turn as one. It knows no host: BB's is
// legacy/primary/src/turn-host.ts.
import {z} from 'zod';
import {decide,type Commit,type PagesState} from './pages.ts';

/** What a person's act keeps and starts, plain data: it crosses to the process that keeps the pages. `id`: the same act
 *  delivered again carries the same id. `input`: Exo's input and the page it came from. */
export const turnSchema=z.strictObject({id:z.string(),input:z.strictObject({text:z.string(),page:z.string().optional()})});
export type Turn=z.infer<typeof turnSchema>;
type TurnPages=Pick<PagesState,'snapshot'|'versions'>;

/** The page changes a turn makes, decided together: any refusal is thrown, in the words shown, and refuses all. */
export function turnCommits(pages:TurnPages,{input:{page}}:Turn):Commit[]{
 // Kept as the stage even when it is in view only for being the newest page, so it stays in view when a newer one is drawn.
 return page===undefined||pages.snapshot?.layout?.focus===page?[]:[decide(pages,{stage:page}).commit];
}

/** The host of one or more surfaces. */
export interface TurnHost {
 now(surface:string):{pages:TurnPages;exo:'ready'|'working'};
 /** Keeps all of the turn's page changes (turnCommits) or none, then starts Exo. `busy`: Exo is at work, nothing was kept and
  *  nothing started; never for a turn that names no page. A rejection carries the reason the person is told. */
 start(surface:string,turn:Turn):Promise<'started'|'busy'>;
}
/** Each act is accepted, or refused with its reason. */
export interface PersonsTurn {send(surface:string,act:{id:string;text:string;page?:string|undefined}):Promise<void>}

export function personsTurn(host:TurnHost):PersonsTurn{
 return {
  async send(surface,{id,text,page}){
   if(page!==undefined){
    const turn={id,input:{text,page}},{pages,exo}=host.now(surface);
    if(exo==='ready')turnCommits(pages,turn);
    if(await host.start(surface,turn)==='started')return;
   }
   // No page, or Exo is at work: the message goes alone, and its turn is read by the page on stage.
   await host.start(surface,{id,input:{text}});
  },
 };
}
