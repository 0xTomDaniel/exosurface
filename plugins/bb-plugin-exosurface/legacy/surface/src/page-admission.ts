// Page admission (spec page-messages M1): every page change is turned into A2UI 1.0 and checked against the published A2UI 1.0
// message schema and Exo's catalog before its version is stored; a change that fails is refused whole and nothing is stored.
// Server side only (the Exo extension, the owner and the plugin server): the page view never imports it.
import {Ajv2020,type ErrorObject,type ValidateFunction} from 'ajv/dist/2020.js';
import {Schemas} from '@a2ui/web_core/v1_0';
// The published schema files of the pinned @a2ui/web_core, as shipped: the message schema it exports, and the common types it
// refers to (not exported, so read from the package's own schemas folder).
import commonTypes from '../node_modules/@a2ui/web_core/src/v1_0/schemas/common_types.json' with {type:'json'};
import {currentMessages} from '../../../src/page-messages.ts';
import {exoApiCatalog} from './exo-catalog.ts';
import {applyDelta,deltaSchema,type Delta,type Snapshot} from './workspace.ts';

const BASE='https://a2ui.org/specification/v1_0/';
let ajv:Ajv2020|undefined,check:ValidateFunction|undefined;
function published(){
 if(ajv&&check)return {ajv,check};
 ajv=new Ajv2020({strict:false,allErrors:true,logger:false});
 ajv.addSchema(commonTypes,`${BASE}common_types.json`);
 ajv.addSchema({...exoApiCatalog.toJson(),$id:`${BASE}catalog.json`});
 check=ajv.compile(Schemas.A2uiMessageSchemaRaw);return {ajv,check};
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
/** Messages as A2UI 1.0, each valid against the published schema and Exo's catalog; otherwise throws naming the first that is not. */
function admitMessages(messages:readonly unknown[]):unknown[]{
 const current=currentMessages(messages),{ajv:a,check:valid}=published();
 current.forEach((m,i)=>{if(!valid(m))throw Error(`Page message ${String(i+1)} is not valid A2UI 1.0 for Exo's catalog: ${reason(a,m,valid.errors??[])}. Nothing was changed.`);});
 return current;
}
/** A page change admitted for storing: its messages in A2UI 1.0, checked, and the surface it makes. Store `delta`, never the raw change. */
export function admit(current:Snapshot|null,raw:Delta):{delta:Delta;next:Snapshot}{
 const parsed=deltaSchema.parse(raw),delta:Delta={...parsed,messages:admitMessages(parsed.messages)};
 return {delta,next:applyDelta(current,delta)};
}
