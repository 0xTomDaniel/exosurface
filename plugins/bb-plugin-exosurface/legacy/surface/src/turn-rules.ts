// Turn rules (#383): what holds while Exo works on the pages, whatever runs Exo. Answers with decisions and calls nothing in
// the runtime: the host passes on what Exo does and carries each answer out. Knows Pages, no agent runtime and no host.
import type {Commit,Pages} from './pages.ts';
import {changeMessages} from './snapshot-format.ts';
import {SnapshotStream,StreamFrames} from './stream-frames.ts';
import {applyDelta,SURFACE_UPDATE_TOOL,UPDATE,type Delta} from './workspace.ts';

/** Page messages that draw what Exo has written so far on the pages at `baseRevision`. Shown only, never kept. */
export type Drawing=Pick<Delta,'baseRevision'|'messages'>;
/** Whether Exo's ending stands (`missed`: its words show as a last resort, after this many send-backs) or goes back to Exo
 *  with `say`. */
type Ending={stands:true;missed?:number}|{stands:false;because:'words-only'|'page-changed';say:string};
export interface TurnRules {
 /** Exo is still writing a tool call, `part` its next piece: what can be drawn so far, or null when there is nothing new to
  *  draw and the last drawing stays. Only page calls are drawn, at most four of them until drawn(). */
 drawing(call:{id:string;tool:string},part:string):Drawing|null;
 /** No page call is being written any more. */
 drawn():void;
 /** The host has kept Exo's page change: Pages takes it in, and the activity counts as having changed a page when it drew or
  *  edited one. Throws as Pages.recorded does. */
 saved(commit:Commit):void;
 /** Exo would end the activity with these words. Each ending sent back counts, so ask once per ending. */
 ending(words:string):Ending;
 /** The activity is over, its continuations included; the next one starts fresh. */
 settled():void;
}

const MAX_CALLS=4,REFUSALS=2;
const REFUSAL='Your words were not shown: the person sees only the page. Answer through update_exosurface, or end with no words if nothing needs showing.';
// The second look at a changed page's closing words (E11, #315 option A): sent once, on facts alone (no judge of the words).
const REMARK='You changed the page and ended with words, which show under the page title as your remark. If the page already says them, end now with no words. Otherwise end with only what the page cannot show.';

export function openTurnRules(pages:Pages):TurnRules{
 const calls=new Map<string,StreamFrames|SnapshotStream>();
 // This activity's endings sent back for words alone, whether it changed a page, and whether that page's words went back.
 let refusals=0,pageChanged=false,remarked=false;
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
  saved(commit){
   // First: a change the host kept counts even when Pages then refuses it.
   if(commit.source==='agent'&&commit.cards?.length)pageChanged=true;
   pages.recorded(commit);
  },
  // Exo answers through the page (spec pages-and-activity E11); what still stands after a changed page is its remark (E8).
  ending(words){
   if(!words.trim())return {stands:true};
   if(pageChanged){if(remarked)return {stands:true};remarked=true;return {stands:false,because:'page-changed',say:REMARK};}
   if(refusals<REFUSALS){refusals++;return {stands:false,because:'words-only',say:REFUSAL};}
   return {stands:true,missed:refusals};
  },
  settled(){refusals=0;pageChanged=false;remarked=false;},
 };
}
