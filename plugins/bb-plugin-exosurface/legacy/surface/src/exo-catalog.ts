// Exo visual catalog: the standard A2UI basic components PLUS a small, generic
// visual vocabulary (no scenario/page templates). Schema-only here so the native
// validator, renderer and model contract share one definition; React views live
// in exo-components.tsx (frontend only). How large each part may be is an input: LIMITS.
import {z} from 'zod';
import {Catalog,ComponentIdSchema,DynamicStringSchema} from '@a2ui/web_core/v1_0';
import {basicCatalog} from '@a2ui/web_core/catalogs/basic/v1';
import {LIMITS} from './catalog-limits.ts';
export const EXO_CATALOG='urn:exosurface:catalog:exo-visual:v1';
// A2UI 1.0: accessibility is the component envelope's (@accessibility), not a block prop.
const common={weight:z.number().optional()};
const atMost=<S extends {max(most:number):S}>(schema:S,most:number|undefined):S=>most===undefined?schema:schema.max(most);
const textOf=(most:number|undefined)=>atMost(z.string(),most),nameOf=(most:number|undefined)=>atMost(z.string().min(1),most);
/** A step's or a bar's name. */
const itemName=LIMITS.named?nameOf:textOf;
const short=nameOf(LIMITS.title),line=textOf(LIMITS.detail);
export const TONES=['neutral','accent','good','caution','risk'] as const;
const tone=z.enum(TONES).optional();
export const CalloutApi={name:'Callout',schema:z.object({...common,tone:z.enum(['note','decision','caution','good']).optional(),title:short.optional(),text:DynamicStringSchema}).strict()};
export const MetricApi={name:'Metric',schema:z.object({...common,label:short,value:nameOf(LIMITS.metricValue),detail:line.optional(),tone,progress:z.number().min(0).max(1).optional()}).strict()};
export const TimelineApi={name:'Timeline',schema:z.object({...common,items:atMost(z.array(z.object({label:itemName(LIMITS.title),when:textOf(LIMITS.time).optional(),detail:line.optional(),state:z.enum(['done','now','next','later','blocked']).optional()}).strict()).min(1),LIMITS.steps)}).strict()};
export const TableApi={name:'Table',schema:z.object({...common,caption:short.optional(),columns:atMost(z.array(textOf(LIMITS.columnName)).min(1),LIMITS.columns),rows:atMost(z.array(z.object({cells:atMost(z.array(textOf(LIMITS.cell)).min(1),LIMITS.columns),tone}).strict()).min(1),LIMITS.rows),highlightColumn:atMost(z.number().int().min(0),LIMITS.columns===undefined?undefined:LIMITS.columns-1).optional()}).strict()};
export const ChartApi={name:'Chart',schema:z.object({...common,kind:z.enum(['bar','line']),caption:short.optional(),unit:textOf(LIMITS.unit).optional(),max:z.number().finite().optional(),points:atMost(z.array(z.object({label:itemName(LIMITS.pointName),value:z.number().finite(),note:textOf(LIMITS.pointNote).optional(),tone}).strict()).min(1),LIMITS.points)}).strict()};
const nodeId=z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/);
export const FlowApi={name:'Flow',schema:z.object({...common,caption:short.optional(),direction:z.enum(['right','down']).optional(),nodes:atMost(z.array(z.object({id:nodeId,label:nameOf(LIMITS.nodeName),detail:textOf(LIMITS.nodeDetail).optional(),tone}).strict()).min(1),LIMITS.nodes),edges:atMost(z.array(z.object({from:nodeId,to:nodeId,label:textOf(LIMITS.edgeName).optional()}).strict()),LIMITS.edges)}).strict()};
export const DisclosureApi={name:'Disclosure',schema:z.object({...common,title:short,summary:textOf(LIMITS.summary).optional(),open:z.boolean().optional(),child:ComponentIdSchema}).strict()};
export const EXO_APIS=[CalloutApi,MetricApi,TimelineApi,TableApi,ChartApi,FlowApi,DisclosureApi];
export const EXO_COMPONENTS=EXO_APIS.map(a=>a.name);
const basicFunctions=[...basicCatalog.functions.values()];
export const exoCatalog=<T extends {name:string;schema:z.ZodTypeAny}>(implementations:T[])=>new Catalog(EXO_CATALOG,'1.0',[...basicCatalog.components.values(),...implementations] as any[],basicFunctions,basicCatalog.themeSchema);
// Server/validator catalog: identical schemas, no rendering code.
export const exoApiCatalog=exoCatalog(EXO_APIS);
// Semantic checks beyond per-prop schemas, applied to every committed surface.
export function checkExoComponent(raw:unknown){
 const {id,component,...props}=z.object({id:z.unknown(),component:z.string()}).catchall(z.unknown()).parse(raw),api=EXO_APIS.find(a=>a.name===component);if(!api)throw Error('Unknown Exo component');
 const parsed=api.schema.safeParse(props);if(!parsed.success)throw Error(`${component} ${String(id)}: ${parsed.error.issues.slice(0,3).map(i=>`${i.path.join('.')||'props'} ${i.message}`).join('; ')}`);
 if(component==='Table'){const n=TableApi.schema.parse(props);for(const r of n.rows)if(r.cells.length!==n.columns.length)throw Error('Table rows must match columns');if(n.highlightColumn!==undefined&&n.highlightColumn>=n.columns.length)throw Error('Table highlight outside columns');}
 if(component==='Flow'){const n=FlowApi.schema.parse(props);const ids=new Set<string>();for(const x of n.nodes){if(ids.has(x.id))throw Error('Duplicate Flow node');ids.add(x.id);}for(const e of n.edges)if(!ids.has(e.from)||!ids.has(e.to)||e.from===e.to)throw Error('Flow edge must join two distinct declared nodes');}
 if(component==='Chart'){const n=ChartApi.schema.parse(props),max=n.max;if(max!==undefined&&n.points.some(p=>p.value>max))throw Error('Chart value exceeds declared max');}
}
