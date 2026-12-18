// Page messages (spec page-messages): every page is stored, drawn and pressed in A2UI 1.0. A message stored in A2UI v0.9 or
// v0.9.1 stays as stored and is turned into A2UI 1.0 each time it is read (ADR 0002); the turn is pure and frozen, as v0.9.1
// never changes again. Builtins only: the owner ships this as relocatable JS, and the surface runtime reads through it too.
export const A2UI_VERSION='1.0';
export const BASIC_CATALOG='https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';
const EARLIER_BASIC_CATALOG='https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json';
const EARLIER=['v0.9','v0.9.1'];
const isRecord=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
/** The JSON Pointer a data binding names, in A2UI 1.0 (`{"@path"}`) or as stored before it (`{"path"}`). */
export const boundPath=(v:unknown):string|undefined=>{if(!isRecord(v))return undefined;const p=v['@path']??v['path'];return typeof p==='string'?p:undefined;};
// A v0.9 binding, written the 1.0 way: `{path}` is `{"@path"}`; any other value keeps its shape, nested ones turned too.
function value(v:unknown):unknown{
 if(Array.isArray(v))return v.map(value);
 if(!isRecord(v))return v;
 const keys=Object.keys(v);
 if(keys.length===1&&keys[0]==='path'&&typeof v['path']==='string')return {'@path':v['path']};
 return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,value(x)]));
}
// v0.9 component mixins (accessibility, checks) are envelope keys in 1.0.
const MIXINS:Record<string,string>={accessibility:'@accessibility',checks:'@checks'};
const HEADING=/^h([1-5])$/;
/** The A2UI 1.0 component extension (`@metadata.extensions`) that keeps a v0.9 heading level whose text is bound to a value:
 *  the text stays the binding, so the heading still follows it, and the page renderer draws it as that heading. */
export const HEADING_EXTENSION='exosurface_heading';
/** The heading level a component keeps in HEADING_EXTENSION (1 to 5), if any. */
export const boundHeadingLevel=(c:unknown):number|undefined=>{const m=isRecord(c)?c['@metadata']:undefined,x=isRecord(m)?m['extensions']:undefined,l=isRecord(x)?x[HEADING_EXTENSION]:undefined;return typeof l==='number'&&Number.isInteger(l)&&l>=1&&l<=5?l:undefined;};
/** One v0.9 component as A2UI 1.0. The 1.0 basic Text has no heading variants: a heading is Markdown's, which the page's one
 *  Markdown renderer draws as a heading; a bound one keeps its level in HEADING_EXTENSION. */
function component(c:unknown):unknown{
 if(!isRecord(c))return c;
 const out:Record<string,unknown>={};
 for(const[k,v]of Object.entries(c))out[MIXINS[k]??k]=value(v);
 const level=c['component']==='Text'&&typeof c['variant']==='string'?HEADING.exec(c['variant'])?.[1]:undefined;
 if(level){
  delete out['variant'];
  if(typeof c['text']==='string')out['text']='#'.repeat(Number(level))+' '+c['text'];
  else out['@metadata']={extensions:{[HEADING_EXTENSION]:Number(level)}};
 }
 return out;
}
/** A stored page message as A2UI 1.0: an A2UI 1.0 message is returned as is; a v0.9 or v0.9.1 one is turned into 1.0 (a new
 *  object: what is stored is never rewritten). Anything else is returned unchanged for the caller's checks to refuse. */
export function currentMessage(m:unknown):unknown{
 if(!isRecord(m)||!EARLIER.includes(String(m['version'])))return m;
 const out:Record<string,unknown>={version:A2UI_VERSION};
 for(const[k,body]of Object.entries(m)){
  if(k==='version')continue;
  if(!isRecord(body)){out[k]=body;continue;}
  if(k==='createSurface'){const rest=Object.fromEntries(Object.entries(body).filter(([key])=>key!=='theme'));out[k]={...rest,...(rest['catalogId']===EARLIER_BASIC_CATALOG?{catalogId:BASIC_CATALOG}:{})};}// 1.0 has no surface theme
  else if(k==='updateComponents')out[k]={...body,components:Array.isArray(body['components'])?body['components'].map(component):body['components']};
  else out[k]={...body};
 }
 return out;
}
/** Every message of a page change or snapshot, as A2UI 1.0. */
export const currentMessages=(ms:readonly unknown[]):unknown[]=>ms.map(currentMessage);
const MD_HEADING=/^(#{1,5}) (.*)$/s;
/** A Text's heading level and words when its text is one Markdown heading, as A2UI 1.0 writes a heading. */
export function headingOf(text:unknown):{level:number;text:string}|undefined{
 const m=typeof text==='string'?MD_HEADING.exec(text):null;
 return m?.[1]&&m[2]!==undefined&&!m[2].includes('\n')?{level:m[1].length,text:m[2]}:undefined;
}
