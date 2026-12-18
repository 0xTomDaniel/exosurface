// Owner-side durable snapshot/input reducer. Builtins + extracted local grammar only, no legacy runtime.
import { join } from 'node:path';
import { closeSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createExclusive, load, save } from './store.ts';
import { changeMessages, type Edit } from './snapshot-format.ts';
import { currentMessages } from './page-messages.ts';
import { checkPageMessages } from './page-schema.ts';
import { moduleIds, moduleNodes, moduleData, isInput, type Snapshot, type InputNode, type ButtonNode, type Component, type Message } from './snapshot-data.ts';
export const MAX_PAGE_BYTES=1024*1024, MAX_TEXT_BYTES=512*1024;
export type InputValue=string|number|boolean|string[];
export interface Mutation {baseRevision:number;mutationId:string}
export type PageEdit=Mutation&{surfaceId:string;ref:string;value:InputValue};
export type PagePress=Mutation&{surfaceId:string;ref:string;values:Record<string,InputValue>};
export type PageDraw=Mutation&{snapshot?:string;edits?:Edit[];delete?:string[]};
interface Receipt {id:string;kind:string;hash:string;revision:number;dispatch?:'pending'|'sent'|'unknown'}
/** changed: the pages this revision's committed change made a version of (absent in a document written before versions
 *  were recorded: then every page in it). cleared: this revision is an explicit clear; no earlier version reads after it. clearedAt: the last explicit clear's revision
 *  (0: none), carried by every later document, so the clear holds even if its own kept copy cannot be read. */
export interface PageDocument {schema:'exosurface-pages/0';revision:number;snapshot:Snapshot;receipts:Receipt[];changed?:string[];cleared?:true;clearedAt?:number}
// Persisted-document and tool-argument shapes, checked by plain guards: owner modules ship as builtins-only relocatable JS.
// Validation only: readPages keeps the parsed file as is (key order, unknown keys), so a refused document is never reshaped.
type Guard=(v:unknown)=>boolean;
const obj=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const str:Guard=v=>typeof v==='string',num:Guard=v=>typeof v==='number',bool:Guard=v=>typeof v==='boolean';
const oneOf=(...xs:unknown[]):Guard=>v=>xs.includes(v),arr=(g:Guard):Guard=>v=>Array.isArray(v)&&v.every(g);
// Required keys hold their guard; optional keys are absent or hold theirs (exact optional properties).
const rec=(req:Record<string,Guard>,opt:Record<string,Guard>={}):Guard=>v=>obj(v)&&Object.entries(req).every(([k,g])=>g(v[k]))&&Object.entries(opt).every(([k,g])=>!Object.hasOwn(v,k)||g(v[k]));
const binding=rec({'@path':str}),node=(req:Record<string,Guard>,opt:Record<string,Guard>={})=>rec({id:str,...req},opt);
const componentGuards={
 Text:node({text:str},{variant:oneOf('caption')}),Column:node({children:arr(str)}),Row:node({children:arr(str)}),List:node({children:arr(str)}),Divider:node({}),Card:node({child:str}),
 Disclosure:node({title:str,open:bool,child:str},{summary:str}),Tabs:node({tabs:arr(rec({title:v=>str(v)||binding(v),child:str}))}),
 Callout:node({text:str},{title:str,tone:str}),Metric:node({label:str,value:str},{detail:str,tone:str,progress:num}),
 Timeline:node({items:arr(rec({label:str},{when:str,detail:str,state:str}))}),
 Flow:node({nodes:arr(rec({id:str,label:str},{detail:str,tone:str})),edges:arr(rec({from:str,to:str}))},{caption:str,direction:str}),
 Table:node({columns:arr(str),rows:arr(rec({cells:arr(str)},{tone:str}))},{caption:str,highlightColumn:num}),
 Chart:node({kind:oneOf('bar','line'),points:arr(rec({label:str,value:num},{note:str,tone:str}))},{caption:str,unit:str,max:num}),
 TextField:node({label:str,value:binding,variant:oneOf('longText','shortText')}),CheckBox:node({label:str,value:binding}),
 Slider:node({label:str,min:num,max:num,value:binding}),
 ChoicePicker:node({label:str,options:arr(rec({label:str,value:str})),value:binding,variant:oneOf('mutuallyExclusive','multipleSelection'),displayStyle:oneOf('chips','checkbox')}),
 Button:node({child:str,variant:oneOf('primary','borderless','default'),action:rec({event:rec({name:str,context:v=>obj(v)&&Object.values(v).every(binding)})})}),
} satisfies Record<Component['component'],Guard>;
const isComponent:Guard=v=>obj(v)&&Object.entries(componentGuards).some(([name,g])=>v['component']===name&&g(v));
// Exactly one operation per message: the others are absent, as the Message union states.
const opGuards={createSurface:rec({surfaceId:str,catalogId:str}),updateComponents:rec({surfaceId:str,components:arr(isComponent)}),updateDataModel:rec({surfaceId:str,path:str,value:obj}),deleteSurface:rec({surfaceId:str})} satisfies Record<Exclude<keyof Message,'version'>,Guard>;
const isMessage:Guard=v=>obj(v)&&v['version']==='1.0'&&Object.keys(opGuards).filter(k=>Object.hasOwn(v,k)).length===1&&Object.entries(opGuards).every(([k,g])=>!Object.hasOwn(v,k)||g(v[k]));
const isPageDocument=(v:unknown):v is PageDocument=>rec({schema:oneOf('exosurface-pages/0'),revision:num,snapshot:rec({revision:num,messages:arr(isMessage)}),receipts:arr(rec({id:str,kind:str,hash:str,revision:num},{dispatch:oneOf('pending','sent','unknown')}))},{changed:arr(str),cleared:oneOf(true),clearedAt:num})(v);
export const isPageDraw=(v:unknown):v is PageDraw=>rec({baseRevision:num,mutationId:str},{snapshot:str,edits:arr(rec({surface:str,ref:str,op:oneOf('replace','insertAfter','insertInto','remove')},{lines:str})),delete:arr(str)})(v);
const file=(state:string)=>join(state,'current-pages.json');
const own=(v:object,k:string)=>Object.hasOwn(v,k);
export function identifier(v:unknown):asserts v is string {if(typeof v!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(v)||['__proto__','constructor','prototype'].includes(v))throw Error('Invalid or forbidden page/ref/mutation identifier');}
/** Pre-validation budget, not a claim to mitigate legacy dependencies (none are imported here). */
export function pageBudget(v:unknown){
 let nodes=0;
 const visit=(x:unknown,depth:number)=>{if(depth>20||++nodes>20000)throw Error('Page nesting/node budget exceeded; nothing changed');if(typeof x==='number'&&!Number.isFinite(x))throw Error('Non-finite page number');if(x&&typeof x==='object'){if(Object.keys(x).length>2048)throw Error('Page collection budget exceeded');for(const[k,c]of Object.entries(x)){if(['__proto__','constructor','prototype'].includes(k))throw Error('Forbidden page key');visit(c,depth+1);}}};
 visit(v,0);if(Buffer.byteLength(JSON.stringify(v,null,2)+'\n')>MAX_PAGE_BYTES)throw Error('Page exceeds 1MiB; nothing changed');
}
// A current page stored in A2UI v0.9.1 reads as A2UI 1.0 (page-messages M3); the next change stores it as 1.0.
const read=(d:unknown)=>{const messages=obj(d)&&obj(d['snapshot'])&&Array.isArray(d['snapshot']['messages'])?d['snapshot']['messages']:null;return messages&&obj(d)&&obj(d['snapshot'])?{...d,snapshot:{...d['snapshot'],messages:currentMessages(messages)}}:d;};
export function readPages(state:string):PageDocument|null{
 return existsSync(file(state))?opened(file(state)):null;
}
function opened(path:string):PageDocument{
 if(statSync(path).size>MAX_PAGE_BYTES)throw Error('Persisted pages exceed supported budget');
 const d:unknown=read(load(path));pageBudget(d);
 if(!isPageDocument(d)||!Number.isSafeInteger(d.revision)||d.revision<1||d.snapshot.revision!==d.revision||d.receipts.length>128)throw Error('Unsupported page state; refusing overwrite');
 checkSnapshot(d.snapshot);return d;
}
// Every committed revision of the pages, kept as it was stored: the current file's bytes, copied once before anything
// replaces it and never rewritten, so a version stored in A2UI v0.9.1 stays v0.9.1, unrelated pages included (ADR 0002).
const versions=(state:string)=>join(state,'page-versions'),kept=(state:string,revision:number)=>join(versions(state),`${String(revision)}.json`);
/** Keeps the current file as page version `revision` before anything replaces it: written whole and fsynced under a temporary
 *  name, then published by a hard link, which never replaces a kept file, and its folder fsynced. A kept copy that cannot be
 *  read, or a copy that cannot be made durable, throws: the caller then changes nothing, so the stored bytes are never lost. */
function keep(state:string,revision:number){
 const target=kept(state,revision);
 if(existsSync(target)){try{opened(target);}catch{throw Error(`Kept page version ${String(revision)} cannot be read; nothing changed`);}return;}
 const temporary=join(versions(state),`.${String(revision)}.json.${String(process.pid)}.tmp`);
 try{
  mkdirSync(versions(state),{recursive:true,mode:0o700});rmSync(temporary,{force:true});
  const bytes=readFileSync(file(state)),fd=openSync(temporary,'wx',0o600);
  try{writeSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
  linkSync(temporary,target);
  const dir=openSync(versions(state),'r');try{fsyncSync(dir);}finally{closeSync(dir);}
 }catch(e){throw Error(`Page version ${String(revision)} could not be kept; nothing changed (${String((e as NodeJS.ErrnoException).code??e)})`);}
 finally{try{rmSync(temporary,{force:true});}catch{/* A temporary name is never read as a version. */}}
}
/** Every committed revision of the pages since the last explicit clear, oldest first, each read as A2UI 1.0 with the pages its
 *  change made a version of (page-messages M3, M9). */
export function pageVersions(state:string):({revision:number;snapshot:Snapshot;changed?:string[]}|{revision:number;unreadable:string})[]{
 // A kept file that cannot be read is that revision alone: every other version still reads.
 const found=new Map<number,PageDocument|string>();
 for(const name of existsSync(versions(state))?readdirSync(versions(state)):[]){const m=/^(\d{1,9})\.json$/.exec(name);if(!m?.[1])continue;
  try{found.set(Number(m[1]),opened(join(versions(state),name)));}catch{found.set(Number(m[1]),`Page history revision ${m[1]} cannot be read (page-versions/${name}); nothing of it is shown`);}}
 const current=readPages(state);if(current&&!found.has(current.revision))found.set(current.revision,current);
 // The clear cutoff is a precondition of every read (fail closed). With the current document's record of the last clear (a
 // document from before versions were kept counts as none), nothing at or before it reads. Without that record, every
 // revision at or before the latest clear the kept files show, or the latest kept file that cannot be read, is refused.
 const record=current?.clearedAt??(current&&current.changed===undefined&&current.cleared===undefined?0:undefined);
 const known=Math.max(0,...[...found.entries()].map(([revision,d])=>typeof d==='string'?0:Math.max(d.cleared===true?revision:0,d.clearedAt??0)));
 const fence=record===undefined?Math.max(known,...[...found.entries()].map(([revision,d])=>typeof d==='string'?revision:0)):0;
 for(const[revision]of found)if(revision<=fence)found.set(revision,`Page history revision ${String(revision)} is at or before a clear whose record is missing or cannot be read; nothing of it is shown`);
 const all=[...found.entries()].filter(([revision])=>revision>Math.max(record??0,known)||revision<=fence).sort(([a],[b])=>a-b);
 return all.map(([revision,d])=>typeof d==='string'?{revision,unreadable:d}:{revision,snapshot:d.snapshot,...(d.changed?{changed:d.changed}:{})});
}
function checkSnapshot(s:Snapshot){
 if(!Array.isArray(s.messages)||s.messages.length>24||s.messages.length%3)throw Error('Only 8 complete current pages supported');
 const ids=moduleIds(s);if(new Set(ids).size!==ids.length||ids.length!==s.messages.length/3)throw Error('Duplicate/missing current page');
 for(const sid of ids){identifier(sid);const rows=s.messages.filter(m=>(m.createSurface??m.updateComponents??m.updateDataModel)?.surfaceId===sid);
  if(rows.length!==3||!rows[0]?.createSurface||!rows[1]?.updateComponents||rows[2]?.updateDataModel?.path!=='/')throw Error('Invalid persisted page messages');
  const nodes=moduleNodes(s,sid);if(!Array.isArray(nodes)||nodes.length>64||new Set(nodes.map(n=>n.id)).size!==nodes.length||!nodes.some(n=>n.id==='root'))throw Error('Invalid page components');
  for(const n of nodes){identifier(n.id);if(!['Text','Column','Row','List','Card','Button','TextField','CheckBox','ChoicePicker','Slider','Divider','Tabs','Callout','Metric','Timeline','Table','Chart','Flow','Disclosure'].includes(n.component))throw Error('Unsupported page component');}
  const data=moduleData(s,sid);if(!data||Array.isArray(data)||typeof data!=='object')throw Error('Invalid page data');
  const inputs=new Set<string>();
  for(const n of nodes){
   if(isInput(n)){
    if(n.value['@path']!==`/${n.id}`||!own(data,n.id))throw Error('Invalid page input binding');
    inputValue(n,data[n.id]);inputs.add(n.id);
   }
   if(n.component==='Button'){
    const event=n.action.event;if(Object.keys(event.context).length>24)throw Error('Invalid offered button');identifier(event.name);
    for(const[k,v]of Object.entries(event.context)){identifier(k);if(v['@path']!==`/${k}`||!nodes.some(x=>x.id===k&&['TextField','CheckBox','ChoicePicker','Slider'].includes(x.component)))throw Error('Button sends unknown input ref');}
   }
  }
  if(Object.keys(data).some(k=>!inputs.has(k)))throw Error('Page data has an unoffered input');
 }
}
function inputValue(n:InputNode,v:unknown):InputValue{
 if(typeof v==='string'&&Buffer.byteLength(v)>MAX_TEXT_BYTES)throw Error('Textbox exceeds 512KiB; nothing changed');
 if(n.component==='TextField'&&typeof v==='string')return v;
 if(n.component==='CheckBox'&&typeof v==='boolean')return v;
 if(n.component==='Slider'&&typeof v==='number'&&Number.isFinite(v)&&v>=n.min&&v<=n.max)return v;
 if(n.component==='ChoicePicker'&&Array.isArray(v)&&v.length<=24&&v.every(x=>typeof x==='string'&&x.length<=160&&n.options.some(o=>o.value===x))&&new Set(v).size===v.length&&(n.variant==='multipleSelection'||v.length<=1))return v as string[];
 throw Error('Value outside offered page input contract; nothing changed');
}
function setInput(s:Snapshot,sid:string,ref:string,value:unknown){
 identifier(sid);identifier(ref);const n=moduleNodes(s,sid).find(x=>x.id===ref);
 const data=moduleData(s,sid);if(!n||!isInput(n)||n.value['@path']!==`/${ref}`||!data)throw Error('Unknown/noneditable page ref');
 data[ref]=inputValue(n,value);
}
function locked<T>(state:string,f:()=>T):T{
 const lock=join(state,'pages.lock');if(!createExclusive(lock,{pid:process.pid}))throw Error('Page mutation locked; interrupted lock requires reconciliation');
 try{return f();}finally{unlinkSync(lock);}
}
function mutate(state:string,kind:'draw'|'edit'|'press'|'clear',args:PageDraw|PageEdit|PagePress|Mutation):{revision:number;duplicate:boolean;message?:string}{return locked(state,()=>{
 pageBudget(args);
 const keys=kind==='clear'?['baseRevision','mutationId']:kind==='draw'?['baseRevision','mutationId','snapshot','edits','delete']:kind==='edit'?['baseRevision','mutationId','surfaceId','ref','value']:['baseRevision','mutationId','surfaceId','ref','values'];
 if(!args||typeof args!=='object'||Object.keys(args).some(k=>!keys.includes(k)))throw Error('Invalid page mutation envelope');
 identifier(args.mutationId);if(!Number.isSafeInteger(args.baseRevision)||args.baseRevision<0)throw Error('Invalid page base revision');
 const hash=createHash('sha256').update(JSON.stringify(args)).digest('hex'),current=readPages(state),receipt=current?.receipts.find(r=>r.id===args.mutationId);
 if(receipt){if(receipt.hash!==hash||receipt.kind!==kind)throw Error('Mutation ID reused with different payload');if(kind==='press'&&receipt.dispatch!=='sent')throw Error('Prior press dispatch outcome unknown; do not retry');return {revision:receipt.revision,duplicate:true};}
 if(args.baseRevision!==(current?.revision??0))throw Error('Stale page revision; refresh without discarding edits');
 const snapshot:Snapshot=structuredClone(current?.snapshot??{revision:0,messages:[]});let message:string|undefined,changed:string[]=[];
 if(kind==='clear')snapshot.messages=[];
 else if(kind==='draw'){
  const a=args as PageDraw;if(a.edits&&(a.edits.length>24||a.edits.some(e=>!['replace','insertAfter','insertInto','remove'].includes(e.op))))throw Error('Invalid/bounded snapshot edits required');
  if(a.delete&&(a.delete.length>8||a.delete.some(s=>{identifier(s);return false;})))throw Error('Too many deleted pages');
  const delta=changeMessages(current?.snapshot??null,a),pages=new Map(moduleIds(snapshot).map(sid=>[sid,snapshot.messages.filter(m=>(m.createSurface??m.updateComponents??m.updateDataModel)?.surfaceId===sid)]));
  for(const m of delta.messages){if(m.deleteSurface)pages.delete(m.deleteSurface.surfaceId);else if(m.createSurface)pages.set(m.createSurface.surfaceId,[m]);else {const sid=m.updateComponents?m.updateComponents.surfaceId:m.updateDataModel.surfaceId;const rows=pages.get(sid);if(!rows)throw Error('Snapshot update for an undrawn page');rows.push(m);}}
  snapshot.messages=[...pages.values()].flat();changed=[...delta.drawn,...delta.edited];
 }else{
  const a=args as PageEdit|PagePress;identifier(a.surfaceId);identifier(a.ref);changed=[a.surfaceId];
  if(kind==='edit')setInput(snapshot,a.surfaceId,a.ref,(a as PageEdit).value);
  else{
   const press=a as PagePress;if(!press.values||Array.isArray(press.values)||typeof press.values!=='object'||Object.keys(press.values).length>24)throw Error('Press values must be a bounded input map');
   const button=moduleNodes(snapshot,a.surfaceId).find((n):n is ButtonNode=>n.id===a.ref&&n.component==='Button');if(!button)throw Error('Unknown/nonbutton page ref');
   for(const[ref,v]of Object.entries(press.values))setInput(snapshot,a.surfaceId,ref,v);
   const event=button.action.event;identifier(event.name);const context:Record<string,unknown>={};
   for(const[k,v]of Object.entries(event.context)){identifier(k);const data=moduleData(snapshot,a.surfaceId);if(v['@path']!==`/${k}`||!data||!own(data,k))throw Error('Button sends unknown input ref');context[k]=data[k];}
   message=JSON.stringify({type:'exosurface.page.press',surfaceId:a.surfaceId,ref:a.ref,name:event.name,mutationId:a.mutationId,revision:args.baseRevision+1,values:context});
   if(Buffer.byteLength(message)>MAX_TEXT_BYTES)throw Error('Button payload exceeds 512KiB; nothing changed');
  }
 }
 const revision=args.baseRevision+1;snapshot.revision=revision;checkSnapshot(snapshot);checkPageMessages(snapshot.messages);
 const next:PageDocument={schema:'exosurface-pages/0',revision,snapshot,receipts:[...(current?.receipts??[]).slice(-127),{id:args.mutationId,kind,hash,revision,...(kind==='press'?{dispatch:'pending' as const}:{})}],changed,...(kind==='clear'?{cleared:true as const,clearedAt:revision}:current?.clearedAt!==undefined?{clearedAt:current.clearedAt}:!current||(current.changed===undefined&&current.cleared===undefined)?{clearedAt:0}:{})};
 pageBudget(next);if(current)keep(state,current.revision);save(file(state),next);return {revision,duplicate:false,...(message?{message}:{})};
 });}
export const drawPages=(s:string,a:PageDraw)=>mutate(s,'draw',a);
export const editPages=(s:string,a:PageEdit)=>mutate(s,'edit',a);
export const pressPages=(s:string,a:PagePress)=>mutate(s,'press',a);
/** The explicit clear: a new revision with no pages; every version before it stays stored and is never read again. */
export const clearPages=(s:string,a:Mutation)=>mutate(s,'clear',a);
export function markPress(state:string,id:string,dispatch:'sent'|'unknown'){locked(state,()=>{const d=readPages(state);const receipt=d?.receipts.find(r=>r.id===id&&r.kind==='press');if(!d||!receipt)throw Error('Missing press receipt');receipt.dispatch=dispatch;checkPageMessages(d.snapshot.messages);keep(state,d.revision);save(file(state),d);});}
