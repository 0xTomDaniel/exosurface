// Extracted from bb-plugin-exo-a2ui-spike at 981941ade8f35ccc1a96628bbc2f317370e3692a.
// Local Exosurface grammar/conversion only; NO A2UI runtime, catalogs, schemas or legacy state imports.
// Exosurface snapshot format: one line per component, modelled on Playwright's
// aria snapshot YAML (`- role "name" [attr=value]: text`, indentation = nesting,
// `- /prop: value` child lines for extra properties). The agent draws, reads,
// remembers and edits the canvas in this one language; code translates to and
// from standard A2UI for the renderer. Parsed line by line, not as YAML, so text
// after `: ` needs no quoting (use \n for a line break, \\ for a backslash, \| for a literal pipe in rows).
import {EXO_CATALOG} from './snapshot-data.ts';
import {moduleIds,moduleNodes,moduleData,atPath,isInput,MAX_SENDS,type Snapshot,type Component,type StackNode,type ListNode,type CardNode,type DisclosureNode,type TabsNode,type Message,type CreateSurface,type DataModel} from './snapshot-data.ts';
import {surfaceTitle} from './snapshot-stage.ts';
import {A2UI_VERSION,boundPath,headingOf} from './page-messages.ts';
/** A heading as A2UI 1.0 writes it: Markdown's, in a Text the page's Markdown renderer draws as a heading. */
const heading=(level:number,text:string)=>`${'#'.repeat(level)} ${text}`;

export const SNAPSHOT_FORMAT=`Exosurface snapshot format — one line per component, modelled on Playwright aria snapshots:
  - role "name" [attr] [attr=value]: inline text
Indentation (2 spaces) nests children. Quote names with JSON escaping (an attribute value may be quoted the same way: [when="Thu AM"]); text after ": " is literal to the end of the line (markdown allowed in text and notes; spaces kept as written, \\n for a line break, \\\\ for a backslash). [ref=id] gives a stable id (letters, digits, _ -); refs are unique within a page and are how you edit later. Lines you write without a ref get one assigned (you'll see it in the surface outline). "- /prop: value" child lines set extra properties.
One page per top-level line:  - region "Page title" [ref=page_id]:
Roles:
  heading "Text" [level=1|2|3]                     (default level 2)
  text: Paragraph (markdown)          text [caption]: Small print
  group:  (vertical stack)   group [layout=row]:  (side by side)   article "Optional title":  (card)
  group "Title" [collapsible] [expanded]:  - /summary: one line   (disclosure; children hidden until opened)
  separator
  list:  - listitem: Item text   (children allowed under a listitem)
  list [timeline]:  - listitem "Label" [when=Sep 20] [state=done|now|next|later|blocked]: optional detail
  list [flow] [direction=right|down]:  - listitem "Label" [ref=a] [to=b,c] [tone=…]: optional detail
  tablist:  - tab "Title":  (children = panel content)
Read-only: you read more than you can write. tab "Title" [follows=input_ref] [readonly]: the title follows that input; keep the line as read. A "# incomplete read" line names a part the format cannot show, kept only through edits to other blocks. A change that would lose either is refused and nothing changes.
  note "Optional title" [tone=note|decision|caution|good]: Text (markdown)
  meter "Label" [tone=…] [progress=0..1]: Value      with optional child  - /detail: one line
  table "Caption" [highlight=column index]:  - row [header]: A | B | C   then  - row [tone=…]: a | b | c   (≤6 columns, ≤14 rows)
  figure "Caption" [chart=bar|line] [unit=…] [max=…]:  - row [tone=…]: Label | number | optional note   (≤16 rows; the chart's data, like an accessible data table)
  textbox "Label" [ref=id] [multiline]: current value
  checkbox "Label" [ref=id] [checked]
  slider "Label" [ref=id] [min=0] [max=10]: current number
  radiogroup "Label" [ref=id] [chips]:  - radio "Option" [checked] [value=opt]   (pick one)
  listbox "Label" [ref=id] [chips]:  - option "Option" [selected] [value=opt]   (pick several)
  button "Label" [ref=id] [action=event_name] [primary|borderless] [sends=input_ref,…]   (sends the named inputs' current values, ≤24; inputs are saved as the person edits them, so sends is optional)
tone ∈ neutral|accent|good|caution|risk. Bounds: 64 components per page, depth 8.`;

export interface Line {depth:number;role:string;name?:string|undefined;attrs:Record<string,string|true>;text?:string|undefined;children:Line[];at:number}
const HEAD=/^-\s+(\/?[a-z][a-z-]*)(?:\s+"((?:[^"\\]|\\.)*)")?/;
// Attribute values: the surface copy's rule (legacy/surface/src/snapshot-format.ts, #321), a whole quoted value read as JSON.
// Prefer the original boundaries (first ]). Only retry a rejected line with quoted brackets allowed.
function fields(line:string,start:number,quoted:boolean){
 const attrs:Record<string,string|true>={};
 const key=/\s*\[([^\]=]*)([=\]])/y, string=/\s*("(?:[^"\\]|\\.)*")\s*\]/y;
 let at=start;
 for(;;){
  key.lastIndex=at;
  const match=key.exec(line);
  if(!match)break;
  const name=(match[1]??'').trim();at=key.lastIndex;
  if(['__proto__','constructor','prototype'].includes(name))throw Error('Forbidden attribute');
  if(match[2]===']'){attrs[name]=true;continue;}
  const end=line.indexOf(']',at);
  if(end<0)return;
  string.lastIndex=at;
  const token=quoted?string.exec(line):null;
  const bare=line.slice(at,end).trim();
  const value=token?.[1]??bare;
  if(value.startsWith('"')&&value.endsWith('"')){
   try{
    attrs[name]=String(JSON.parse(value));
    at=token?string.lastIndex:end+1;
    continue;
   }catch{/* Invalid escapes and partial strings are bare text. */}
  }
  attrs[name]=bare;at=end+1;
 }
 const tail=/\s*(?::(?:\s(.*))?)?$/y;
 tail.lastIndex=at;
 const suffix=tail.exec(line);
 return suffix?{attrs,text:suffix[1]}:undefined;
}
const ID=/^[a-zA-Z0-9_-]{1,80}$/;
// Text is literal to the line's end, its spaces included; \n is a line break and \\ a backslash, so a typed backslash-n reads back as typed.
const unescapeText=(s:string)=>s.replace(/\\([\\n])/g,(_,c:string)=>c==='n'?'\n':'\\');
const escapeText=(s:string)=>s.replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n');
// A value that would not read back as itself bare (a quote, bracket, backslash, control character, outer space, empty).
const UNSAFE_BARE=/^$|^\s|\s$|["[\]\\\u0000-\u001f\u2028\u2029]/;

export function parseLines(src:string,base=0):Line[]{
 if(new TextEncoder().encode(src).length>128*1024)throw Error('Snapshot text exceeds 128KiB; nothing changed');
 if(src.split('\n').length>1024)throw Error('Snapshot exceeds 1024 lines; nothing changed');
 const roots:Line[]=[],stack:Line[]=[];
 src.replace(/\r/g,'').split('\n').forEach((raw,i)=>{
  if(!raw.trim()||raw.trim().startsWith('#'))return;
  if(raw.length>8192)throw Error('Snapshot line exceeds 8192 characters; nothing changed');
  const line=raw.trimStart(),indent=/^ */.exec(raw)![0].length,m=HEAD.exec(line);
  if(indent>16||indent%2)throw Error('Snapshot indentation exceeds depth8 or is not two-space aligned');
  const rest=m&&(fields(line,m[0].length,false)??fields(line,m[0].length,true));
  if(!m||!rest)throw Error(`line ${String(base+i+1)}: expected "- role \\"name\\" [attrs]: text", got: ${raw.trim().slice(0,80)}`);
  const node:Line={depth:indent,role:m[1]??'',name:m[2]!==undefined?String(JSON.parse(`"${m[2]}"`)):undefined,attrs:rest.attrs,text:rest.text?unescapeText(rest.text):undefined,children:[],at:base+i+1};
  while(stack.length&&stack.at(-1)!.depth>=indent)stack.pop();
  (stack.length?stack.at(-1)!.children:roots).push(node);stack.push(node);
 });
 return roots;
}

/** Lines back to text (canonical attribute order: ref first). */
export function formatLines(lines:Line[],depth=0):string{
 return lines.map(n=>{
  const attrs=Object.entries(n.attrs).sort(([a],[b])=>a==='ref'?-1:b==='ref'?1:0).map(([k,v])=>v===true?`[${k}]`:`[${k}=${UNSAFE_BARE.test(v)?JSON.stringify(v).replace(/\]/g,'\\u005d'):v}]`).join(' ');
  const head=`${'  '.repeat(depth)}- ${n.role}${n.name!==undefined?' '+JSON.stringify(n.name):''}${attrs?' '+attrs:''}`;
  const tail=n.text!==undefined?`: ${escapeText(n.text)}`:n.children.length?':':'';
  return head+tail+(n.children.length?'\n'+formatLines(n.children,depth+1):'');
 }).join('\n');
}

const num=(v:unknown,at:number,what:string)=>{const n=Number(String(v).replace(/[,\s]/g,''));if(!Number.isFinite(n))throw Error(`line ${String(at)}: ${what} must be a number, got ${v}`);return n;};
const cells=(t:string|undefined)=>(t??'').split(/(?<!\\)\|/).map(s=>s.trim().replace(/\\\|/g,'|'));
const joinCells=(c:string[])=>c.map(s=>String(s).replace(/\|/g,'\\|')).join(' | ');
const prop=(n:Line,key:string)=>n.children.find(c=>c.role===`/${key}`)?.text;
const tone=(n:Line)=>typeof n.attrs["tone"]==='string'?n.attrs["tone"]:undefined;
const clean=<T extends object>(o:T)=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined)) as {[K in keyof T]:Exclude<T[K],undefined>};
const L=(role:string,o:Partial<Line>={}):Line=>({depth:0,role,attrs:{},children:[],at:0,...o});
// A read-only title written back as read: it follows the input it names (where the page puts that input), or the value at a path.
const followed=(k:Line)=>{const f=k.attrs["follows"];return typeof f==='string'&&k.attrs["readonly"]?{'@path':f.startsWith('/')?f:`/${f}`}:undefined;};
const optionValue=(label:string)=>label.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'').slice(0,60)||'option';

interface Built {sid:string;title?:string|undefined;components:Component[];data:DataModel}
/** One region line → one surface (components root-first, data). Helper nodes get ids derived
 *  from their parent (`<id>__label`, `<id>__body`, …) so translation is deterministic. */
export function buildSurface(region:Line):Built{
 if(region.role!=='region')throw Error(`line ${String(region.at)}: top-level lines must be pages (region lines)`);
 const sid=String(region.attrs["ref"]??'');if(!ID.test(sid)||['__proto__','constructor','prototype'].includes(sid))throw Error(`line ${String(region.at)}: region needs [ref=page_id]`);
 const components:Component[]=[],data:DataModel={},used=new Set<string>(['root']);let auto=0;
 const claim=(v:string,at:number)=>{if(!ID.test(v)||['__proto__','constructor','prototype'].includes(v))throw Error(`line ${String(at)}: bad ref ${v}`);if(used.has(v))throw Error(`line ${String(at)}: duplicate ref ${v}`);used.add(v);return v;};
 const id=(n:Line,hint:string)=>{if(typeof n.attrs["ref"]==='string')return claim(n.attrs["ref"],n.at);let v;do v=`${hint}${String(++auto)}`;while(used.has(v)||steps.has(v));return claim(v,n.at);};
 // A ref assigned to a line Exo wrote without one skips every flow step's ref on the page, so it names one thing.
 const steps=new Set<string>(),walk=(ls:Line[]):void=>{for(const k of ls){if(k.role==='list'&&k.attrs["flow"]!==undefined)k.children.filter(c=>c.role==='listitem').forEach((c,j)=>steps.add(typeof c.attrs["ref"]==='string'?c.attrs["ref"]:`n${String(j+1)}`));walk(k.children);}};walk(region.children);
 const kids=(ls:Line[])=>ls.filter(k=>!k.role.startsWith('/'));
 const stack=(i:string,ls:Line[],layout:'Column'|'Row'='Column')=>{claim(i,0);const c:StackNode={id:i,component:layout,children:[]};components.push(c);c.children=kids(ls).map(build);return i;};
 const titled=(name:string|undefined,owner:string,ls:Line[])=>name!==undefined?[L('heading',{name,attrs:{ref:`${owner}__title`,level:'3'}}),...ls]:ls;
 const build=(n:Line):string=>{
  const a=n.attrs;
  switch(n.role){
   case 'heading':{const i=id(n,'h');components.push({id:i,component:'Text',text:heading(Math.min(3,Math.max(1,Number(a["level"]??2))),n.name??n.text??'')});return i;}
   case 'text':case 'paragraph':{const i=id(n,'t');components.push(clean({id:i,component:'Text',text:n.text??n.name??'',variant:a["caption"]?'caption':undefined}));return i;}
   case 'separator':{const i=id(n,'d');components.push({id:i,component:'Divider'});return i;}
   case 'article':{const i=id(n,'c'),c:CardNode={id:i,component:'Card',child:''};components.push(c);c.child=stack(`${i}__body`,titled(n.name,i,n.children));return i;}
   case 'group':{
    if(a["collapsible"]||'expanded' in a){const i=id(n,'x'),c:DisclosureNode=clean({id:i,component:'Disclosure',title:n.name??'Details',summary:prop(n,'summary'),open:a["expanded"]===true||a["expanded"]==='true',child:''});components.push(c);c.child=stack(`${i}__body`,n.children);return i;}
    const i=id(n,'g'),c:StackNode={id:i,component:a["layout"]==='row'?'Row':'Column',children:[]};components.push(c);c.children=kids(titled(n.name,i,n.children)).map(build);return i;}
   case 'list':{
    const items=n.children.filter(k=>k.role==='listitem');
    if(a["timeline"]){const i=id(n,'tl');components.push({id:i,component:'Timeline',items:items.map(k=>clean({label:k.name??k.text??'',when:typeof k.attrs["when"]==='string'?k.attrs["when"]:undefined,detail:k.name!==undefined?k.text:undefined,state:typeof k.attrs["state"]==='string'?k.attrs["state"]:undefined}))});return i;}
    if(a["flow"]){const i=id(n,'fl'),nodes=items.map((k,j)=>({id:typeof k.attrs["ref"]==='string'?k.attrs["ref"]:`n${String(j+1)}`,k}));
     components.push(clean({id:i,component:'Flow',caption:n.name,direction:typeof a["direction"]==='string'?a["direction"]:undefined,nodes:nodes.map(({id,k})=>clean({id,label:k.name??k.text??'',detail:k.name!==undefined?k.text:undefined,tone:tone(k)})),edges:nodes.flatMap(({id,k})=>typeof k.attrs["to"]==='string'?k.attrs["to"].split(',').map(t=>({from:id,to:t.trim()})):[])}));return i;}
    const i=id(n,'l'),c:ListNode={id:i,component:'List',children:[]};
    const wrap:StackNode|null=n.name!==undefined?{id:`${i}__wrap`,component:'Column',children:[]}:null;
    if(wrap){claim(wrap.id,n.at);components.push(wrap);}
    components.push(c);
    if(wrap){claim(`${i}__title`,n.at);components.push({id:`${i}__title`,component:'Text',text:heading(3,n.name??'')});wrap.children=[`${i}__title`,i];}
    c.children=items.map((k,j)=>{const item=`${i}__item${String(j+1)}`;
     if(!k.children.length){claim(item,k.at);components.push({id:item,component:'Text',text:k.text??k.name??''});return item;}
     return stack(item,[...(k.text?[L('text',{text:k.text,attrs:{ref:`${item}__text`}})]:[]),...k.children]);});
    return wrap?.id??i;}
   case 'tablist':{const i=id(n,'tabs'),c:TabsNode={id:i,component:'Tabs',tabs:[]};components.push(c);c.tabs=n.children.filter(k=>k.role==='tab').map((k,j)=>({title:followed(k)??k.name??k.text??'Tab',child:stack(`${i}__tab${String(j+1)}`,k.children)}));return i;}
   case 'note':{const i=id(n,'n'),text=[n.text,...n.children.filter(k=>k.role==='text').map(k=>k.text)].filter(Boolean).join('\n\n');components.push(clean({id:i,component:'Callout',title:n.name,tone:typeof a["tone"]==='string'?a["tone"]:undefined,text}));return i;}
   case 'meter':{const i=id(n,'m');components.push(clean({id:i,component:'Metric',label:n.name??'',value:n.text??'',detail:prop(n,'detail'),tone:tone(n),progress:a["progress"]!==undefined?num(a["progress"],n.at,'progress'):undefined}));return i;}
   case 'table':{const i=id(n,'tb'),rows=n.children.filter(k=>k.role==='row'),head=rows.find(r=>r.attrs["header"])??rows[0];
    components.push(clean({id:i,component:'Table',caption:n.name,columns:cells(head?.text),rows:rows.filter(r=>r!==head).map(r=>clean({cells:cells(r.text),tone:tone(r)})),highlightColumn:a["highlight"]!==undefined?num(a["highlight"],n.at,'highlight'):undefined}));return i;}
   case 'figure':{const i=id(n,'ch'),rows=[...n.children,...n.children.filter(k=>k.role==='table').flatMap(k=>k.children)].filter(k=>k.role==='row'&&!k.attrs["header"]);
    const points=rows.filter(r=>Number.isFinite(Number(cells(r.text)[1]?.replace(/[,\s$%]/g,'')))).map(r=>{const [label,value,note]=cells(r.text);return clean({label,value:num((value??'').replace(/[$%]/g,''),r.at,'chart value'),note:note||undefined,tone:tone(r)});});
    components.push(clean({id:i,component:'Chart',kind:a["chart"]==='line'?'line' as const:'bar' as const,caption:n.name,unit:typeof a["unit"]==='string'?a["unit"]:undefined,max:a["max"]!==undefined?num(a["max"],n.at,'max'):undefined,points}));return i;}
   case 'textbox':{const i=id(n,'in');data[i]=n.text??'';components.push({id:i,component:'TextField',label:n.name??'',value:{'@path':`/${i}`},variant:a["multiline"]?'longText':'shortText'});return i;}
   case 'checkbox':{const i=id(n,'cb');data[i]=a["checked"]===true||a["checked"]==='true';components.push({id:i,component:'CheckBox',label:n.name??'',value:{'@path':`/${i}`}});return i;}
   case 'slider':{const i=id(n,'sl'),min=num(a["min"]??0,n.at,'min'),max=num(a["max"]??10,n.at,'max');data[i]=n.text!==undefined?num(n.text,n.at,'slider value'):min;components.push({id:i,component:'Slider',label:n.name??'',min,max,value:{'@path':`/${i}`}});return i;}
   case 'radiogroup':case 'listbox':{const i=id(n,'ch'),opts=n.children.filter(k=>k.role==='radio'||k.role==='option');
    const options=opts.map(k=>({label:k.name??k.text??'',value:typeof k.attrs["value"]==='string'?k.attrs["value"]:optionValue(k.name??k.text??'')}));
    data[i]=opts.flatMap((k,j)=>{const o=options[j];return o&&(k.attrs["checked"]||k.attrs["selected"])?[o.value]:[];});
    components.push({id:i,component:'ChoicePicker',label:n.name??'',options,value:{'@path':`/${i}`},variant:n.role==='radiogroup'?'mutuallyExclusive':'multipleSelection',displayStyle:a["chips"]?'chips':'checkbox'});return i;}
   case 'button':{const i=id(n,'b'),label=claim(`${i}__label`,n.at);components.push({id:label,component:'Text',text:n.name??n.text??'OK'});
    const sends=typeof a["sends"]==='string'?a["sends"].split(',').map(s=>s.trim()).filter(Boolean):[];
    if(sends.length>MAX_SENDS)throw Error(`line ${String(n.at)}: button "${n.name??i}" sends ${String(sends.length)} inputs; at most ${String(MAX_SENDS)}. Inputs are saved as the person edits them, so send only the ones the button is about, or none.`);
    components.push({id:i,component:'Button',child:label,variant:a["primary"]?'primary':a["borderless"]?'borderless':'default',action:{event:{name:typeof a["action"]==='string'?a["action"]:i,context:Object.fromEntries(sends.map(s=>[s,{'@path':`/${s}`}]))}}});return i;}
   default:throw Error(`line ${String(n.at)}: unknown role "${n.role}"`);
  }
 };
 // The region name titles the surface; rendered only when the surface doesn't open with its own heading.
 const first=kids(region.children)[0],body=region.name!==undefined&&first?.role!=='heading'?[L('heading',{name:region.name,attrs:{ref:`${sid}__title`,level:'2'}}),...region.children]:region.children;
 const root:StackNode={id:'root',component:'Column',children:[]};components.push(root);root.children=kids(body).map(build);
 components.sort((x,y)=>x.id==='root'?-1:y.id==='root'?1:0);
 if(components.length>64)throw Error(`page ${sid}: ${String(components.length)} components exceeds 64`);
 return {sid,title:region.name,components,data};
}

const create=(sid:string):CreateSurface=>({version:A2UI_VERSION,createSurface:{surfaceId:sid,catalogId:EXO_CATALOG}});
const surfaceMessages=(b:Built,data:DataModel):Message[]=>[create(b.sid),{version:A2UI_VERSION,updateComponents:{surfaceId:b.sid,components:b.components}},{version:A2UI_VERSION,updateDataModel:{surfaceId:b.sid,path:'/',value:data}}];

/** Translate a snapshot (one or more complete surfaces) to A2UI messages for an empty canvas. */
export function snapshotToA2ui(src:string):Message[]{
 const regions=parseLines(src);if(!regions.length)throw Error('Snapshot has no page (region line)');
 return regions.flatMap(r=>{const b=buildSurface(r);return surfaceMessages(b,b.data);});
}

// ---------- A2UI → snapshot (reading direction) ----------
// Bound values are the input model's primitives (DataModel); anything else reads as empty.
const show=(v:unknown)=>typeof v==='string'||typeof v==='number'||typeof v==='boolean'?String(v):'';
const literal=(v:unknown,data:unknown)=>{const path=boundPath(v);return typeof v==='string'?v:typeof v==='number'?String(v):path!==undefined?show(atPath(data,path)):'';};
/** One committed surface as snapshot lines (refs = component ids; values = current data). */
export function surfaceLines(s:Snapshot,sid:string):Line{
 const nodes=new Map(moduleNodes(s,sid).map(n=>[n.id,n])),data=moduleData(s,sid);
 const inputByPath=new Map<string,string>();for(const n of nodes.values())if(isInput(n)&&n.value['@path'])inputByPath.set(n.value['@path'],n.id);
 const childIds=(id:string)=>{const n=nodes.get(id);return n&&'children' in n?n.children:undefined;};
 const ref=(id:string):Record<string,string|true>=>id.includes('__')?{}:{ref:id};
 const children=(ids:string[]=[])=>ids.flatMap(c=>{const n=nodes.get(c);return n?[line(n)]:[];});
 const inline=(id:string|undefined)=>{const n=id?nodes.get(id):undefined;return n&&n.component==='Column'?children(n.children):n?[line(n)]:[];};
 const line=(n:Component):Line=>{
  const r=ref(n.id),kind:string=n.component;
  switch(n.component){
   case 'Text':{const t=literal(n.text,data),v=n.variant,h=v===undefined?headingOf(t):undefined;
    if(h&&h.level<=3)return L('heading',{name:h.text,attrs:{...r,...(h.level!==2?{level:String(h.level)}:{})}});
    return L('text',{text:t,attrs:{...r,...(v==='caption'?{caption:true as const}:{})}});}
   case 'Divider':return L('separator',{attrs:r});
   case 'Row':case 'Column':{
    const kids=children(n.children),title=kids[0]?.attrs["ref"]===undefined&&kids[0]?.role==='heading'&&String(n.children[0]).endsWith('__title')?kids.shift()!.name:undefined;
    if(n.id.endsWith('__wrap')){const list=kids.find(k=>k.role==='list');if(list){list.name=title;return list;}}
    return L('group',{name:title,attrs:{...r,...(n.component==='Row'?{layout:'row'}:{})},children:kids});}
   case 'Card':{const body=inline(n.child),title=body[0]?.role==='heading'&&String(childIds(n.child)?.[0]).endsWith('__title')?body.shift()!.name:undefined;return L('article',{name:title,attrs:r,children:body});}
   case 'List':return L('list',{attrs:r,children:n.children.flatMap(c=>{const k=nodes.get(c);if(!k)return [];
    if(k.component==='Text')return [L('listitem',{text:literal(k.text,data)})];
    const inner=k.component==='Column'?children(k.children):[line(k)],lead=inner[0]?.role==='text'&&String(childIds(c)?.[0]).endsWith('__text')?inner.shift()!.text:undefined;
    return [L('listitem',{text:lead,children:inner})];})});
   // A title that follows a value reads as that value, what it follows and read-only (M8).
   case 'Tabs':return L('tablist',{attrs:r,children:n.tabs.map(t=>{const path=typeof t.title==='string'?undefined:t.title['@path'];
    return L('tab',{...(typeof t.title==='string'?{name:t.title}:path!==undefined?{name:valueOf(data,path),attrs:{follows:inputByPath.get(path)??path,readonly:true as const}}:{}),children:inline(t.child)});})});
   case 'Callout':return L('note',{name:n.title,text:literal(n.text,data),attrs:{...r,...(n.tone?{tone:n.tone}:{})}});
   case 'Metric':return L('meter',{name:n.label,text:n.value,attrs:{...r,...(n.tone?{tone:n.tone}:{}),...(n.progress!==undefined?{progress:String(n.progress)}:{})},children:n.detail?[L('/detail',{text:n.detail})]:[]});
   case 'Timeline':return L('list',{attrs:{...r,timeline:true},children:n.items.map(i=>L('listitem',{name:i.label,text:i.detail,attrs:clean({when:i.when,state:i.state})}))});
   case 'Flow':return L('list',{name:n.caption,attrs:{...r,flow:true,...(n.direction?{direction:n.direction}:{})},children:n.nodes.map(x=>{const to=n.edges.filter(e=>e.from===x.id).map(e=>e.to);return L('listitem',{name:x.label,text:x.detail,attrs:clean({ref:x.id,to:to.length?to.join(','):undefined,tone:x.tone})});})});
   case 'Table':return L('table',{name:n.caption,attrs:{...r,...(n.highlightColumn!==undefined?{highlight:String(n.highlightColumn)}:{})},children:[L('row',{attrs:{header:true},text:joinCells(n.columns)}),...n.rows.map(x=>L('row',{attrs:clean({tone:x.tone}),text:joinCells(x.cells)}))]});
   case 'Chart':return L('figure',{name:n.caption,attrs:clean({...r,chart:n.kind,unit:n.unit,max:n.max!==undefined?String(n.max):undefined}),children:n.points.map(p=>L('row',{attrs:clean({tone:p.tone}),text:joinCells([p.label,String(p.value),...(p.note?[p.note]:[])])}))});
   case 'Disclosure':return L('group',{name:n.title,attrs:{...r,collapsible:true,...(n.open?{expanded:true as const}:{})},children:[...(n.summary?[L('/summary',{text:n.summary})]:[]),...inline(n.child)]});
   case 'TextField':return L('textbox',{name:literal(n.label,data),text:show(atPath(data,n.value['@path']))||undefined,attrs:{...r,...(n.variant==='longText'?{multiline:true as const}:{})}});
   case 'CheckBox':return L('checkbox',{name:literal(n.label,data),attrs:{...r,...(atPath(data,n.value['@path'])===true?{checked:true as const}:{})}});
   case 'Slider':return L('slider',{name:literal(n.label,data),text:show(atPath(data,n.value['@path'])),attrs:{...r,min:String(n.min),max:String(n.max)}});
   case 'ChoicePicker':{const picked=atPath(data,n.value['@path']),sel:unknown[]=Array.isArray(picked)?picked:[picked],single=n.variant==='mutuallyExclusive';
    return L(single?'radiogroup':'listbox',{name:literal(n.label,data),attrs:{...r,...(n.displayStyle==='chips'?{chips:true as const}:{})},children:n.options.map(o=>L(single?'radio':'option',{name:literal(o.label,data),attrs:{...(sel.includes(o.value)?{[single?'checked':'selected']:true as const}:{}),value:o.value}}))});}
   case 'Button':{const c=nodes.get(n.child),label=literal(c&&'text' in c?c.text:undefined,data),e=n.action.event,sends=Object.values(e.context).flatMap(v=>{const input=v['@path']?inputByPath.get(v['@path']):undefined;return input!==undefined?[input]:[];});
    return L('button',{name:label,attrs:clean({...r,action:e.name&&e.name!==n.id?e.name:undefined,...(n.variant==='primary'?{primary:true as const}:n.variant==='borderless'?{borderless:true as const}:{}),sends:sends.length?sends.join(','):undefined})});}
   default:return L('text',{text:`(${kind})`,attrs:r});
  }
 };
 // Title once: from our own title helper, else omitted when the surface opens with its own heading.
 const rootKids=children(childIds('root')),title=rootKids[0]?.role==='heading'&&String(childIds('root')?.[0]).endsWith('__title')?rootKids.shift()!.name:rootKids[0]?.role==='heading'?undefined:surfaceTitle(moduleNodes(s,sid),sid);
 return L('region',{name:title,attrs:{ref:sid},children:rootKids});
}
export const surfaceSnapshot=(s:Snapshot,sid:string)=>formatLines([surfaceLines(s,sid)]);

// ---------- read-only relationships (spec page-messages M8) ----------
const valueOf=(data:unknown,path:string)=>{try{return show(atPath(data,path));}catch{return '';}};
/** Each tab title of a page that follows a value, by its block and what it follows: what Exo can read but not write. */
function readOnly(nodes:readonly Component[],data:unknown){
 const byPath=new Map<string,string>();for(const n of nodes)if(isInput(n))byPath.set(n.value['@path'],n.id);
 const held=new Map<string,string>();
 for(const n of nodes)if(n.component==='Tabs')n.tabs.forEach((t,i)=>{if(typeof t.title==='string')return;const path=t.title['@path'],input=byPath.get(path);
  held.set(`${n.id}|${input??path}`,`tab ${JSON.stringify(valueOf(data,path))} (tab ${String(i+1)} of block ${n.id}) has a title that follows ${input!==undefined?`input ${input}`:`the value at ${path}`}`);});
 return held;
}
/** Refuses a change of page sid that would lose a read-only relationship, or add one Exo cannot write. */
function keepReadOnly(sid:string,was:readonly Component[],wasData:unknown,now:readonly Component[],nowData:unknown){
 const before=readOnly(was,wasData),after=readOnly(now,nowData);
 for(const[k,what]of before)if(!after.has(k))throw Error(`Page ${sid}: ${what}, a read-only relationship Exo cannot write. This change would replace it with its current value, so nothing was changed. Write that tab back as read, with its [follows] and [readonly], or change only the other blocks by ref.`);
 for(const[k,what]of after)if(!before.has(k))throw Error(`Page ${sid}: ${what}; a title that follows a value is read-only and Exo cannot write one, so nothing was changed. Give the tab a plain title.`);
}
/** One committed version of a page by its identity, the page's ref and the revision whose committed change made it (spec
 *  page-messages M7, M9), from the committed revisions of the pages: the complete page as it was then, whatever came after.
 *  Every committed change to a page makes a version, even one that reads the same as the last. */
export function readVersion(revisions:readonly ({revision:number;snapshot:Snapshot;changed?:readonly string[]}|{revision:number;unreadable:string})[],page:string,revision:number):string{
 const hit=revisions.find(r=>r.revision===revision);if(hit&&'unreadable' in hit)throw Error(hit.unreadable);
 const mine=revisions.flatMap(r=>'snapshot' in r&&moduleIds(r.snapshot).includes(page)&&(r.changed?.includes(page)??true)?[r]:[]),v=mine.find(x=>x.revision===revision);
 if(!v)throw Error(mine.length?`No version ${String(revision)} of page ${page}; its versions: ${mine.map(x=>String(x.revision)).join(', ')}`:`No page ${page} in the page history`);
 return surfaceSnapshot(v.snapshot,page);
}

// ---------- edits by ref ----------
export interface Edit {surface:string;ref:string;op:'replace'|'insertAfter'|'insertInto'|'remove';lines?:string}
// A flow step's ref is not a block's: one assigned to a step may also name a block, and an edit by that ref means the block.
const flowStep=(parent:Line|null)=>parent?.role==='list'&&parent.attrs["flow"]!==undefined;
function find(lines:Line[],ref:string,parent:Line|null=null,steps=false):{list:Line[];index:number;node:Line}|null{
 for(const [i,n] of lines.entries()){if(n.attrs["ref"]===ref&&steps===flowStep(parent))return {list:lines,index:i,node:n};const hit=find(n.children,ref,n,steps);if(hit)return hit;}
 return null;
}
export function applyEdits(region:Line,edits:Edit[]):Line{
 const root=structuredClone(region);
 for(const e of edits){
  const hit=e.ref===root.attrs["ref"]?{list:[root],index:0,node:root}:find(root.children,e.ref)??find(root.children,e.ref,null,true);if(!hit)throw Error(`No ref ${e.ref} in page ${e.surface}`);
  const fresh=e.op==='remove'?[]:parseLines(e.lines??'');if(e.op!=='remove'&&!fresh.length)throw Error(`Edit ${e.op} on ${e.ref} needs lines`);
  if(e.op==='replace'){if(hit.node===root){const [page]=fresh;if(fresh.length!==1||page?.role!=='region')throw Error('Replacing a page needs one region line');Object.assign(root,page);}else hit.list.splice(hit.index,1,...fresh);}
  else if(e.op==='insertAfter'){if(hit.node===root)throw Error('Insert after a page: draw a new page instead');hit.list.splice(hit.index+1,0,...fresh);}
  else if(e.op==='insertInto')hit.node.children.push(...fresh);
  else{if(hit.node===root)throw Error('Remove a page with delete');hit.list.splice(hit.index,1);}
 }
 return root;
}

// ---------- one call → one A2UI delta ----------
const isDefault=(v:unknown)=>v===''||v===false||(Array.isArray(v)&&!v.length)||v===undefined;
/** Messages that (re)draw surfaces, apply edits and delete surfaces against the committed canvas.
 *  A redrawn surface keeps the person's input values by component id when the new line leaves them at default. */
export function changeMessages(current:Snapshot|null,args:{snapshot?:string;edits?:Edit[];delete?:string[]},history?:(surface:string)=>Snapshot|null){
 const existing=new Set(current?moduleIds(current):[]),messages:Message[]=[],drawn:string[]=[],edited:string[]=[];
 const replace=(b:Built,source:Snapshot|null)=>{
  let data=b.data;
  if(current&&existing.has(b.sid)){
   const old=moduleData(current,b.sid),oldNodes=new Map(moduleNodes(current,b.sid).map(n=>[n.id,n]));data={...b.data};
   for(const n of b.components)if(isInput(n)&&n.value['@path']){const o=oldNodes.get(n.id);if(o&&isInput(o)&&o.value['@path']&&o.component===n.component&&isDefault(data[n.id])){const v=atPath(old,o.value['@path']);if(v!==undefined)data[n.id]=v;}}
   messages.push({version:A2UI_VERSION,deleteSurface:{surfaceId:b.sid}});
  }
  keepReadOnly(b.sid,source?moduleNodes(source,b.sid):[],source?moduleData(source,b.sid):undefined,b.components,data);
  messages.push(...surfaceMessages(b,data));existing.add(b.sid);
 };
 for(const r of args.snapshot?parseLines(args.snapshot):[]){const b=buildSurface(r);if(drawn.includes(b.sid))throw Error(`Page ${b.sid} drawn twice`);replace(b,current&&existing.has(b.sid)?current:null);drawn.push(b.sid);}
 const bySurface=new Map<string,Edit[]>();for(const e of args.edits??[])bySurface.set(e.surface,[...(bySurface.get(e.surface)??[]),e]);
 for(const [sid,edits] of bySurface){
  // A surface from history is reopened by editing it: it comes back as the current version.
  const source=current&&moduleIds(current).includes(sid)?current:history?.(sid)??null;
  if(!source)throw Error(`No page ${sid} on the surface or in its history`);if(drawn.includes(sid))throw Error(`Page ${sid} is both redrawn and edited; do one`);
  const region=applyEdits(surfaceLines(source,sid),edits);if(region.attrs["ref"]!==sid)throw Error('An edit cannot change a page ref');replace(buildSurface(region),source);edited.push(sid);
 }
 for(const sid of args.delete??[]){if(!existing.has(sid))throw Error(`No page ${sid} to delete`);messages.push({version:A2UI_VERSION,deleteSurface:{surfaceId:sid}});existing.delete(sid);}
 if(!messages.length)throw Error('Nothing to change: give snapshot, edits or delete');
 return {messages,drawn,edited,deleted:args.delete??[]};
}
