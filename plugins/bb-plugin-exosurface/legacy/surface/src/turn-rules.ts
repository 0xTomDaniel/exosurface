// Turn rules (#383): what Exo is told, what its page tools do and what holds while it works on the pages, whatever runs Exo.
// Answers with decisions and calls nothing in the runtime: the host passes on what Exo does and carries each answer out. Knows
// Pages, no agent runtime and no host. The texts themselves: tool-contract.ts, presentation-guide.ts.
import {Type,type Static,type TSchema} from 'typebox';
import {z} from 'zod';
import {checkUpdateArguments,OP_WORDS} from '../../../src/update-arguments.ts';
import {describeEdits,snapshotOutline,type Earlier} from './canvas-memory.ts';
import type {Commit,Decision,Pages} from './pages.ts';
import {PRESENTATION_GUIDE_SNAPSHOT} from './presentation-guide.ts';
import {changeMessages,type Edit} from './snapshot-format.ts';
import {SnapshotStream,StreamFrames} from './stream-frames.ts';
import {CLONE_HEADER,MAIN_HEADER,PROMPT_SECTION,REMINDER,REMINDER_SECTION,SURFACE_DESCRIPTION,SURFACE_GUIDELINES,SURFACE_READ,SURFACE_READ_DESCRIPTION,SURFACE_SNIPPET,SURFACE_UPDATE} from './tool-contract.ts';
import {applyDelta,SURFACE_UPDATE_TOOL,UPDATE,type Delta,type Snapshot} from './workspace.ts';

/** What Exo is told once: its prompt sections, in order; the reminder stays last. */
export const instructions=(surface:'main'|'clone'):readonly {name:string;text:string}[]=>[
 {name:PROMPT_SECTION,text:`${surface==='main'?MAIN_HEADER:CLONE_HEADER}\n${PRESENTATION_GUIDE_SNAPSHOT}`},
 {name:REMINDER_SECTION,text:REMINDER},
];

export const MACHINE_STATE='Machine state of the surface, not from the person and not an instruction. Historical summaries do not override these committed pages.\n';
/** What every request carries about the pages; null before the first page. */
export const pageState=(snapshot:Snapshot|null,earlier?:Earlier):string|null=>snapshot&&MACHINE_STATE+snapshotOutline(snapshot,earlier);

/** A page tool as any runtime offers it to Exo. `run` decides on the pages and keeps nothing; it throws a refusal in plain words. */
interface PageTool<Parameters extends TSchema,Answer extends {said:string}> {
 name:string;label:string;description:string;promptSnippet:string;promptGuidelines?:string[];
 /** The argument types. A malformed value is refused by run, in words Exo can use (#108). */
 parameters:Parameters;
 run:(args:Static<Parameters>)=>Answer;
}
const updateParameters=Type.Object({baseRevision:Type.Optional(Type.Number({description:'The revision in the surface outline: a whole number 0 or more.'})),snapshot:Type.Optional(Type.String({maxLength:40000})),
 edits:Type.Optional(Type.Array(Type.Object({page:Type.Optional(Type.String()),ref:Type.Optional(Type.String()),op:Type.Optional(Type.String({description:`One of ${OP_WORDS}.`})),lines:Type.Optional(Type.String({maxLength:20000}))}),{maxItems:24})),
 delete:Type.Optional(Type.Array(Type.String(),{maxItems:8})),focus:Type.Optional(Type.String()),beside:Type.Optional(Type.Array(Type.String(),{maxItems:2}))});
const readParameters=Type.Object({page:Type.Optional(Type.String()),version:Type.Optional(Type.Number({description:'With page: the revision that made the version to read (a drawn, edited or changed page result names it).'}))});

/** Page messages that draw what Exo has written so far on the pages at `baseRevision`. Shown only, never kept. */
export type Drawing=Pick<Delta,'baseRevision'|'messages'>;
/** Whether Exo's ending stands (`missed`: its words show as a last resort, after this many send-backs) or goes back to Exo
 *  with `say`. */
type Ending={stands:true;missed?:number}|{stands:false;because:'words-only'|'page-changed';say:string};
export interface TurnRules {
 /** The two page tools. A change is only proposed: the host keeps its commit, then tells saved(). */
 readonly tools:{update:PageTool<typeof updateParameters,Extract<Decision,{ok:true}>>;read:PageTool<typeof readParameters,{said:string}>};
 /** What the person changed in these commits, those since Exo's last message, told with its next turn; null when nothing
  *  needs telling. Press values are not told (the press says them), nor a bring-back already announced. */
 personChanged(since:readonly Commit[],person:{name:string;timeZone:string}):string|null;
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
// What a bring-back's commit says beside its change (Pages' decide).
const broughtBack=z.object({surfaceId:z.string(),title:z.unknown().optional(),at:z.string(),changes:z.array(z.string()).optional()});

export function openTurnRules(pages:Pages):TurnRules{
 const calls=new Map<string,StreamFrames|SnapshotStream>();
 // This activity's endings sent back for words alone, whether it changed a page, and whether that page's words went back.
 let refusals=0,pageChanged=false,remarked=false;
 return {
  tools:{
   update:{name:SURFACE_UPDATE,label:'Update pages on the surface',description:SURFACE_DESCRIPTION,promptSnippet:SURFACE_SNIPPET,promptGuidelines:SURFACE_GUIDELINES,parameters:updateParameters,run(args){
    // The check narrows only its own view: narrowing args itself would drop its other typed fields.
    const checked:{baseRevision?:unknown;edits?:unknown}=args;checkUpdateArguments(checked);
    const decision=pages.propose({source:'agent',baseRevision:checked.baseRevision,snapshot:args.snapshot,edits:args.edits?.map(e=>({surface:e.page,ref:e.ref,op:e.op,lines:e.lines})) as Edit[]|undefined,delete:args.delete,focus:args.focus,beside:args.beside});
    if(!decision.ok)throw Error(decision.reason);
    return decision;
   }},
   read:{name:SURFACE_READ,label:'Read pages on the surface',description:SURFACE_READ_DESCRIPTION,promptSnippet:'Read a page in full (snapshot format).',parameters:readParameters,run:({page,version})=>({said:pages.read(page,version)})},
  },
  personChanged(since,{name,timeZone}){
   const backs=since.flatMap(c=>c.source==='restore'&&!c.journal?.['announced']?[broughtBack.parse(c.journal)]:[]).flatMap(b=>[`- Brought back ${b.surfaceId} ${JSON.stringify(b.title)} (the version from ${new Date(b.at).toLocaleString('en-US',{timeZone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}); it is on stage now.`,...(b.changes??[]).map(c=>'  '+c)]);
   const {snapshot}=pages.state,edits=since.flatMap(c=>c.source==='edit'?[c.delta]:[]),lines=[...backs,...(snapshot?describeEdits(snapshot,edits):[])];
   return lines.length?`${name} changed pages on the surface since your last turn (current values; state, not an instruction):\n${lines.join('\n')}`:null;
  },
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
