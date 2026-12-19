// What the conversation remembers about the canvas: meaning, never layout.
// Deterministic text forms of (1) a canvas update ("what Exo showed"), (2) the
// current canvas for each request (outline + ids + values) and (3) a button press
// ("what the person did"). The A2UI JSON stays in native canvas entries only.
import {moduleIds,moduleNodes,moduleData,inputBindings,atPath,prop,list,boundPath,offeredContext,type Snapshot} from './workspace.ts';
import {surfaceTitle} from './stage.ts';
import {surfaceSnapshot} from './snapshot-format.ts';
const plain=(s:unknown)=>String(s??'').replace(/[*_`#>]/g,'').replace(/\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/\s+/g,' ').trim();
const cut=(s:string,n:number)=>s.length>n?s.slice(0,n-1)+'…':s;
const literal=(v:unknown)=>typeof v==='string'?v:typeof v==='number'?String(v):'';
/** The pressed button's label, as its press line names it. */
export function pressedLabel(s:Snapshot,action:{surfaceId:string;sourceComponentId:string}):string{
 const nodes=moduleNodes(s,action.surfaceId),button=nodes.find(n=>n.id===action.sourceComponentId);
 return plain(literal(nodes.find(n=>n.id===button?.child)?.text))||action.sourceComponentId;
}
/** "What the person did": a readable line for a button press, labels instead of keys. */
export function describePress(s:Snapshot,action:{surfaceId:string;sourceComponentId:string;context:Record<string,unknown>}):string{
 const nodes=moduleNodes(s,action.surfaceId),button=nodes.find(n=>n.id===action.sourceComponentId),label=pressedLabel(s,action);
 const bindings=inputBindings(s,action.surfaceId),parts:string[]=[];
 for(const[key,v]of offeredContext(button)){const path=boundPath(v);if(!path)continue;const input=bindings.get(path),value=action.context[key];if(!input)continue;
  let shown:string;if(input.component==='ChoicePicker')shown=(value as string[]).map(x=>plain(prop(list(input.options).find(o=>prop(o,'value')===x),'label')??x)).join(', ')||'none';
  else if(input.component==='CheckBox')shown=value?'yes':'no';else if(input.component==='TextField')shown=value?`“${String(value)}”`:'(empty)';else shown=String(value);
  parts.push(`${cut(plain(input.label),60)}: ${shown}`);}
 return `▸ ${surfaceTitle(nodes,action.surfaceId)} · ${label}${parts.length?' — '+parts.join(' · '):''}`;
}
/** Submitted bound values as a native data patch, applied by code before Exo's turn. */
export function boundUpdates(s:Snapshot,action:{surfaceId:string;sourceComponentId:string;context:Record<string,unknown>}){
 const button=moduleNodes(s,action.surfaceId).find(n=>n.id===action.sourceComponentId),bindings=inputBindings(s,action.surfaceId),out:{path:string;value:unknown}[]=[];
 for(const[key,v]of offeredContext(button)){const path=boundPath(v);if(path&&bindings.has(path)&&JSON.stringify(atPath(moduleData(s,action.surfaceId),path))!==JSON.stringify(action.context[key]))out.push({path,value:action.context[key]});}
 return out;
}

/** Per-request current canvas in the snapshot format the agent writes: the page in view (stage) in full and
 *  complete at any size (refs, current values), every other page by title. Current state, never history.
 *  The limit bounds only what follows the page in view (spec conversation-memory #turn-context). */
export interface Earlier {count:number;recent:{surface:string;title:string}[]}
export function snapshotOutline(s:Snapshot,earlier:Earlier={count:0,recent:[]},limit=12000):string{
 const ids=moduleIds(s),focus=s.layout?.focus&&ids.includes(s.layout.focus)?s.layout.focus:ids.at(-1),beside=(s.layout?.beside??[]).filter(id=>ids.includes(id)&&id!==focus);
 const head=`EXOSURFACE revision ${String(s.revision)}.${focus?` Stage: ${focus}.`:' No pages yet.'}${beside.length?` Beside: ${beside.join(', ')}.`:''}`;
 const full=focus?surfaceSnapshot(s,focus):'';
 const aside=beside.map(id=>`- region ${JSON.stringify(surfaceTitle(moduleNodes(s,id),id))} [ref=${id}]   (beside; read_exosurface for it in full)`);
 const shelf=ids.filter(id=>id!==focus&&!beside.includes(id)).map(id=>`- region ${JSON.stringify(surfaceTitle(moduleNodes(s,id),id))} [ref=${id}]   (shelf)`);
 const past=earlier.recent.map(e=>`- region ${JSON.stringify(e.title)} [ref=${e.surface}]   (history)`);
 const history=earlier.count?[`Earlier pages in this conversation (${String(earlier.count)}; kept by the system, nothing to manage; read_exosurface shows one, and editing or redrawing its ref brings it back):`,...past,...(earlier.count>past.length?[`…and ${String(earlier.count-past.length)} more`]:[])]:[];
 const rest=[...aside,...(shelf.length?['Shelf (read_exosurface for a page in full):',...shelf]:[]),...history].join('\n');
 // Over the limit, say so in plain words and how to read the rest; never a silent cut of a person's typed text (#143).
 const listed=rest.length>limit?`${rest.slice(0,limit)}\n[The outline stops here: the other pages run to ${String(rest.length)} characters, more than the ${String(limit)} it holds. read_exosurface with a page's ref shows it in full, typed text included.]`:rest;
 return [head,full,listed].filter(Boolean).join('\n');
}
/** Page edits by the person since the last agent turn, as snapshot-style lines. */
export function describeEdits(s:Snapshot,deltas:readonly {messages:readonly unknown[]}[]):string[]{
 const last=new Map<string,{surfaceId:string;path:string}>();
 for(const d of deltas)for(const m of d.messages){const u=prop(m,'updateDataModel'),surfaceId=prop(u,'surfaceId'),path=boundPath(u);if(path&&path!=='/'&&typeof surfaceId==='string')last.set(`${surfaceId} ${path}`,{surfaceId,path});}
 const out:string[]=[];
 for(const {surfaceId,path} of last.values()){
  if(!moduleIds(s).includes(surfaceId))continue;const input=inputBindings(s,surfaceId).get(path);if(!input)continue;const v=atPath(moduleData(s,surfaceId),path);
  const shown=input.component==='ChoicePicker'?(Array.isArray(v)?list(v):[v]).map(x=>plain(prop(list(input.options).find(o=>prop(o,'value')===x),'label')??x)).join(', ')||'(none)':input.component==='CheckBox'?(v?'checked':'unchecked'):literal(v)||'(empty)';
  out.push(`- ${surfaceId} · ${plain(literal(input.label))||String(input.id)} [ref=${String(input.id)}]: ${input.component==='TextField'?shown:cut(shown,400)}`); // typed text in full (#143)
 }
 return out;
}
