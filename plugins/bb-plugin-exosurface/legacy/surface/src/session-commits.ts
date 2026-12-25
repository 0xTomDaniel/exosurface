// Page commits as the Pi session keeps them: reads every entry shape ever written, writes today's. Nothing stored is rewritten.
import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';
import {deltaSchema,isRecord,validateSnapshot,prop,list,PUBLICATION,RESET,SURFACE_UPDATE_TOOL,UPDATE} from './workspace.ts';
import {card,type Source} from './canvas-history.ts';
import {COMMIT} from '../composition/contract.ts';
import type {Commit,CommitStore} from './pages.ts';

// The source a commit entry names. Any other (the clone's observers and composer) changed pages as Exo does.
const STORED:Record<Exclude<Source,'agent'>,string>={edit:'canvas-edit',press:'canvas-press',restore:'canvas-restore',stage:'canvas-promote',observer:'lossless-document-replay'};
const sourceOf=(stored:unknown):Source=>(['edit','press','restore','stage'] as const).find(s=>STORED[s]===stored)??'agent';
const strings=(v:unknown)=>list(v).filter((x):x is string=>typeof x==='string');
/** What a commit entry holds beside its source and its change, as append wrote it. */
const journalOf=(data:unknown)=>Object.fromEntries(Object.entries(isRecord(data)?data:{}).filter(([key])=>key!=='source'&&key!=='delta'));
const revisionBefore=(snapshot:{revision:number})=>snapshot.revision-1;

/** A tool result that did not fail, by its tool's name. */
const resultOf=(entry:unknown,...tools:string[])=>{const m=prop(entry,'message'),tool=prop(m,'toolName');return prop(m,'role')==='toolResult'&&typeof tool==='string'&&tools.includes(tool)&&!prop(m,'isError')?prop(m,'details'):undefined;};
const customOf=(entry:unknown,type:string)=>prop(entry,'type')==='custom'&&prop(entry,'customType')===type?prop(entry,'data'):undefined;
const startsOver=(entry:unknown)=>customOf(entry,RESET)!==undefined||!!prop(resultOf(entry,PUBLICATION),'workspace');

/** The page change one session entry holds, or none. */
export function commitOf(entry:unknown):Commit|undefined{
 const timestamp=prop(entry,'timestamp'),at=typeof timestamp==='string'?timestamp:new Date(0).toISOString();
 const reset=customOf(entry,RESET),checkpoint=prop(resultOf(entry,PUBLICATION),'workspace');
 if(reset!==undefined||checkpoint){const snapshot=validateSnapshot(checkpoint??prop(reset,'workspace'));return {source:checkpoint?'checkpoint':'clear',snapshot,baseRevision:revisionBefore(snapshot),at};}
 const result=resultOf(entry,UPDATE,SURFACE_UPDATE_TOOL),data=customOf(entry,COMMIT),raw=prop(result??data,'delta');if(!raw)return undefined;
 const delta=deltaSchema.parse(raw),made={delta,baseRevision:delta.baseRevision,at};
 if(result===undefined)return {...made,source:sourceOf(prop(data,'source')),retired:strings(prop(data,'retired')),journal:journalOf(data)};
 const cards=list(prop(result,'cards')).flatMap(c=>{const parsed=card.safeParse(c);return parsed.success?[parsed.data]:[];});
 // Before surfaces became history (no cards in the result), the agent deleted surfaces to keep the canvas tidy:
 // those were housekeeping, so they count as retired (reachable), not withdrawn.
 const retired=strings(prop(result,'cards')?prop(result,'retired'):delta.messages.map((m:unknown)=>prop(prop(m,'deleteSurface'),'surfaceId')));
 return {...made,source:'agent',cards,retired};
}

/** The session branch as a commit store, read from its last clear or checkpoint on. Exo's own change is never appended here:
 *  Pi keeps it as the tool result. */
export function sessionCommits(pi:Pick<ExtensionAPI,'appendEntry'>,branch:()=>readonly unknown[]):CommitStore{
 return {
  read(){const entries=branch();let start=entries.length-1;while(start>0&&!startsOver(entries[start]))start--;return entries.slice(Math.max(start,0)).flatMap(e=>commitOf(e)??[]);},
  append(commit){
   if(commit.source==='agent')throw Error('Pi keeps Exo\'s page change as its tool result');
   if('snapshot' in commit)pi.appendEntry(RESET,{workspace:commit.snapshot});
   else pi.appendEntry(COMMIT,{source:STORED[commit.source],...commit.journal,delta:commit.delta});
   return {ok:true};
  },
 };
}
