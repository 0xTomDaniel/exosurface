// Bounded generative vocabulary over the REAL A2UI 1.0 Basic Catalog.
// Surface identifiers, count, order, composition and event names are model-chosen.
import {MessageProcessor, STRICT_VALIDATION, DataModel} from '@a2ui/web_core/v1_0';
import {basicCatalog} from '@a2ui/web_core/catalogs/basic/v1';
import {currentMessage,boundPath as bindingPath} from '../../../src/page-messages.ts';
import {z} from 'zod';
import {EXO_CATALOG,EXO_COMPONENTS,exoApiCatalog,checkExoComponent} from './exo-catalog.ts';
import {nextLayout} from './stage.ts';
export const CATALOG=basicCatalog.id, PUBLICATION='publish_workspace', UPDATE='apply_workspace', SURFACE_UPDATE_TOOL='update_exosurface', RESET='exosurface-workspace-reset';
// Basic catalog remains valid for existing surfaces; new surfaces use the Exo superset.
export const CATALOGS=[CATALOG,EXO_CATALOG];
export const MAX_BYTES=40*1024, MAX_SURFACES=8, MAX_SENDS=24;
export const BASIC_COMPONENTS=['Text','Column','Row','List','Card','Button','TextField','CheckBox','ChoicePicker','Slider','Divider','Tabs'] as const;
const COMPONENTS=[...BASIC_COMPONENTS,...EXO_COMPONENTS];
const identifier=z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
// A press is bounded as a whole (MAX_ACTION_UNITS, validateAction); a person's typed text may fill it (#31, #143).
export const MAX_ACTION_UNITS=16384;
const atom=z.union([z.string().max(MAX_ACTION_UNITS),z.number().finite(),z.boolean(),z.array(z.string().max(160)).max(24)]);
export const actionSchema=z.object({name:identifier,surfaceId:identifier,sourceComponentId:identifier,timestamp:z.string().datetime(),context:z.record(identifier,atom)}).strict();
export type PressAction=z.infer<typeof actionSchema>;
// A2UI page messages, typed where a snapshot or delta message enters; read as A2UI 1.0 (page-messages M3: one stored in v0.9
// or v0.9.1 is turned into 1.0 as it is read, never rewritten). Local, not the renderer's, so they outlive
// the A2UI 1.0 upgrade (#234). Components and data stay open here: the checks below and the catalogs bound them.
export const isRecord=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
// One component: any object, its props open (the catalogs check them). Named here are the props the surface reads.
export interface PageComponent {[prop:string]:unknown;id?:unknown;component?:unknown;child?:unknown;children?:unknown;tabs?:unknown;action?:unknown;value?:unknown;options?:unknown;label?:unknown;text?:unknown;variant?:unknown;min?:unknown;max?:unknown;title?:unknown;summary?:unknown;tone?:unknown;detail?:unknown;progress?:unknown;items?:unknown;caption?:unknown;columns?:unknown;highlightColumn?:unknown;rows?:unknown;kind?:unknown;points?:unknown;unit?:unknown;nodes?:unknown;edges?:unknown;direction?:unknown;open?:unknown;displayStyle?:unknown}
// Each message carries exactly one operation; the others are absent, so a truthy check narrows the union.
interface Ops {createSurface?:never;updateComponents?:never;updateDataModel?:never;deleteSurface?:never}
type Op<K extends keyof Ops,V>=Omit<Ops,K>&{version:'v0.9'|'v0.9.1'|'1.0'}&Record<K,V>;
type CreateSurface=Op<'createSurface',{surfaceId:string;catalogId:string;theme?:unknown;sendDataModel?:boolean|undefined}>;
type UpdateComponents=Op<'updateComponents',{surfaceId:string;components:PageComponent[]}>;
type UpdateDataModel=Op<'updateDataModel',{surfaceId:string;path?:string|undefined;value?:unknown}>;
export type PageMessage=CreateSurface|UpdateComponents|UpdateDataModel|Op<'deleteSurface',{surfaceId:string}>;
const version=z.enum(['v0.9','v0.9.1','1.0']);
// The A2UI server-to-client message schema (v0.9 and 1.0 share these four), key for key and in the same order, over the given component schema.
const messageSchema=(componentSchema:z.ZodType<PageComponent>):z.ZodType<PageMessage>=>z.union([
 z.object({version,createSurface:z.object({surfaceId:z.string(),catalogId:z.string(),theme:z.unknown().optional(),sendDataModel:z.boolean().optional()}).strict()}).strict(),
 z.object({version,updateComponents:z.object({surfaceId:z.string(),components:z.array(componentSchema).min(1)}).strict()}).strict(),
 z.object({version,updateDataModel:z.object({surfaceId:z.string(),path:z.string().optional(),value:z.unknown().optional()}).strict()}).strict(),
 z.object({version,deleteSurface:z.object({surfaceId:z.string()}).strict()}).strict()]);
// A delta message parses as the A2UI schema parses it: z.record copies each component, dropping a __proto__ key.
const deltaMessage=messageSchema(z.record(z.string(),z.unknown())).transform(m=>currentMessage(m) as PageMessage);
// A snapshot keeps each component as given (same object, every key), so the checks below still see every key.
const snapshotMessage=messageSchema(z.custom<PageComponent>(isRecord)).transform(m=>currentMessage(m) as PageMessage);
/** `v?.[key]` over a value not yet narrowed: a primitive reads through its wrapper, as the operator does. */
export const prop=(v:unknown,key:string):unknown=>v===null||v===undefined?undefined:(new Object(v) as Record<string,unknown>)[key];
/** A list field, or none: the stage reads only fixed lists. */
export const list=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
/** A component's child references: its children, its child, each tab's child. */
const childRefs=(n:PageComponent):unknown[]=>[...list(n.children),...(n.child?[n.child]:[]),...list(n.tabs).map(t=>prop(t,'child'))];
/** Object.entries, values unknown (a context may be an array: its indices are its keys). */
const entriesOf=(o:object):[string,unknown][]=>Object.entries(o);
/** The JSON Pointer a binding names (`{"@path"}`, or `{path}` as stored before A2UI 1.0). */
export const boundPath=bindingPath;
/** The [key, value] pairs a Button's event offers as context. */
export const offeredContext=(n:PageComponent|undefined)=>{const context=prop(prop(n?.action,'event'),'context');return typeof context==='object'&&context!==null?entriesOf(context):[];};
export const snapshotSchema=z.object({revision:z.number().int().positive(),messages:z.array(snapshotMessage).max(MAX_SURFACES*3),kept:z.array(identifier).max(MAX_SURFACES).optional(),layout:z.object({columns:z.number().int().min(1).max(3).optional(),wide:z.array(identifier).max(MAX_SURFACES).optional(),focus:identifier.optional(),beside:z.array(identifier).max(2).optional()}).strict().optional(),incremental:z.literal(true).optional(),incomplete:z.boolean().optional()}).strict();
export type Snapshot=z.infer<typeof snapshotSchema>;
// Official DataModel takes ownership of supplied value objects. Never let local
// input mutation alias the authoritative React/RPC/native publication snapshot.
export const rendererMessages=(s:Snapshot)=>structuredClone(s.messages);
export const moduleIds=(s:Snapshot):string[]=>s.messages.flatMap(m=>m.createSurface?[m.createSurface.surfaceId]:[]);
export const moduleNodes=(s:Snapshot,id:string):PageComponent[]=>s.messages.find((m):m is UpdateComponents=>m.updateComponents?.surfaceId===id)?.updateComponents.components??[];
// The surface's data model: its root object (validateSnapshot requires one), or undefined.
export const moduleData=(s:Snapshot,id:string)=>{const value=s.messages.find((m):m is UpdateDataModel=>m.updateDataModel?.surfaceId===id)?.updateDataModel.value;return isRecord(value)?value:undefined;};
export function checkPath(path:unknown){
 if(typeof path!=='string'||!/^\/(?:[^/~]+(?:~[01][^/~]*)*\/?)+$/.test(path)||path==='/'||path.length>160)throw Error('Only bounded absolute JSON Pointer leaf bindings');
 if(path.split('/').some(k=>['__proto__','constructor','prototype'].includes(k.replace(/~1/g,'/').replace(/~0/g,'~'))))throw Error('Forbidden path segment');
 return path;
}
export function atPath(data:unknown,path:string){return checkPath(path).split('/').slice(1).reduce((v,k)=>prop(v,k.replace(/~1/g,'/').replace(/~0/g,'~')),data);}
function inspect(value:unknown,depth=0){
 if(depth>20)throw Error('JSON nesting exceeds bound');
 if(Array.isArray(value)){for(const v of value)inspect(v,depth+1);return;}
 if(!isRecord(value))return;
 for(const[k,v]of Object.entries(value)){
  if(['call','@call','functionCall','url','html','script','__proto__','constructor','prototype'].includes(k))throw Error('Expressions/external content outside spike vocabulary');
  if((k==='path'||k==='@path')&&v!==undefined)checkPath(v);inspect(v,depth+1);
 }
}
const INPUTS:readonly unknown[]=['TextField','CheckBox','ChoicePicker','Slider'];
export function inputBindings(s:Snapshot,id:string):Map<string,PageComponent>{
 const result=new Map<string,PageComponent>();
 for(const n of moduleNodes(s,id))if(INPUTS.includes(n.component)){
  const path=boundPath(n.value);if(typeof path!=='string')throw Error('Editable controls require data-bound value');checkPath(path);
  if(result.has(path))throw Error('Duplicate editable binding');result.set(path,n);
 }
 return result;
}
export function inputSignature(n:PageComponent){return JSON.stringify({component:n.component,path:boundPath(n.value),variant:n.variant,options:Array.isArray(n.options)?n.options.map((o:unknown)=>prop(o,'value')):undefined,min:n.min,max:n.max});}
export function validateInput(n:PageComponent,value:unknown):unknown{
 if(n.component==='TextField'&&typeof value==='string'&&value.length>MAX_ACTION_UNITS)throw Error(`The typed text is ${String(value.length)} characters; a page input holds at most ${String(MAX_ACTION_UNITS)}. Nothing was changed or sent.`);
 atom.parse(value);
 if(n.component==='TextField'&&typeof value==='string')return value;
 if(n.component==='CheckBox'&&typeof value==='boolean')return value;
 if(n.component==='Slider'&&typeof value==='number'&&value>=Number(n.min??0)&&value<=Number(n.max))return value;
 if(n.component==='ChoicePicker'&&Array.isArray(value)&&value.every(v=>list(n.options).some(o=>prop(o,'value')===v))&&new Set(value).size===value.length&&(n.variant==='multipleSelection'||value.length<=1))return value;
 throw Error('Submitted value outside offered input contract');
}
export function validateSnapshot(value:unknown):Snapshot{
 const s=snapshotSchema.parse(value);
 if(new TextEncoder().encode(JSON.stringify(s)).length>MAX_BYTES)throw Error('Workspace exceeds 40KB bound; delete stale surfaces');
 // Data snapshot uses root '/', unlike leaf component bindings.
 inspect(s.messages.map(m=>m.updateDataModel?{...m,updateDataModel:{...m.updateDataModel,path:undefined}}:m));
 if(s.kept&&(new Set(s.kept).size!==s.kept.length||s.kept.some(id=>!moduleIds(s).includes(id))))throw Error('Kept pages must name unique live pages');
 if(!s.incremental&&s.messages.length%3)throw Error('Full snapshot uses three consecutive messages per surface');
 const ids=moduleIds(s);if((!s.incremental&&ids.length!==s.messages.length/3)||new Set(ids).size!==ids.length)throw Error('Duplicate/missing surface');
 if(s.messages.some(m=>{const surface=(m.createSurface??m.updateComponents??m.updateDataModel)?.surfaceId;return surface===undefined||!ids.includes(surface);}))throw Error('Uncreated surface');
 if([...(s.layout?.wide??[]),...(s.layout?.beside??[]),...(s.layout?.focus?[s.layout.focus]:[])].some(id=>!ids.includes(id)))throw Error('Layout refers to absent surface');
 let incomplete=false;
 const p=new MessageProcessor([basicCatalog,exoApiCatalog],undefined,{validationConfig:{...STRICT_VALIDATION,...(s.incremental?{allowOrphanComponents:true,allowDanglingReferences:true,allowMissingRoot:true}:{})}});
 try{
  for(const id of ids){
   identifier.parse(id);const rows=s.messages.filter(m=>(m.createSurface??m.updateComponents??m.updateDataModel)?.surfaceId===id),create=rows[0]?.createSurface,data=rows.at(-1)?.updateDataModel;
   if(!create||!data||(!s.incremental&&(rows.length!==3||!rows[1]?.updateComponents))||rows.length>3)throw Error('Checkpoint requires ordered create/components/data');
   if(!CATALOGS.includes(create.catalogId)||data.path!=='/'||!data.value||Array.isArray(data.value)||typeof data.value!=='object')throw Error('Wrong catalog or incomplete object data snapshot');
   const components=rows.find((m):m is UpdateComponents=>!!m.updateComponents)?.updateComponents.components??[];
   if(!Array.isArray(components)||(!s.incremental&&components.length<1)||components.length>64)throw Error('Component count outside bound');
   const nodes=new Map<unknown,PageComponent>();
   for(const c of components){
    identifier.parse(c.id);if(nodes.has(c.id))throw Error('Duplicate component ID');
    if(typeof c.component!=='string'||!(COMPONENTS as readonly string[]).includes(c.component))throw Error('Component outside bounded vocabulary');
    if(EXO_COMPONENTS.includes(c.component)){if(create.catalogId!==EXO_CATALOG)throw Error(`${c.component} requires a surface created with catalogId ${EXO_CATALOG}`);checkExoComponent(c);}
    if(c.action){
     const e=prop(c.action,'event'),context=prop(e,'context');if(c.component!=='Button'||!e||!isRecord(c.action)||Object.keys(c.action).join()!=='event')throw Error('Only declared Button event actions');
     identifier.parse(prop(e,'name'));if(!context||typeof context!=='object'||Object.keys(context).length>MAX_SENDS)throw Error(`A button can send at most ${String(MAX_SENDS)} inputs (inputs are already saved as the person edits them)`);
     for(const[k,v]of entriesOf(context)){identifier.parse(k);if(v&&typeof v==='object'&&!Array.isArray(v)){if(Object.keys(v).join()!=='@path')throw Error('Only literal or bound action values');checkPath(prop(v,'@path'));}else atom.parse(v);}
    }
    nodes.set(c.id,c);
   }
   const seen=new Set<unknown>();const walk=(nodeId:unknown,depth:number)=>{
    if(depth>8||seen.has(nodeId))throw Error('Cycle/shared child/depth violation');const n=nodes.get(nodeId);if(!n){if(s.incremental){incomplete=true;return;}throw Error('Missing child');}seen.add(nodeId);
    if(n.children&&!Array.isArray(n.children))throw Error('Only fixed child lists');
    for(const child of childRefs(n))walk(child,depth+1);
   };
   walk('root',0);if(!s.incremental&&seen.size!==nodes.size)throw Error('Unreachable components');
   // Orphans may remain after a standard component replacement. Still reject
   // cycles/depth violations anywhere, including in currently unmounted nodes.
   const visiting=new Set<unknown>(),heights=new Map<unknown,number>();
   const height=(key:unknown):number=>{if(visiting.has(key))throw Error('Cycle violation');const known=heights.get(key);if(known!==undefined)return known;const n=nodes.get(key);if(!n)return 0;visiting.add(key);const children=childRefs(n);const h=children.length?1+Math.max(...children.map(height)):0;if(h>8)throw Error('Depth violation');visiting.delete(key);heights.set(key,h);return h;};
   for(const key of nodes.keys())height(key);
   const bindings=inputBindings(s,id);for(const[path,n]of bindings){const value=atPath(moduleData(s,id),path);if(s.incremental&&value===undefined)incomplete=true;else validateInput(n,value);}
   for(const n of nodes.values())for(const[,v]of offeredContext(n)){const path=boundPath(v);if(path&&atPath(moduleData(s,id),path)===undefined){if(s.incremental)incomplete=true;else throw Error('Action binding absent from published data');}}
  }
  p.processMessages(rendererMessages(s));if(p.getSurfaces().size!==ids.length)throw Error('Renderer surface count mismatch');return s.incremental?{...s,incomplete}:s;
 }finally{p.dispose();}
}
export const deltaSchema=z.object({baseRevision:z.number().int().nonnegative(),revision:z.number().int().positive(),messages:z.array(z.any()).max(32),kept:snapshotSchema.shape.kept,layout:snapshotSchema.shape.layout}).strict().refine(value=>value.messages.length>0||value.kept!==undefined||value.layout!==undefined,'Empty page change');
export type Delta=z.infer<typeof deltaSchema>;
export function applyDelta(current:Snapshot|null,raw:unknown):Snapshot{
 const d=deltaSchema.parse(raw);if(d.baseRevision!==(current?.revision??0)||d.revision!==d.baseRevision+1)throw Error('Stale/nonsequential delta');
 if(JSON.stringify(d).length>MAX_BYTES)throw Error('Delta exceeds bound');
 const surfaces=new Map<string,{create:PageMessage|undefined;nodes:PageComponent[];data:unknown;componentVersion:string;dataVersion:string}>(),parsed:PageMessage[]=[];
 if(current)for(const id of moduleIds(current))surfaces.set(id,{create:structuredClone(current.messages.find(m=>m.createSurface?.surfaceId===id)),nodes:structuredClone(moduleNodes(current,id)),data:structuredClone(moduleData(current,id)),componentVersion:current.messages.find(m=>m.updateComponents?.surfaceId===id)?.version??'1.0',dataVersion:current.messages.find(m=>m.updateDataModel?.surfaceId===id)?.version??'1.0'});
 for(const rawMessage of d.messages){
  const m=deltaMessage.parse(rawMessage);parsed.push(m);
  const body=m.createSurface??m.updateComponents??m.updateDataModel??m.deleteSurface,id=identifier.parse(body.surfaceId);
  if(m.createSurface){if(surfaces.has(id)||!CATALOGS.includes(m.createSurface.catalogId))throw Error('Duplicate surface/wrong catalog');if(m.createSurface.sendDataModel)throw Error('sendDataModel is outside this stock-chat spike; use explicit event context');inspect(body);surfaces.set(id,{create:structuredClone(m),nodes:[],data:{},componentVersion:m.version,dataVersion:m.version});continue;}
  const s=surfaces.get(id);if(!s)throw Error('Update/delete before create');
  if(m.deleteSurface){surfaces.delete(id);continue;}
  if(m.updateComponents){inspect(body);s.componentVersion=m.version;for(const n of m.updateComponents.components){const i=s.nodes.findIndex(c=>c.id===n.id);if(i<0)s.nodes.push(structuredClone(n));else s.nodes[i]=structuredClone(n);}continue;}
  const u=m.updateDataModel,path=u.path??'/';if(path!=='/')checkPath(path);inspect(u.value);
  // Setting '/' installs the root as the constructor would (s.data is never null here).
  const data=new DataModel();data.set('/',structuredClone(s.data));if(Object.hasOwn(u,'value'))data.set(path,structuredClone(u.value));else data.delete(path);s.data=data.get('/')??{};s.dataVersion=m.version;data.dispose();
 }
 const messages=[...surfaces].flatMap(([id,s])=>[s.create,...(s.nodes.length?[{version:s.componentVersion,updateComponents:{surfaceId:id,components:s.nodes}}]:[]),{version:s.dataVersion,updateDataModel:{surfaceId:id,path:'/',value:s.data}}]);
 const layout=nextLayout(current?.layout,d.layout,parsed,[...surfaces.keys()]);
 const kept=(d.kept??current?.kept)?.filter(id=>surfaces.has(id));
 return validateSnapshot({revision:d.revision,messages,incremental:true,...(layout?{layout}:{}),...(kept?{kept}:{})});
}
export function latestSnapshot(branch:readonly unknown[]):Snapshot|null{
 let current:Snapshot|null=null,start=0;
 for(let i=branch.length-1;i>=0;i--){const e=branch[i],m=prop(e,'message'),workspace=prop(prop(m,'details'),'workspace');
  if(prop(e,'type')==='custom'&&prop(e,'customType')===RESET){current=validateSnapshot(prop(prop(e,'data'),'workspace'));start=i+1;break;}
  if(prop(m,'role')==='toolResult'&&prop(m,'toolName')===PUBLICATION&&!prop(m,'isError')&&workspace){current=validateSnapshot(workspace);start=i+1;break;}
 }
 for(const e of branch.slice(start)){const m=prop(e,'message'),tool=prop(m,'toolName');if(prop(m,'role')==='toolResult'&&(tool===UPDATE||tool===SURFACE_UPDATE_TOOL)&&!prop(m,'isError'))current=applyDelta(current,prop(prop(m,'details'),'delta'));else if(prop(e,'type')==='custom'&&prop(e,'customType')==='exosurface-composition-commit')current=applyDelta(current,prop(prop(e,'data'),'delta'));}
 return current;
}
export function validateAction(snapshot:Snapshot,revision:number,raw:unknown){
 if(snapshot.incomplete)throw Error('Workspace is still being composed');
 if(snapshot.revision!==revision)throw Error('Stale workspace action; refresh before trying again');
 const units=JSON.stringify(raw).length;if(units>MAX_ACTION_UNITS)throw Error(`This press carries ${String(units)} characters with its typed text; a press carries at most ${String(MAX_ACTION_UNITS)}. Nothing was sent; shorten the text and press again.`);
 const a=actionSchema.parse(raw),c=moduleNodes(snapshot,a.surfaceId).find(n=>n.id===a.sourceComponentId);
 if(prop(prop(c?.action,'event'),'name')!==a.name)throw Error('Action not offered by this component');
 const offered=offeredContext(c),bindings=inputBindings(snapshot,a.surfaceId);
 if(JSON.stringify(offered.map(([k])=>k).sort())!==JSON.stringify(Object.keys(a.context).sort()))throw Error('Unexpected/missing action context keys');
 for(const[k,v]of offered){
  const path=boundPath(v),input=path===undefined?undefined:bindings.get(path);
  if(input){validateInput(input,a.context[k]);continue;}
  const expected=path?atPath(moduleData(snapshot,a.surfaceId),path):v;
  if(JSON.stringify(expected)!==JSON.stringify(a.context[k]))throw Error('Action value not offered by this revision');
 }
 return a;
}
