// #321: differential against the historical parser below.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {snapshotToA2ui,surfaceSnapshot} from '../legacy/surface/src/snapshot-format.ts';
import {validateSnapshot} from '../legacy/surface/src/workspace.ts';

// The oracle: main's line reading, copied verbatim from 45d3881
// plugins/bb-plugin-exosurface/legacy/surface/src/snapshot-format.ts lines 41, 43 and 53-54 (HEAD, unescapeText, the
// attribute loop and the node's name and text), returning instead of building a tree. One change, types only: k='' (split
// always yields a first element). #340 (page-messages#acceptance-value-fidelity) changes the text alone: kept to the line's
// end, its spaces included, \n a line break and \\ a backslash.
const HEAD=/^-\s+(\/?[a-z][a-z-]*)(?:\s+"((?:[^"\\]|\\.)*)")?((?:\s*\[[^\]]*\])*)\s*(?::(?:\s(.*))?)?$/;
const unescapeText=(s:string)=>s.replace(/\\([\\n])/g,(_,c:string)=>c==='n'?'\n':'\\');
function mainLine(raw:string){
 const m=HEAD.exec(raw.trimStart());
 if(!m)throw Error('main rejects the line');
 const attrs:Record<string,string|true>={};
 for(const a of (m[3]??'').match(/\[[^\]]*\]/g)??[]){const [k='',...v]=a.slice(1,-1).split('=');attrs[k.trim()]=v.length?v.join('=').trim():true;}
 return {role:m[1],name:m[2]!==undefined?JSON.parse(`"${m[2]}"`) as string:undefined,attrs,text:m[4]?unescapeText(m[4]):undefined};
}
/** Exactly one valid JSON string (RFC 8259, as JSON.parse reads it). */
const jsonString=(s:string)=>{if(!s.startsWith('"'))return false;try{return typeof JSON.parse(s)==='string';}catch{return false;}};

/** A small deterministic generator (mulberry32), seeded: the same corpus every run. */
function random(seed:number){let a=seed;return ()=>{a=(a+0x6D2B79F5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return ((t^(t>>>14))>>>0)/4294967296;};}
const ATOMS=['Thu','AM','6',' ','  ','"','\\','\\n','\\"','\\\\','\\u005d','\\A','\\S','\\u12',']','[','\t','\u0001','=',':','] [state=next',' [x=y]'];
const STATES=['next','done','later'];

/** One timeline item line: a name or none, two or three attributes (each bare from atoms, a JSON string, maybe with raw
 *  ] and spaces around, or a flag), then a detail from atoms or none. */
function line(r:()=>number){
 const pick=<T,>(xs:readonly T[])=>xs[Math.floor(r()*xs.length)] as T;
 const run=(n:number)=>Array.from({length:1+Math.floor(r()*n)},()=>pick(ATOMS)).join('');
 const value=()=>{const k=r();if(k<0.35)return `${r()<0.3?' ':''}${JSON.stringify(run(4).replace(/\\/g,''))}${r()<0.3?' ':''}`;if(k<0.5)return pick(STATES);return run(5);};
 const attrs=Array.from({length:2+Math.floor(r()*2)},()=>{const key=pick(['when','state','x']);return r()<0.1?`[${key}]`:`[${key}=${value()}]`;});
 return `- listitem${r()<0.7?' "Inspect"':''} ${attrs.join(' ')}${r()<0.7?`: Fit ${run(4)}`:''}`;
}
const page=(item:string)=>`- region "Q" [ref=q]:\n  - list [timeline] [ref=tl]:\n    ${item}`;
const items=(src:string)=>snapshotToA2ui(src).flatMap(m=>'updateComponents' in m?m.updateComponents.components:[]).flatMap(c=>c.component==='Timeline'?c.items:[]);
const read=(item:string)=>{try{return {ok:true as const,items:items(page(item))};}catch(e){return {ok:false as const,error:(e as Error).message};}};
/** The timeline item a parsed line makes (the Timeline build in snapshot-format.ts), undefined fields dropped. */
const item=(n:ReturnType<typeof mainLine>)=>Object.fromEntries(Object.entries({label:n.name??n.text??'',when:typeof n.attrs['when']==='string'?n.attrs['when']:undefined,detail:n.name!==undefined?n.text:undefined,state:typeof n.attrs['state']==='string'?n.attrs['state']:undefined}).filter(([,v])=>v!==undefined));

void test('many quoted attributes before a malformed suffix or a bracketed time',()=>{
 const prefix='- listitem "Inspect" '+'[x="ok"] '.repeat(64);
 assert.throws(()=>items(page(prefix+'[when="unfinished')),/expected/);
 assert.deepEqual(items(page(prefix+'[when="Thu] AM"] [state=next]: Fit')),[{label:'Inspect',when:'Thu] AM',state:'next',detail:'Fit'}]);
});

void test('rule (#287 item 3): over a seeded corpus, every line reads as main read it, a value that is one valid JSON string as that string',()=>{
 const r=random(321);let compared=0,json=0,redrawn=0;
 for(let i=0;i<4000;i++){
  const l=line(r);let main;try{main=mainLine(l);}catch{main=undefined;}
  const got=read(l);
  if(main){
   // Main read the line: the same fields, each value that is one valid JSON string as JSON.parse reads it.
   const values=Object.values(main.attrs).filter((v):v is string=>typeof v==='string');
   if(values.some(jsonString))json++;
   const expected={...main,attrs:Object.fromEntries(Object.entries(main.attrs).map(([k,v])=>[k,typeof v==='string'&&jsonString(v)?JSON.parse(v) as string:v]))};
   assert.deepEqual(got,{ok:true,items:[item(expected)]},l);compared++;
   // What reads, reads back the same after Exo's outline is drawn again (when the catalog takes the page).
   let s;try{s=validateSnapshot({revision:1,messages:snapshotToA2ui(page(l))});}catch{s=undefined;}
   if(s){assert.deepEqual(items(surfaceSnapshot(s,'q')),got.items,`${l}\n${surfaceSnapshot(s,'q')}`);redrawn++;}
  }else{
   // Main refused the line: it reads only through a value that is one valid JSON string holding a raw ].
   if(got.ok)assert.match(l,/=\s*"(?:[^"\\]|\\.)*\](?:[^"\\]|\\.)*"\s*\]/,l);
  }
 }
 // The corpus reaches every kind of line: compared, some with JSON values, some drawn again.
 assert.ok(compared>1000&&json>200&&redrawn>200,`compared ${String(compared)}, with JSON values ${String(json)}, redrawn ${String(redrawn)}`);
});
