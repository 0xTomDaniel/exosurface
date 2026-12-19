import {planData,planRestore} from './canvas-input.ts';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {appendFileSync,mkdirSync,rmSync} from 'node:fs';
import type {CustomEntry,ExtensionAPI,ExtensionContext,SessionEntry} from '@earendil-works/pi-coding-agent';
import {z} from 'zod';
import {Type} from 'typebox';
import {HOME,save,MAIN_MODE,assertDeployment} from './state.ts';
import {cloneTools,requirePresentationExperiment,restoredObserverMode} from './generation-policy.ts';
import {PUBLICATION,UPDATE,RESET,moduleIds,validateSnapshot,applyDelta,prop,type Snapshot,type Delta} from './workspace.ts';
import {StreamFrames,SnapshotStream} from './stream-frames.ts';
import {admit} from './page-admission.ts';
import {changeMessages,surfaceSnapshot,readVersion,type Edit} from './snapshot-format.ts';
import {describeEdits} from './canvas-memory.ts';
import {versionsOf,replayHistory,archived,versionAt,versionSnapshot,retirement,type Version} from './canvas-history.ts';
import {writeFileSync,renameSync} from 'node:fs';
import {PRESENTATION_GUIDE_SNAPSHOT} from './presentation-guide.ts';
import {reduceCanvas,foldCanvas} from './canvas-doc.ts';
import {PROMPT_SECTION,REMINDER_SECTION,REMINDER,PRESENTATION_HEADER,UPDATE_DESCRIPTION,UPDATE_SNIPPET,UPDATE_GUIDELINES,READ_DESCRIPTION,SURFACE_UPDATE,SURFACE_READ,SURFACE_SNIPPET,SURFACE_DESCRIPTION,SURFACE_GUIDELINES,SURFACE_READ_DESCRIPTION} from './tool-contract.ts';
import {OFFER,OFFER_ENTRY,COMMIT,RUN,validateOffer,recoverOffer,type Offer} from '../composition/contract.ts';
import {offerParameters} from '../composition/tool-schema.ts';
import {OBS_MODE,nextObserver,observerSurface,type ObserverMode} from '../observer/mode.ts';
import {OBS_RUN,type Route,type ObserverStatus} from '../observer/stream.ts';
import {DocumentObserverTurn as ObserverTurn} from '../observer/document-turn.ts';
import {checkUpdateArguments,OP_WORDS} from '../../../src/update-arguments.ts';
import {PRESS_ENTRY,type PressEntry} from './press-line.ts';
import type {CanvasData,CanvasRestore} from './canvas-client.ts';
// The Pi session branch and command arguments, read through typed shapes. A message entry's message, or none.
const messageOf=(e:SessionEntry|undefined)=>e&&'message' in e?e.message:undefined;
const route=z.enum(['sidecar','direct']),ms=z.number().nullable();
// Type guards over schemas that check each field of the type; the value passes on as given (identity, every key).
// An observer status as this extension writes it in OBS_RUN entries (ObserverTurn.status).
const statusShape=z.object({id:z.string(),route,surfaceId:z.string(),phase:z.string(),sourceChars:z.number(),firstTextMs:ms,sourceEndMs:ms,firstPreviewMs:ms,firstPreviewSourceChars:ms,elapsedMs:z.number(),error:z.string().optional()});const isStatus=(v:unknown):v is ObserverStatus=>statusShape.safeParse(v).success;
const statusOf=(v:unknown)=>{if(v===undefined||v===null)return null;if(!isStatus(v))throw Error('Invalid observer status entry');return v;};
const observerModeShape=z.object({id:z.string(),route,surfaceId:z.string()});const isObserverMode=(v:unknown):v is ObserverMode=>observerModeShape.safeParse(v).success;
const update=z.object({path:z.string(),value:z.unknown().optional()});
const canvasDataShape=z.object({revision:z.number(),surfaceId:z.string(),updates:z.array(update),mutationId:z.string(),source:z.enum(['edit','press']),keep:z.literal(true).optional()});const isCanvasData=(v:unknown):v is CanvasData=>canvasDataShape.safeParse(v).success;
const canvasRestoreShape=z.object({surfaceId:z.string(),revision:z.number().int(),updates:z.array(update).max(16),mutationId:z.string().regex(/^[0-9a-f-]{36}$/),announced:z.boolean().optional()});const isCanvasRestore=(v:unknown):v is CanvasRestore=>canvasRestoreShape.safeParse(v).success;
const replayArgs=z.object({runId:z.string(),baseRevision:z.number(),sourceEntryId:z.string(),sourceSha256:z.string()});
const armArgs=z.object({runId:z.string(),route:z.enum(['sidecar','direct','off']),baseRevision:z.number()});
// COMMIT entries' data as the person's edits and bring-backs write it.
const editDelta=z.object({messages:z.array(z.unknown())});
const restoreCommit=z.object({surfaceId:z.string(),title:z.unknown().optional(),at:z.string(),changes:z.array(z.string()).optional()});
// The page tool's result details the version history reads.
const agentDetails=z.object({cards:z.array(z.object({surface:z.string(),action:z.enum(['drew','edited','changed','brought back','retired','withdrawn'])})).optional(),retired:z.array(z.string()).optional()});
// A validator's error: its issues, as the page tool reports them.
const validationFailure=z.object({issues:z.array(z.object({path:z.array(z.unknown()),message:z.string()}))});
/** One A2UI message's operation body, read as `(m.createSurface??m.updateComponents??m.updateDataModel??m.deleteSurface)`. */
const operation=(m:unknown)=>prop(m,'createSurface')??prop(m,'updateComponents')??prop(m,'updateDataModel')??prop(m,'deleteSurface');
const REPLY_REFUSED='exosurface-reply-refused',REPLY_MISS='exosurface-reply-miss',REFUSALS=2;
const REFUSAL='Your words were not shown: the person sees only the page. Answer through update_exosurface, or end with no words if nothing needs showing.';
// The second look at a changed page's closing words (E11, #315 option A): sent once, on facts alone (no judge of the words).
const REMARK_RETURNED='exosurface-remark-returned';
const REMARK='You changed the page and ended with words, which show under the page title as your remark. If the page already says them, end now with no words. Otherwise end with only what the page cannot show.';
export const OMITTED='Legacy: layout JSON kept out of conversation history; this call was applied.';
export default function workspace(pi:ExtensionAPI){
 assertDeployment();
 const LEGACY=[UPDATE,'read_workspace',PUBLICATION,OFFER];
 const register:typeof pi.registerTool=(t)=>{if(MAIN_MODE&&LEGACY.includes(t.name))return;pi.registerTool(t);};
 let current:Snapshot|null=null,epoch=randomUUID(),updates:Delta[]=[],versions:Version[]=[];
 // Every surface version, derived from the native session; read by the BB server for chat cards and rewinds.
 const historyFile=join(HOME,'workspace','history.jsonl');
 const writeHistory=()=>{mkdirSync(join(HOME,'workspace'),{recursive:true,mode:0o700});writeFileSync(historyFile+'.tmp',versions.map(v=>JSON.stringify(v)).join('\n')+(versions.length?'\n':''),{mode:0o600});renameSync(historyFile+'.tmp',historyFile);};
 const remember=(vs:Version[])=>{if(!vs.length)return;versions.push(...vs);appendFileSync(historyFile,vs.map(v=>JSON.stringify(v)).join('\n')+'\n',{mode:0o600});};
 const live=()=>current?moduleIds(current):[];
 const fromHistory=(sid:string)=>{const v=archived(versions,live()).find(x=>x.surface===sid);return v?versionSnapshot(v):null;};
 let offer:Offer|null=null,lastRun:unknown=null;
 let observerArm:{id:string;route:Route;surfaceId:string}|null=null,observerTurn:ObserverTurn|null=null,observerStatus:ObserverStatus|null=null,observerId:string|null=null;
 const cancelObserver=()=>{observerId=null;observerArm=null;observerTurn?.cancel();observerTurn=null;};
 const previewFile=join(HOME,'workspace','preview.json'),streams=new Map<string,StreamFrames|SnapshotStream>();
 const clearPreview=()=>{rmSync(previewFile,{force:true});streams.clear();};
 const materialize=(ctx:ExtensionContext)=>{save(join(HOME,'workspace','latest.json'),{sessionId:ctx.sessionManager.getSessionId(),epoch,workspace:current,earlier:(()=>{const a=archived(versions,live());return {count:a.length,recent:a.slice(0,8).map(v=>({surface:v.surface,title:v.title}))};})(),updates,presentation:{mode:'direct',activeTools:pi.getActiveTools()},observer:observerStatus?{...observerStatus,armed:!!observerArm,running:!!observerTurn}:null,composition:{configured:!!offer,surfaceId:offer?.surfaceId??null,candidateCount:offer?.candidates.length??0,running:false,lastRun}});};
 const restore=(ctx:ExtensionContext)=>{cancelObserver();observerStatus=null;{const h=replayHistory(ctx.sessionManager.getBranch());current=h.current;versions=h.versions;writeHistory();}offer=null;lastRun=null;for(const e of ctx.sessionManager.getBranch()){const m=messageOf(e);if(m?.role==='toolResult'&&m.toolName===OFFER&&!m.isError)offer=validateOffer(prop(m.details,'offer'));if(e.type==='custom'&&e.customType===OFFER_ENTRY)offer=validateOffer(prop(e.data,'offer'));if(e.type==='custom'&&e.customType===RUN)lastRun=prop(e.data,'summary');if(e.type==='custom'&&e.customType===OBS_MODE){const mode=prop(e.data,'mode');observerArm=restoredObserverMode(isObserverMode(mode)?mode:null);}if(e.type==='custom'&&e.customType===OBS_RUN){observerStatus=statusOf(prop(e.data,'status'));if(observerStatus&&!['Complete','Disarmed','Live UI enabled — chat normally'].includes(observerStatus.phase)&&!observerStatus.phase.startsWith('Failed'))observerStatus={...observerStatus,phase:'Interrupted — explicitly rearm to continue'};}}epoch=randomUUID();updates=[];clearPreview();materialize(ctx);};
 // Clone: only the page tools plus OptChat's read-only memory tools. Main: Exo keeps every tool exactly as it is; this
 // extension only adds the page tools (registering a tool activates it) and never registers the legacy A2UI-era tools,
 // which exist only to replay the clone's older history.
 const allowed=()=>cloneTools(pi.getAllTools().map(t=>t.name));
 const tools=()=>{if(!MAIN_MODE)pi.setActiveTools(allowed());};
 pi.on('session_start',(_e,ctx)=>{restore(ctx);tools();materialize(ctx);});
 pi.on('session_tree',(_e,ctx)=>{restore(ctx);});
 pi.on('session_shutdown',()=>{cancelObserver();clearPreview();});
 pi.registerCommand('workspace-observer-replay',{description:'Archived experiment: recompose exact paid native assistant source',handler:async(args,ctx)=>{requirePresentationExperiment();
  if(!ctx.isIdle()||observerTurn)throw Error('Idle clone required');const parsed=replayArgs.safeParse(JSON.parse(args)),branch=ctx.sessionManager.getBranch();
  if(!parsed.success)throw Error('Invalid/stale/already attempted exact-source replay');const r=parsed.data;
  if(!/^[0-9a-f-]{36}$/.test(r.runId)||!Number.isInteger(r.baseRevision)||r.baseRevision!==(current?.revision??0)||!/^\w{1,80}$/.test(r.sourceEntryId)||!/^[0-9a-f]{64}$/.test(r.sourceSha256)||branch.some(e=>e.type==='custom'&&e.customType===OBS_RUN&&prop(prop(e.data,'status'),'id')===r.runId))throw Error('Invalid/stale/already attempted exact-source replay');
  const message=messageOf(branch.find(e=>e.id===r.sourceEntryId));if(message?.role!=='assistant'||message.stopReason!=='stop')throw Error('Completed paid native assistant source required');
  const source=message.content.flatMap(c=>c.type==='text'?[c.text]:[]).join('');if(createHash('sha256').update(source).digest('hex')!==r.sourceSha256)throw Error('Exact native source hash mismatch');
  const base=current,generation=epoch,surfaceId=observerSurface(current,observerArm?.surfaceId??offer?.surfaceId??'sightline_lab');observerId=r.runId;
  const turn=new ObserverTurn({id:r.runId,route:'sidecar',surfaceId,base,signal:AbortSignal.timeout(45000),fresh:()=>observerId===r.runId&&epoch===generation&&current===base,preview:messages=>{save(previewFile,{sessionId:ctx.sessionManager.getSessionId(),epoch,toolCallId:r.runId,baseRevision:r.baseRevision,messages});},update:s=>{observerStatus=s;materialize(ctx);}});observerTurn=turn;pi.appendEntry(OBS_RUN,{status:turn.status,sourceEntryId:r.sourceEntryId,sourceReplay:true});materialize(ctx);
  try{turn.append(source,true);turn.sourceComplete();const result=await turn.finish('completed');if(result.delta){if(!turn.input.fresh())throw Error('Stale replay admission');const {delta:admitted,next}=admit(current,result.delta);result.delta=admitted;pi.appendEntry(COMMIT,{runId:r.runId,source:'lossless-document-replay',sourceEntryId:r.sourceEntryId,sourceSha256:r.sourceSha256,delta:result.delta});current=next;updates.push(result.delta);while(updates.length>128||JSON.stringify(updates).length>512*1024)updates.shift();}observerStatus=result.status;pi.appendEntry(OBS_RUN,{...result,sourceEntryId:r.sourceEntryId,sourceReplay:true});}
  finally{observerTurn=null;observerId=null;clearPreview();materialize(ctx);}
 }});
 pi.registerCommand('workspace-observer-cancel',{description:'Cancel only the exact observer run; no queue clearing',handler:async(args)=>{const id:unknown=JSON.parse(args),turn=observerTurn;if(!turn||turn.status.id!==id)throw Error('Observer run changed');turn.cancel();}});
 pi.registerCommand('workspace-observer',{description:'Select continuous clone-local live UI route for ordinary chat, or turn it off',handler:async(args,ctx)=>{
  if(!ctx.isIdle()||observerTurn)throw Error('Idle clone required');const parsed=armArgs.safeParse(JSON.parse(args));
  if(!parsed.success)throw Error('Invalid/stale observer arm');const r=parsed.data;
  if(!/^[0-9a-f-]{36}$/.test(r.runId)||r.baseRevision!==(current?.revision??0))throw Error('Invalid/stale observer arm');
  if(r.route!=='off')requirePresentationExperiment();
  const surfaceId=observerSurface(current,offer?.surfaceId??'sightline_lab');observerArm=r.route==='off'?null:{id:r.runId,route:r.route,surfaceId};
  observerStatus={id:r.runId,route:r.route==='off'?'sidecar':r.route,surfaceId,phase:r.route==='off'?'Disarmed':'Live UI enabled — chat normally',sourceChars:0,firstTextMs:null,sourceEndMs:null,firstPreviewMs:null,firstPreviewSourceChars:null,elapsedMs:0};
  pi.appendEntry(OBS_MODE,{mode:observerArm});pi.appendEntry(OBS_RUN,{status:observerStatus});materialize(ctx);ctx.ui.notify(r.route==='off'?'Live UI off.':`Live UI ${r.route} enabled for ordinary chat. No prefix or rearming needed.`,'info');
 }});
 pi.on('agent_before_settle',async(e)=>{
  if(!observerTurn||e.continue)return;const turn=observerTurn,result=await turn.finish(e.outcome);if(observerTurn!==turn)return;if(result.delta&&!turn.input.fresh()){result.delta=undefined;result.status.phase='Failed — prior UI retained';result.status.error='Stale final observer admission';}const entries=[...e.entries];
  if(result.delta){result.delta=admit(current,result.delta).delta;entries.push({type:'custom',customType:COMMIT,data:{runId:turn.status.id,source:'generic-observer',delta:result.delta}});}
  entries.push({type:'custom',customType:OBS_RUN,data:result});return{entries};
 });
 // Exo answers through the page (spec pages-and-activity E11): an activity that would end with words and no page drawn or
 // edited goes back to Exo, at most REFUSALS times; the next such ending shows as a last resort, recorded as a miss. Code
 // only: a successful update_exosurface with cards counts as a page change, nothing else does. An activity that changed a
 // page and would end with words goes back once (remarked); whatever it then ends with shows as Exo's remark (E8).
 let refusals=0,pageChanged=false,remarked=false;
 // Reset once the activity has settled: a continuation starts another agent run (agent_start) inside the same activity.
 pi.on('agent_settled',()=>{refusals=0;pageChanged=false;remarked=false;});
 pi.on('message_end',e=>{const m=e.message;if(m.role==='toolResult'&&m.toolName===SURFACE_UPDATE&&!m.isError&&((m.details as {cards?:unknown[]}|undefined)?.cards?.length??0)>0)pageChanged=true;});
 pi.on('agent_before_settle',e=>{
  const last=e.context.contextMessages.at(-1);
  const words=last?.role==='assistant'?last.content.filter(c=>c.type==='text').map(c=>c.text).join('').trim():'';
  if(e.outcome!=='completed'||e.continue||!words)return;
  if(pageChanged){if(remarked)return;remarked=true;pi.sendMessage({customType:REMARK_RETURNED,content:REMARK,display:false},{deliverAs:'followUp'});return{continue:true};}
  // The send-back goes as a message Pi announces (message_start/message_end), not as a boundary custom_message draft: a
  // draft is journaled and projected but never announced, so a context builder that records the run from message events
  // (OptChat) leaves it out and the continuation ends with Exo's own words, which Anthropic refuses as prefill (#305).
  if(refusals<REFUSALS){refusals++;pi.sendMessage({customType:REPLY_REFUSED,content:REFUSAL,display:false},{deliverAs:'followUp'});return{continue:true};}
  return{entries:[...e.entries,{type:'custom',customType:REPLY_MISS,data:{refusals}}]};
 });
 pi.on('agent_settled',(_e,ctx)=>{
  if(!observerTurn)return;current=foldCanvas(ctx.sessionManager.getBranch());const last=ctx.sessionManager.getBranch().filter(e=>e.type==='custom'&&e.customType===OBS_RUN).at(-1);observerStatus=statusOf(prop(prop(last,'data'),'status'))??observerStatus;if(observerStatus&&observerStatus.phase!=='Complete'&&!observerStatus.phase.startsWith('Failed'))observerStatus={...observerStatus,phase:'Failed — interrupted before final admission',error:'Opus stopped before the final observer boundary; no observer commit.'};observerTurn=null;observerId=null;updates=[];clearPreview();materialize(ctx);
 });
 pi.registerCommand('workspace-recover-offer',{description:'Archived experiment: recover exact paid candidate serialization',handler:async(args,ctx)=>{requirePresentationExperiment();
  if(!ctx.isIdle())throw Error('Idle clone required');const toolCallId=z.string().parse(JSON.parse(args)),recovered=recoverOffer(ctx.sessionManager.getBranch(),toolCallId);
  pi.appendEntry(OFFER_ENTRY,{offer:recovered,source:{toolCallId,recovery:'Parse only slots/data JSON-string fields from the failed native call; original paid records unchanged'}});offer=recovered;materialize(ctx);ctx.ui.notify('Recovered paid candidate contract; original failed tool evidence retained.','info');
 }});
 pi.registerCommand('workspace-compose',{description:'Archived experiment: native candidate composition',handler:async()=>{requirePresentationExperiment();}});
 register({name:OFFER,label:'Offer atomic composition vocabulary',executionMode:'sequential',description:'Configure a synthetic, conversation-specific candidate vocabulary for the optional native Jev/Haiku composition lane. This is NOT a menu of prebuilt modules. Params: surfaceId,purpose,candidates:[{id,description,root:boolean,resource?:string,element:{type,props}}],slots:{slot:{brief,fallback}},data:{stringLeaf:string},required:[semantic keys]. Every props object has a unique stable key. Column/Row props:{key}; Text:{key,slot,variant:h1/h2/h3/body/caption}; TextField:{key,label,path:/knownStringLeaf}; Button:{key,label,event,context:{key:literal or {path:/knownStringLeaf}}}; Divider:{key}. Only Row/Column may root; competing roots share a resource. Atomic candidates only, no children/executable JS. Copy changes only declared Text slots. Required semantic keys enforce necessary information and controls. 3–16 candidates,12 slots,16KB. Do not alter existing agenda modules; choose a new synthetic surface if capacity permits.',parameters:offerParameters,execute:async(_id,args)=>{
  const next=validateOffer(args);return {content:[{type:'text',text:`Configured ${String(next.candidates.length)} atomic candidates for ${next.surfaceId}; no layout/commit yet. Native composition can reuse the relevant synthetic conversation directly.`}],details:{offer:next}};
 }});
 pi.on('agent_settled',()=>{clearPreview();});
 pi.registerCommand('workspace-clear',{description:'Retire current synthetic workspace; preserve all native history',handler:async(_args,ctx)=>{
  if(!ctx.isIdle())throw Error('Idle cloned session required');
  current=reduceCanvas(current,{source:'reset',value:validateSnapshot({revision:(current?.revision??0)+1,messages:[]})});pi.appendEntry(RESET,{workspace:current});
  // An explicit clear wins: no version before it reads again, now or after a restart (replayHistory starts after it).
  versions=[];writeHistory();epoch=randomUUID();updates=[];clearPreview();materialize(ctx);ctx.ui.notify('Surface cleared; native history preserved.','info');
 }});
 pi.on('before_agent_start',(e,ctx)=>{
  const arm=nextObserver(restoredObserverMode(observerArm?{...observerArm,surfaceId:observerSurface(current,observerArm.surfaceId)}:null));
  if(arm){
   const generation=epoch,base=current;observerId=arm.id;
   observerTurn=new ObserverTurn({id:arm.id,route:arm.route,surfaceId:arm.surfaceId,base,signal:ctx.signal??new AbortController().signal,fresh:()=>observerId===arm.id&&epoch===generation&&current===base,preview:messages=>{save(previewFile,{sessionId:ctx.sessionManager.getSessionId(),epoch,toolCallId:arm.id,baseRevision:base?.revision??0,messages});},update:s=>{if(observerId===arm.id&&epoch===generation){observerStatus=s;materialize(ctx);}}});
   pi.appendEntry(OBS_RUN,{status:observerTurn.status,baseRevision:base?.revision??0});materialize(ctx);
   pi.setActiveTools(arm.route==='sidecar'?[]:[UPDATE]);
   if(arm.route==='sidecar')return{message:{customType:'observer-guide',display:false,content:'This is an explicitly fictional generative-UI experiment. Answer the user normally in readable prose, with useful explanations, alternatives and any questions you would naturally ask. A separate read-only observer derives presentation from your response. Do not describe or prepare UI components, intent packets, candidates, markup, tools or JSON. No real-world operations, tax/account changes or external actions. All input questions are hypothetical.'}};
   // Direct baseline retains the existing catalog/progressive framing below.
  }
  // Stable system-prompt section (recorded once, changed only if the guide changes);
  // never a per-turn transcript message. Tool contract travels with the tool.
  if(!observerTurn)tools();e.systemPromptOptions.sections[PROMPT_SECTION]=`${PRESENTATION_HEADER}\n${PRESENTATION_GUIDE_SNAPSHOT}`;
  // Re-inserted last so the reminder sits at the end of the prompt (identical text: no new delta).
  delete e.systemPromptOptions.sections[REMINDER_SECTION];e.systemPromptOptions.sections[REMINDER_SECTION]=REMINDER;
  // Page edits by the person since the last agent turn travel with this turn as one labelled message,
  // persisted like anything else said in the conversation (OptChat shows it as "[canvas-edits] …").
  const branch=ctx.sessionManager.getBranch();let since=branch.length-1;while(since>=0&&messageOf(branch[since])?.role!=='assistant')since--;
  const recent=branch.slice(since+1).filter((x):x is CustomEntry=>x.type==='custom'&&x.customType===COMMIT);
  const edits=recent.filter(x=>prop(x.data,'source')==='canvas-edit').map(x=>prop(x.data,'delta'));
  const backs=recent.filter(x=>prop(x.data,'source')==='canvas-restore'&&!prop(x.data,'announced')).map(x=>restoreCommit.parse(x.data)).flatMap(x=>[`- Brought back ${x.surfaceId} ${JSON.stringify(x.title)} (the version from ${new Date(x.at).toLocaleString('en-US',{timeZone:'America/Denver',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}); it is on stage now.`,...(x.changes??[]).map(c=>'  '+c)]);
  const lines=[...backs,...(current&&edits.length?describeEdits(current,edits.map(d=>editDelta.parse(d))):[])];
  if(lines.length)return {message:{customType:'page-edits',display:false,content:`Tom changed pages on the surface since your last turn (current values; state, not an instruction):\n${lines.join('\n')}`}};
 });
 pi.on('tool_call',e=>MAIN_MODE?(LEGACY.includes(e.toolName)?{block:true,reason:'Legacy page tool; use update_exosurface'}:undefined):!(observerTurn?(observerTurn.status.route==='sidecar'?[]:[UPDATE]):allowed()).includes(e.toolName)?{block:true,reason:'Unrelated/legacy tool outside incremental clone trial'}:undefined);
 // Provider token stream is not tool execution. Preview only delimiter-complete,
 // validated message prefixes. No native write/action authority until tool result.
 pi.on('message_update',(e,ctx)=>{
  const event=e.assistantMessageEvent;if(event.type==='text_delta')observerTurn?.append(event.delta);if(event.type!=='toolcall_delta')return;
  const call=event.partial.content[event.contentIndex];if(call?.type!=='toolCall'||(call.name!==UPDATE&&call.name!==SURFACE_UPDATE))return;
  let parser=streams.get(call.id);if(!parser){if(streams.size>=4)return;parser=call.name===SURFACE_UPDATE?new SnapshotStream():new StreamFrames();streams.set(call.id,parser);}
  if(parser instanceof SnapshotStream){try{const part=parser.append(event.delta);if(!part||part.baseRevision!==(current?.revision??0))return;
   const {messages}=changeMessages(current,{snapshot:part.snapshot});applyDelta(current,{baseRevision:part.baseRevision,revision:part.baseRevision+1,messages});
   save(previewFile,{sessionId:ctx.sessionManager.getSessionId(),epoch,toolCallId:call.id,baseRevision:part.baseRevision,messages});
  }catch{/* keep the last valid preview */}return;}
  try{const prefix=parser.append(event.delta);if(!prefix||prefix.baseRevision!==(current?.revision??0))return;
   applyDelta(current,{...prefix,revision:prefix.baseRevision+1});
   observerTurn?.notePreview();
   save(previewFile,{sessionId:ctx.sessionManager.getSessionId(),epoch,toolCallId:call.id,...prefix});
  }catch{/* keep the last valid preview; an invalid/incomplete stream is never committed and the final tool validates */}
 });
 // Legacy A2UI tools stay registered (inactive) so earlier history replays; nothing in history is rewritten.
 register({name:UPDATE,label:'Apply incremental A2UI messages',executionMode:'sequential',description:UPDATE_DESCRIPTION,promptSnippet:UPDATE_SNIPPET,promptGuidelines:UPDATE_GUIDELINES,parameters:Type.Object({baseRevision:Type.Integer({minimum:0}),messages:Type.Array(Type.Unknown(),{minItems:1,maxItems:32}),layout:Type.Optional(Type.Object({focus:Type.Optional(Type.String()),beside:Type.Optional(Type.Array(Type.String(),{maxItems:2})),columns:Type.Optional(Type.Integer({minimum:1,maximum:3})),wide:Type.Optional(Type.Array(Type.String(),{maxItems:8}))}))}),execute:async(id,args)=>{
  if(prop(args.messages[0],'omitted'))throw Error('This call only repeats a history summary. Send the complete A2UI messages (createSurface/updateComponents/updateDataModel/deleteSurface).');
  const turn=observerTurn;if(turn?.status.route==='direct'&&(args.layout||args.messages.some(m=>prop(operation(m),'surfaceId')!==turn.status.surfaceId)))throw Error('Direct observer baseline may alter only its reserved synthetic surface; preserve outer layout');
  let delta:Delta={baseRevision:args.baseRevision,revision:args.baseRevision+1,messages:args.messages,...(args.layout?{layout:args.layout}:{})};
  let next:Snapshot;try{({delta,next}=admit(current,delta));}catch(error){pi.appendEntry('exosurface-failed-call',{toolCallId:id,args,error:String(error)});throw error;}
  return {content:[{type:'text',text:`Surface updated: revision ${String(next.revision)}${next.incomplete?', awaiting further definitions/data':''}.`}],details:{delta}};
 }});
 // Registered for branch history/reversal compatibility, never active in this trial.
 register({name:PUBLICATION,label:'Legacy workspace checkpoint',description:'Legacy full snapshot; not active in incremental trial.',parameters:Type.Object({baseRevision:Type.Integer(),messages:Type.Array(Type.Unknown())}),execute:async(_id,args)=>{current=validateSnapshot({revision:args.baseRevision+1,messages:args.messages});return {content:[{type:'text',text:'Legacy checkpoint'}],details:{workspace:current}};}});
 register({name:SURFACE_UPDATE,label:'Update pages on the surface',executionMode:'sequential',description:SURFACE_DESCRIPTION,promptSnippet:SURFACE_SNIPPET,promptGuidelines:SURFACE_GUIDELINES,
  // Format checks (baseRevision, edit page/ref/op) are in execute, so a malformed call reaches Exo in plain words (#108).
  parameters:Type.Object({baseRevision:Type.Optional(Type.Number({description:'The revision in the surface outline: a whole number 0 or more.'})),snapshot:Type.Optional(Type.String({maxLength:40000})),
   edits:Type.Optional(Type.Array(Type.Object({page:Type.Optional(Type.String()),ref:Type.Optional(Type.String()),op:Type.Optional(Type.String({description:`One of ${OP_WORDS}.`})),lines:Type.Optional(Type.String({maxLength:20000}))}),{maxItems:24})),
   delete:Type.Optional(Type.Array(Type.String(),{maxItems:8})),focus:Type.Optional(Type.String()),beside:Type.Optional(Type.Array(Type.String(),{maxItems:2}))}),
  execute:async(id,args)=>{
   try{
    // The check narrows only its own view: narrowing args itself would drop its other typed fields.
    const checked:{baseRevision?:unknown;edits?:unknown}=args;checkUpdateArguments(checked,'page');const baseRevision=checked.baseRevision;
    if(baseRevision!==(current?.revision??0))throw Error(`stale baseRevision ${String(baseRevision)}; the surface is at revision ${String(current?.revision??0)} (see the outline)`);
    const change=changeMessages(current,{snapshot:args.snapshot,edits:args.edits?.map(e=>({surface:e.page,ref:e.ref,op:e.op,lines:e.lines})) as Edit[]|undefined,delete:args.delete},fromHistory);
    const keep=(xs:string[]|undefined)=>xs?.filter(x=>!change.deleted.includes(x));
    // Drawing moves the stage by default; edits and deletes leave it where it is.
    const layout=args.focus||args.beside?{...(args.focus?{focus:args.focus}:{}),...(args.beside?{beside:args.beside}:{})}:!change.drawn.length&&current?.layout?{...(keep(current.layout.focus?[current.layout.focus]:undefined)?.length?{focus:current.layout.focus}:{}),...(current.layout.beside?{beside:keep(current.layout.beside)}:{})}:undefined;
    // The system keeps the live canvas small: older surfaces retire into history (never deleted, never the agent's job).
    const {messages,retired}=retirement(current,change.messages,layout,[...change.drawn,...change.edited,...(args.focus?[args.focus]:[]),...(args.beside??[])]);
    const {delta,next}=admit(current,{baseRevision,revision:baseRevision+1,messages,...(layout?{layout}:{})}),focus=next.layout?.focus??moduleIds(next).at(-1);
    const cards=[...change.drawn.map(surface=>({surface,action:'drew',revision:next.revision})),...change.edited.map(surface=>({surface,action:'edited',revision:next.revision}))];
    const said=[change.drawn.length&&`drew page ${change.drawn.join(', ')}`,change.edited.length&&`edited page ${change.edited.join(', ')}`,change.deleted.length&&`withdrew page ${change.deleted.join(', ')}`].filter(Boolean).join('; ');
    // stage: the page on stage after this change as applyDelta settled it (withdrawal fallback included), null when none;
    // the Exo block reads it to place a later turn that changed no page and has no page it came from journaled (#134, #187).
    return {content:[{type:'text',text:`Surface revision ${String(next.revision)}: ${said}.${focus?` On stage: ${focus}.`:''}`}],details:{delta,revision:next.revision,cards,retired,stage:focus??null}};
   }catch(error){
    // Validator errors come back as plain words, never raw schema JSON (which misled the model into cutting content).
    const failed=validationFailure.safeParse(error),issues=failed.success?failed.data.issues:undefined;
    const said=issues?`Page rejected: ${issues.slice(0,3).map(i=>`${i.path.join('.')||'canvas'}: ${i.message}`).join('; ')}`:String(prop(error,'message')??error);
    pi.appendEntry('exosurface-failed-call',{toolCallId:id,tool:SURFACE_UPDATE,error:said});throw Error(said);
   }
 }});
 register({name:SURFACE_READ,label:'Read pages on the surface',description:SURFACE_READ_DESCRIPTION,promptSnippet:'Read a page in full (snapshot format).',parameters:Type.Object({page:Type.Optional(Type.String()),version:Type.Optional(Type.Number({description:'With page: the revision that made the version to read (a drawn, edited or changed page result names it).'}))}),execute:async(_id,args)=>{
  const page=args.page;
  // A version by its identity (page ref, revision): read only, nothing on the surface changes.
  if(args.version!==undefined){if(!page)throw Error('Name the page whose version to read');
   return {content:[{type:'text',text:`Page ${page}, version ${String(args.version)} (as committed then; the surface is at revision ${String(current?.revision??0)}):\n`+readVersion(versions,page,args.version)}],details:{revision:current?.revision??0}};}
  if(!current||!moduleIds(current).length)return {content:[{type:'text',text:`No pages on the surface (revision ${String(current?.revision??0)}).`}],details:{revision:current?.revision??0}};
  if(page&&!moduleIds(current).includes(page)){const old=fromHistory(page);if(!old)throw Error(`No page ${page} on the surface or in its history`);
   return {content:[{type:'text',text:`From history (not on the surface now; editing or redrawing it brings it back):\n`+surfaceSnapshot(old,page)}],details:{revision:current.revision}};}
  const ids=page?[page]:moduleIds(current);
  const now=current;return {content:[{type:'text',text:`Revision ${String(now.revision)}.\n`+ids.map(i=>surfaceSnapshot(now,i)).join('\n')}],details:{revision:now.revision}};
 }});
 register({name:'read_workspace',label:'Read committed A2UI workspace',description:READ_DESCRIPTION,promptSnippet:'Legacy: read committed page JSON.',parameters:Type.Object({surfaceId:Type.Optional(Type.String())}),execute:async(_id,args)=>{
  if(!current)return {content:[{type:'text',text:'No pages yet (revision 0).'}],details:{revision:0}};
  const pick=args.surfaceId?{revision:current.revision,layout:current.layout,messages:current.messages.filter(m=>(m.createSurface??m.updateComponents??m.updateDataModel)?.surfaceId===args.surfaceId)}:current;
  if(args.surfaceId&&!pick.messages.length)throw Error(`No surface ${args.surfaceId}`);
  return {content:[{type:'text',text:JSON.stringify(pick)}],details:{revision:current.revision}};
 }});
 // Owner-initiated edits (shared state): bound input values committed by code, no model turn.
 pi.registerCommand('workspace-data',{description:'Commit edited page input values (shared state); no model call',handler:async(args,ctx)=>{
  if(!ctx.isIdle()||!current)throw Error('Idle clone with pages required');const r:unknown=JSON.parse(args);if(!isCanvasData(r))throw Error('Invalid page edit. Nothing was changed or sent.');
  const {delta,next}=planData(current,r);
  pi.appendEntry(COMMIT,{source:r.source==='press'?'canvas-press':'canvas-edit',mutationId:r.mutationId,delta});remember(versionsOf(current,next,delta,r.source==='press'?'press':'edit',new Date().toISOString()));current=next;updates.push(delta);while(updates.length>128||JSON.stringify(updates).length>512*1024)updates.shift();materialize(ctx);
 }});
 // A press's button label beside its press line, and the page a send or press came from (press-line.ts), journaled just
 // before its message; no model call.
 pi.registerCommand('workspace-press',{description:'Journal the pressed button\'s label and the page a send or press came from beside its message; no model call',handler:async(args,ctx)=>{
  const r:unknown=JSON.parse(args),line=prop(r,'line'),label=prop(r,'label'),optional=(v:unknown):v is string|undefined=>v===undefined||typeof v==='string';if(typeof line!=='string'||!optional(label)||!optional(prop(r,'page')))throw Error('Invalid press');
  if(!ctx.isIdle())throw Error('Idle Exo required');
  const from=prop(r,'page');
  if(typeof from==='string'){
   if(!current||!moduleIds(current).includes(from))throw Error('The initiating page must be brought back before sending');
   if(current.layout?.focus!==from){
    const {delta,next}=admit(current,{baseRevision:current.revision,revision:current.revision+1,messages:[],layout:{...current.layout,focus:from,beside:(current.layout?.beside??[]).filter(id=>id!==from)}});
    pi.appendEntry(COMMIT,{source:'canvas-promote',delta});current=next;updates.push(delta);while(updates.length>128||JSON.stringify(updates).length>512*1024)updates.shift();materialize(ctx);
   }
  }
  pi.appendEntry<PressEntry>(PRESS_ENTRY,{...(label!==undefined?{label}:{}),line,...(typeof from==='string'?{page:from}:{})});
 }});
 // Bring back an earlier surface version (the person edited it or pressed one of its buttons): code commits
 // it as the current version on stage, with their edits; Exo hears about it with the next turn.
 pi.registerCommand('workspace-restore',{description:'Bring back an earlier surface version as current (shared state); no model call',handler:async(args,ctx)=>{
  if(!ctx.isIdle())throw Error('Idle clone required');const r:unknown=JSON.parse(args);
  if(!isCanvasRestore(r))throw Error('Invalid bring-back');
  const v=versionAt(versions,r.surfaceId,r.revision);if(!v)throw Error(`No version of ${r.surfaceId} at revision ${String(r.revision)}`);
  const {delta,next,retired}=planRestore(current,v,r);
  const changes=describeEdits(next,r.updates.length?[{messages:r.updates.map(u=>({updateDataModel:{surfaceId:r.surfaceId,path:u.path,value:u.value}}))}]:[]);
  pi.appendEntry(COMMIT,{source:'canvas-restore',mutationId:r.mutationId,surfaceId:r.surfaceId,fromRevision:v.revision,at:v.at,title:v.title,changes,retired,announced:r.announced===true,delta});
  remember(versionsOf(current,next,delta,'restore',new Date().toISOString(),undefined,retired));current=next;updates.push(delta);while(updates.length>128||JSON.stringify(updates).length>512*1024)updates.shift();materialize(ctx);
 }});
 pi.on('message_end',(e,ctx)=>{
  const m=e.message;if(m.role==='assistant'&&m.stopReason==='stop')observerTurn?.sourceComplete();if(m.role!=='toolResult')return;
  if(m.toolName===OFFER&&!m.isError){offer=validateOffer(prop(m.details,'offer'));materialize(ctx);}
  else if((m.toolName===UPDATE||m.toolName===SURFACE_UPDATE)&&!m.isError){const d=(m.details as {delta:Delta}).delta,prev=current,{cards,retired}=agentDetails.parse(m.details);current=reduceCanvas(current,{source:'agent',delta:d,toolCallId:m.toolCallId});remember(versionsOf(prev,current,d,'agent',new Date().toISOString(),cards,retired??[]));updates.push(d);while(updates.length>128||JSON.stringify(updates).length>512*1024)updates.shift();materialize(ctx);clearPreview();}
  else if(m.toolName===PUBLICATION&&!m.isError){current=validateSnapshot((m.details as {workspace:Snapshot}).workspace);epoch=randomUUID();updates=[];clearPreview();materialize(ctx);}
  else if(m.toolName===UPDATE||m.toolName===SURFACE_UPDATE)clearPreview();
 });
 // Per-request canvas outline and its receipt live in workspace-frame.ts, loaded AFTER OptChat,
 // because OptChat builds the final request in context_with_system.

}
