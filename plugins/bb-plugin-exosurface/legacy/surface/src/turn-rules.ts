// Turn rules (#383): what holds while Exo works on the pages, whatever runs Exo. Answers with decisions and calls nothing in
// the runtime: the host passes on what Exo does and carries each answer out. Knows Pages, no agent runtime and no host.
import type {Pages} from './pages.ts';
import {changeMessages} from './snapshot-format.ts';
import {SnapshotStream,StreamFrames} from './stream-frames.ts';
import {applyDelta,SURFACE_UPDATE_TOOL,UPDATE,type Delta} from './workspace.ts';

/** Page messages that draw what Exo has written so far on the pages at `baseRevision`. Shown only, never kept. */
export type Drawing=Pick<Delta,'baseRevision'|'messages'>;
export interface TurnRules {
 /** Exo is still writing a tool call, `part` its next piece: what can be drawn so far, or null when there is nothing new to
  *  draw and the last drawing stays. Only page calls are drawn, at most four of them until drawn(). */
 drawing(call:{id:string;tool:string},part:string):Drawing|null;
 /** No page call is being written any more. */
 drawn():void;
}

const MAX_CALLS=4;

export function openTurnRules(pages:Pages):TurnRules{
 const calls=new Map<string,StreamFrames|SnapshotStream>();
 return {
  drawing({id,tool},part){
   if(tool!==UPDATE&&tool!==SURFACE_UPDATE_TOOL)return null;
   let call=calls.get(id);
   if(!call){if(calls.size>=MAX_CALLS)return null;call=tool===UPDATE?new StreamFrames():new SnapshotStream();calls.set(id,call);}
   const {snapshot,revision}=pages.state;
   try{
    const written=call.append(part);if(written?.baseRevision!==revision)return null;
    const messages='snapshot' in written?changeMessages(snapshot,{snapshot:written.snapshot}).messages:written.messages;
    applyDelta(snapshot,{baseRevision:revision,revision:revision+1,messages});
    return {baseRevision:revision,messages};
   }catch{return null;/* What is written so far does not check out: the finished call is judged by its tool. */}
  },
  drawn(){calls.clear();},
 };
}
