// The pages as other processes see them (#391): Pages lives in the page extension's Pi, and this file carries its state across.
// Only here are the names, place and shape of latest.json and history.jsonl known. The BB server watches their folder, so
// each write is one moment it wakes on.
import {join} from 'node:path';
import {appendFileSync,existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {z} from 'zod';
import {load,save} from './state.ts';
import {deltaSchema,isRecord,moduleIds,validateSnapshot,type PageMessage} from './workspace.ts';
import {nativeFocus} from './stage.ts';
import {card,type Version} from './canvas-history.ts';
import type {Earlier} from './canvas-memory.ts';
import type {PagesState} from './pages.ts';

/** What the page extension's session tells beside its pages; no page state, passed on as it is. */
export interface SessionFacts {sessionId:string;presentation:unknown;observer:unknown;composition:unknown}
/** Pages' state as another process reads it: the earlier pages by title only, the versions apart (versions()). */
export interface SharedState extends Pick<PagesState,'snapshot'|'revision'|'stage'|'epoch'|'updates'> {earlier:Earlier|undefined;observer:unknown;composition:unknown}

const stored=z.object({sessionId:z.unknown(),epoch:z.string().nullish(),workspace:z.unknown(),earlier:z.object({count:z.number(),recent:z.array(z.object({surface:z.string(),title:z.string()}))}).optional(),updates:z.array(z.unknown()).nullish(),observer:z.unknown(),composition:z.unknown()});
const version:z.ZodType<Version>=z.object({revision:z.number(),at:z.string(),surface:z.string(),title:z.string(),action:card.shape.action,messages:z.array(z.custom<PageMessage>(isRecord))});
const EARLIER_TITLES=8;
const lines=(versions:readonly Version[])=>versions.map(v=>JSON.stringify(v)+'\n').join('');

/** The pages of the surface whose state folder is `home`. */
export function sharedPages(home:string){
 const latest=join(home,'workspace','latest.json'),history=join(home,'workspace','history.jsonl');
 return {
  write({epoch,snapshot,earlier,updates}:PagesState,{sessionId,presentation,observer,composition}:SessionFacts){
   save(latest,{sessionId,epoch,workspace:snapshot,earlier:{count:earlier.length,recent:earlier.slice(0,EARLIER_TITLES).map(v=>({surface:v.surface,title:v.title}))},updates,presentation,observer,composition});
  },
  /** Every version, in place of those written before. */
  writeVersions(versions:readonly Version[]){mkdirSync(join(home,'workspace'),{recursive:true,mode:0o700});writeFileSync(history+'.tmp',lines(versions),{mode:0o600});renameSync(history+'.tmp',history);},
  addVersions(added:readonly Version[]){if(added.length)appendFileSync(history,lines(added),{mode:0o600});},
  /** The pages now; no page and epoch 'legacy' when none were written. `check` is given the session that wrote them, before
   *  they are read, and throws to refuse them. */
  read(check:(sessionId:unknown)=>void=()=>{/* any session's */}):SharedState{
   const held=existsSync(latest)?stored.parse(load(latest)):undefined;if(held)check(held.sessionId);
   const snapshot=held?.workspace?validateSnapshot(held.workspace):null;
   return {snapshot,revision:snapshot?.revision??0,stage:nativeFocus(snapshot?moduleIds(snapshot):[],snapshot?.layout)??null,epoch:held?.epoch??'legacy',updates:(held?.updates??[]).map(d=>deltaSchema.parse(d)),earlier:held?.earlier,observer:held?.observer??null,composition:held?.composition};
  },
  /** Every version since the last clear, oldest first. */
  versions():Version[]{return existsSync(history)?readFileSync(history,'utf8').split('\n').filter(Boolean).map(l=>version.parse(JSON.parse(l))):[];},
 };
}
