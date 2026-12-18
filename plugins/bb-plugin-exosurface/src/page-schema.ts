// The one pre-storage check of page messages (spec page-messages M1): every message a store is about to keep is A2UI 1.0,
// valid against the published A2UI 1.0 message schema and Exo's catalog. Shared by both page stores: the surface's page
// admission (legacy/surface/src/page-admission.ts) and the owner's page store (src/pages.ts). The owner build bundles this
// module, its validator and the schema files into dist/page-schema.js, so relocated owner modules need no node_modules.
import {Ajv2020,type ErrorObject,type ValidateFunction} from 'ajv/dist/2020.js';
import {messageSchema,commonTypes} from '../legacy/surface/src/published-schema.ts';
import {exoApiCatalog} from '../legacy/surface/src/exo-catalog.ts';

const BASE='https://a2ui.org/specification/v1_0/';
let ajv:Ajv2020|undefined,check:ValidateFunction|undefined;
function published(){
 if(ajv&&check)return {ajv,check};
 ajv=new Ajv2020({strict:false,allErrors:true,logger:false});
 ajv.addSchema(commonTypes,`${BASE}common_types.json`);
 ajv.addSchema({...exoApiCatalog.toJson(),$id:`${BASE}catalog.json`});
 check=ajv.compile(messageSchema);return {ajv,check};
}
const record=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
// Why a message failed, in words Exo can act on: the first component that fails its own type's schema in Exo's catalog (the
// message schema only says which of the component types it matched none of), else the message's deepest error.
function reason(a:Ajv2020,m:unknown,errors:readonly ErrorObject[]):string{
 const components=record(m)&&record(m['updateComponents'])&&Array.isArray(m['updateComponents']['components'])?m['updateComponents']['components']:[];
 for(const[i,c]of components.entries()){
  const type=record(c)?c['component']:undefined;
  if(typeof type!=='string'||!exoApiCatalog.components.has(type))return `component ${String(i+1)} is of no type in Exo's catalog`;
  const one=a.compile({allOf:[{$ref:`${BASE}common_types.json#/$defs/ComponentCommon`},{$ref:`${BASE}catalog.json#/components/${type}`}],unevaluatedProperties:false});
  const e=one(c)?undefined:one.errors?.[0];if(e)return `${type} ${record(c)?String(c['id']):''}${e.instancePath} ${e.message??''}`.trim();
 }
 const e=[...errors].sort((x,y)=>y.instancePath.length-x.instancePath.length)[0];
 return e?`${e.instancePath||'/'} ${e.message??''}`:'invalid';
}
/** Throws, naming the first message and why, unless every message is valid A2UI 1.0 for Exo's catalog. Call before storing. */
export function checkPageMessages(messages:readonly unknown[]):void{
 const {ajv:a,check:valid}=published();
 messages.forEach((m,i)=>{if(!valid(m))throw Error(`Page message ${String(i+1)} is not valid A2UI 1.0 for Exo's catalog: ${reason(a,m,valid.errors??[])}. Nothing was changed.`);});
}
