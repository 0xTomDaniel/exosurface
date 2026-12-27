// Exosurface snapshot format: one line per component, modelled on Playwright's
// aria snapshot YAML (`- role "name" [attr=value]: text`, indentation = nesting,
// `- /prop: value` child lines for extra properties). The agent draws, reads,
// remembers and edits the canvas in this one language; code translates to and
// from standard A2UI for the renderer. Parsed line by line, not as YAML, so text
// after `: ` needs no quoting (use \n for a line break, \\ for a backslash, \| for a literal pipe in rows).
import {EXO_CATALOG} from './exo-catalog.ts';
import {LIMITS} from './catalog-limits.ts';
import {moduleIds,moduleNodes,moduleData,atPath,checkPath,boundPath,offeredContext,prop as member,list,MAX_SENDS,type Snapshot,type PageComponent} from './workspace.ts';
import {type Component,type StackNode,type ListNode,type CardNode,type DisclosureNode,type TabsNode,type Message,type CreateSurface,type DataModel} from '../../../src/snapshot-data.ts';
import {surfaceTitle} from './stage.ts';
import {A2UI_VERSION,HEADING_EXTENSION,boundHeadingLevel,headingOf} from '../../../src/page-messages.ts';
import {versionSnapshot,type Version} from './canvas-history.ts';
/** A heading as A2UI 1.0 writes it: Markdown's, in a Text the page's Markdown renderer draws as a heading. */
const heading=(level:number,text:string)=>`${'#'.repeat(level)} ${text}`;
// A kept tab title binding reads to Exo as it always has ({path}), and is written back the A2UI 1.0 way ({"@path"}).
const onlyKey=(v:unknown,k:string)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).join()===k?(v as Record<string,unknown>)[k]:undefined;
const readBinding=(v:unknown)=>{const p=onlyKey(v,'@path');return typeof p==='string'?{path:p}:v;};
const writeBinding=(v:unknown)=>{const p=onlyKey(v,'path');return typeof p==='string'?{'@path':p}:v;};

/** What Exo is told of a limit there is; nothing of one there is not. */
const most=(count:number|undefined,what:string)=>count===undefined?[]:[`≤${String(count)} ${what}`];
const TABLE_SIZE=[...most(LIMITS.columns,'columns'),...most(LIMITS.rows,'rows')].join(', ');
export const SNAPSHOT_FORMAT=`Exosurface snapshot format — one line per component, modelled on Playwright aria snapshots:
  - role "name" [attr] [attr=value]: inline text
Indentation (2 spaces) nests children. Quote names with JSON escaping (an attribute value may be quoted the same way: [when="Thu AM"]); text after ": " is literal to the end of the line (markdown allowed in every block's text, quoted names included: table cells and captions, timeline and flow labels, figure captions; input labels and page titles stay plain; spaces kept as written, \\n for a line break, \\\\ for a backslash). [ref=id] gives a stable id (letters, digits, _ -); refs are unique within a page and are how you edit later. Lines you write without a ref get one assigned (you'll see it in the surface outline). "- /prop: value" child lines set extra properties.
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
Read-only: you read more than you can write. A line marked [follows=input_ref] [readonly] shows text, a label or a tab title that follows that input; keep the line as read. A "# incomplete read" line names a part the format cannot show, kept only through edits to other blocks. A change that would lose either is refused and nothing changes.
  note "Optional title" [tone=note|decision|caution|good]: Text (markdown)
  meter "Label" [tone=…] [progress=0..1]: Value      with optional child  - /detail: one line
  table "Caption" [highlight=column index, 0-based; the row-label column is 0]:  - row [header]: A | B | C   then  - row [tone=…]: a | b | c${TABLE_SIZE&&`   (${TABLE_SIZE})`}
  figure "Caption" [chart=bar|line] [unit=…] [max=…]:  - row [tone=…]: Label | number | optional note   (${[...most(LIMITS.points,'rows'),''].join('; ')}the chart's data, like an accessible data table)
  textbox "Label" [ref=id] [multiline]: current value
  checkbox "Label" [ref=id] [checked]
  slider "Label" [ref=id] [min=0] [max=10]: current number
  radiogroup "Label" [ref=id] [chips]:  - radio "Option" [checked] [value=opt]   (pick one)
  listbox "Label" [ref=id] [chips]:  - option "Option" [selected] [value=opt]   (pick several)
  button "Label" [ref=id] [action=event_name] [primary|borderless] [sends=input_ref,…]   (sends the named inputs' current values, ≤24; inputs are saved as the person edits them, so sends is optional)
tone ∈ neutral|accent|good|caution|risk. Bounds: 64 components per page, depth 8.`;

/** boundName: the value that determines what a line shows (its text, label or title), held by the page as other than a string
 *  (an A2UI {path} binding, or a value the format cannot show), kept as the page holds it for when the page is rebuilt. */
interface Line {depth:number;role:string;name?:string|undefined;boundName?:unknown;attrs:Record<string,string|true>;text?:string|undefined;children:Line[];at:number}
const HEAD=/^-\s+(\/?[a-z][a-z-]*)(?:\s+"((?:[^"\\]|\\.)*)")?/;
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

function parseLines(src:string,base=0):Line[]{
 const roots:Line[]=[],stack:Line[]=[];
 src.replace(/\r/g,'').split('\n').forEach((raw,i)=>{
  if(!raw.trim()||raw.trim().startsWith('#'))return;
  const line=raw.trimStart(),indent=/^ */.exec(raw)![0].length,m=HEAD.exec(line);
  const rest=m&&(fields(line,m[0].length,false)??fields(line,m[0].length,true));
  if(!m||!rest)throw Error(`line ${String(base+i+1)}: expected "- role \\"name\\" [attrs]: text", got: ${raw.trim().slice(0,80)}`);
  const node:Line={depth:indent,role:m[1],name:m[2]!==undefined?JSON.parse(`"${m[2]}"`):undefined,attrs:rest.attrs,text:rest.text?unescapeText(rest.text):undefined,children:[],at:base+i+1};
  while(stack.length&&stack.at(-1)!.depth>=indent)stack.pop();
  (stack.length?stack.at(-1)!.children:roots).push(node);stack.push(node);
 });
 return roots;
}

/** Lines back to text (canonical attribute order: ref first). */
function formatLines(lines:Line[],depth=0):string{
 return lines.map(n=>{
  const attrs=Object.entries(n.attrs).sort(([a],[b])=>a==='ref'?-1:b==='ref'?1:0).map(([k,v])=>v===true?`[${k}]`:`[${k}=${UNSAFE_BARE.test(v)?JSON.stringify(v).replace(/\]/g,'\\u005d'):v}]`).join(' ');
  const head=`${'  '.repeat(depth)}- ${n.role}${n.name!==undefined?' '+JSON.stringify(n.name):''}${attrs?' '+attrs:''}`;
  const tail=n.text!==undefined?`: ${escapeText(n.text)}`:n.children.length?':':'';
  return head+tail+(n.children.length?'\n'+formatLines(n.children,depth+1):'');
 }).join('\n');
}

const num=(v:unknown,at:number,what:string)=>{const n=Number(String(v).replace(/[,\s]/g,''));if(!Number.isFinite(n))throw Error(`line ${String(at)}: ${what} must be a number, got ${v}`);return n;};
const cells=(t:string|undefined)=>(t??'').split(/(?<!\\)\|/).map(s=>s.trim().replace(/\\\|/g,'|'));
const joinCells=(c:readonly unknown[])=>c.map(s=>String(s).replace(/\|/g,'\\|')).join(' | ');
const prop=(n:Line,key:string)=>n.children.find(c=>c.role===`/${key}`)?.text;
const tone=(n:Line)=>typeof n.attrs["tone"]==='string'?n.attrs["tone"]:undefined;
const clean=<T extends object>(o:T)=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined)) as {[K in keyof T]:Exclude<T[K],undefined>};
const L=(role:string,o:Partial<Line>={}):Line=>({depth:0,role,attrs:{},children:[],at:0,...o});
// A read-only title written back as read: it follows the input it names (where the page puts that input), or the value at a path.
const followed=(k:Line)=>{const f=k.attrs["follows"];return typeof f==='string'&&k.attrs["readonly"]?{'@path':f.startsWith('/')?f:`/${f}`}:undefined;};
/** A value a line holds read-only (M8), as the page holds it: what it follows, else the value kept from the read. */
const kept=(k:Line):object|undefined=>{const v=writeBinding(k.boundName);return followed(k)??(v!==null&&typeof v==='object'?v:undefined);};
const optionValue=(label:string)=>label.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'').slice(0,60)||'option';

/** The components a page is built into: the snapshot data's, except that a text, label or title may be a value kept as held. */
interface BuiltTabsNode extends Omit<TabsNode,'tabs'> {tabs:{title:unknown;child:string}[]}
type Held<T>=T extends string?T|object:T extends readonly (infer E)[]?Held<E>[]:T extends object?{[K in keyof T]:K extends 'text'|'label'|'options'?Held<T[K]>:T[K]}:T;
type BuiltNode=Held<Exclude<Component,TabsNode>>|BuiltTabsNode;
type BuiltMessage=Exclude<Message,{updateComponents:object}>|{version:'1.0';updateComponents:{surfaceId:string;components:BuiltNode[]}};
interface Built {sid:string;title?:string|undefined;components:BuiltNode[];data:DataModel}
/** One region line → one surface (components root-first, data). Helper nodes get ids derived
 *  from their parent (`<id>__label`, `<id>__body`, …) so translation is deterministic. */
function buildSurface(region:Line):Built{
 if(region.role!=='region')throw Error(`line ${String(region.at)}: top-level lines must be pages (region lines)`);
 const sid=String(region.attrs["ref"]??'');if(!ID.test(sid))throw Error(`line ${String(region.at)}: region needs [ref=page_id]`);
 const components:BuiltNode[]=[],data:DataModel={},used=new Set<string>(['root']);let auto=0;
 const claim=(v:string,at:number)=>{if(!ID.test(v))throw Error(`line ${String(at)}: bad ref ${v}`);if(used.has(v))throw Error(`line ${String(at)}: duplicate ref ${v}`);used.add(v);return v;};
 const id=(n:Line,hint:string)=>{if(typeof n.attrs["ref"]==='string')return claim(n.attrs["ref"],n.at);let v;do v=`${hint}${String(++auto)}`;while(used.has(v)||steps.has(v));return claim(v,n.at);};
 // A ref assigned to a line Exo wrote without one skips every flow step's ref on the page, so it names one thing.
 const steps=new Set<string>(),walk=(ls:Line[]):void=>{for(const k of ls){if(k.role==='list'&&k.attrs["flow"]!==undefined)k.children.filter(c=>c.role==='listitem').forEach((c,j)=>steps.add(typeof c.attrs["ref"]==='string'?c.attrs["ref"]:`n${String(j+1)}`));walk(k.children);}};walk(region.children);
 const kids=(ls:Line[])=>ls.filter(k=>!k.role.startsWith('/'));
 const stack=(i:string,ls:Line[],layout:'Column'|'Row'='Column')=>{claim(i,0);const c:StackNode={id:i,component:layout,children:[]};components.push(c);c.children=kids(ls).map(build);return i;};
 const titled=(name:string|undefined,owner:string,ls:Line[])=>name!==undefined?[L('heading',{name,attrs:{ref:`${owner}__title`,level:'3'}}),...ls]:ls;
 const build=(n:Line):string=>{
  const a=n.attrs;
  switch(n.role){
   case 'heading':{const i=id(n,'h'),held=kept(n);
    // A heading that follows a value, written back as read (M8): still that binding, its level kept as the page held it.
    if(held){components.push({id:i,component:'Text',text:held,'@metadata':{extensions:{[HEADING_EXTENSION]:Math.min(5,Math.max(1,Number(a["level"]??2)))}}} as BuiltNode);return i;}
    components.push({id:i,component:'Text',text:heading(Math.min(3,Math.max(1,Number(a["level"]??2))),n.name??n.text??'')});return i;}
   case 'text':case 'paragraph':{const i=id(n,'t');components.push(clean({id:i,component:'Text',text:kept(n)??n.text??n.name??'',variant:a["caption"]?'caption' as const:undefined}));return i;}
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
     if(!k.children.length){claim(item,k.at);components.push({id:item,component:'Text',text:kept(k)??k.text??k.name??''});return item;}
     return stack(item,[...(k.text?[L('text',{text:k.text,attrs:{ref:`${item}__text`}})]:[]),...k.children]);});
    return wrap?.id??i;}
   case 'tablist':{const i=id(n,'tabs'),c:BuiltTabsNode={id:i,component:'Tabs',tabs:[]};components.push(c);c.tabs=n.children.filter(k=>k.role==='tab').map((k,j)=>({title:kept(k)??k.name??k.text??'Tab',child:stack(`${i}__tab${String(j+1)}`,k.children)}));return i;}
   case 'note':{const i=id(n,'n'),text=[n.text,...n.children.filter(k=>k.role==='text').map(k=>k.text)].filter(Boolean).join('\n\n');components.push(clean({id:i,component:'Callout',title:n.name,tone:typeof a["tone"]==='string'?a["tone"]:undefined,text:kept(n)??text}));return i;}
   case 'meter':{const i=id(n,'m');components.push(clean({id:i,component:'Metric',label:n.name??'',value:n.text??'',detail:prop(n,'detail'),tone:tone(n),progress:a["progress"]!==undefined?num(a["progress"],n.at,'progress'):undefined}));return i;}
   case 'table':{const i=id(n,'tb'),rows=n.children.filter(k=>k.role==='row'),head=rows.find(r=>r.attrs["header"])??rows[0];
    components.push(clean({id:i,component:'Table',caption:n.name,columns:cells(head?.text),rows:rows.filter(r=>r!==head).map(r=>clean({cells:cells(r.text),tone:tone(r)})),highlightColumn:a["highlight"]!==undefined?num(a["highlight"],n.at,'highlight'):undefined}));return i;}
   case 'figure':{const i=id(n,'ch'),rows=[...n.children,...n.children.filter(k=>k.role==='table').flatMap(k=>k.children)].filter(k=>k.role==='row'&&!k.attrs["header"]);
    const points=rows.filter(r=>Number.isFinite(Number(cells(r.text)[1]?.replace(/[,\s$%]/g,'')))).map(r=>{const [label,value,note]=cells(r.text);return clean({label,value:num((value??'').replace(/[$%]/g,''),r.at,'chart value'),note:note||undefined,tone:tone(r)});});
    components.push(clean({id:i,component:'Chart',kind:a["chart"]==='line'?'line' as const:'bar' as const,caption:n.name,unit:typeof a["unit"]==='string'?a["unit"]:undefined,max:a["max"]!==undefined?num(a["max"],n.at,'max'):undefined,points}));return i;}
   case 'textbox':{const i=id(n,'in');data[i]=n.text??'';components.push({id:i,component:'TextField',label:kept(n)??n.name??'',value:{'@path':`/${i}`},variant:a["multiline"]?'longText':'shortText'});return i;}
   case 'checkbox':{const i=id(n,'cb');data[i]=a["checked"]===true||a["checked"]==='true';components.push({id:i,component:'CheckBox',label:kept(n)??n.name??'',value:{'@path':`/${i}`}});return i;}
   case 'slider':{const i=id(n,'sl'),min=num(a["min"]??0,n.at,'min'),max=num(a["max"]??10,n.at,'max');data[i]=n.text!==undefined?num(n.text,n.at,'slider value'):min;components.push({id:i,component:'Slider',label:kept(n)??n.name??'',min,max,value:{'@path':`/${i}`}});return i;}
   case 'radiogroup':case 'listbox':{const i=id(n,'ch'),opts=n.children.filter(k=>k.role==='radio'||k.role==='option');
    const options=opts.map(k=>({label:kept(k)??k.name??k.text??'',value:typeof k.attrs["value"]==='string'?k.attrs["value"]:optionValue(k.name??k.text??'')}));
    data[i]=opts.flatMap((k,j)=>{const o=options[j];return o&&(k.attrs["checked"]||k.attrs["selected"])?[o.value]:[];});
    components.push({id:i,component:'ChoicePicker',label:kept(n)??n.name??'',options,value:{'@path':`/${i}`},variant:n.role==='radiogroup'?'mutuallyExclusive':'multipleSelection',displayStyle:a["chips"]?'chips':'checkbox'});return i;}
   case 'button':{const i=id(n,'b'),label=claim(`${i}__label`,n.at);components.push({id:label,component:'Text',text:kept(n)??n.name??n.text??'OK'});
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
const surfaceMessages=(b:Built,data:DataModel):BuiltMessage[]=>[create(b.sid),{version:A2UI_VERSION,updateComponents:{surfaceId:b.sid,components:b.components}},{version:A2UI_VERSION,updateDataModel:{surfaceId:b.sid,path:'/',value:data}}];

/** Translate a snapshot (one or more complete surfaces) to A2UI messages for an empty canvas. */
export function snapshotToA2ui(src:string):BuiltMessage[]{
 const regions=parseLines(src);if(!regions.length)throw Error('Snapshot has no page (region line)');
 return regions.flatMap(r=>{const b=buildSurface(r);return surfaceMessages(b,b.data);});
}

// ---------- A2UI → snapshot (reading direction) ----------
/** A bound data value as text, exactly as String(value??'') renders a JSON value. */
const asText=(value:unknown):string=>typeof value==='string'?value:typeof value==='number'||typeof value==='boolean'?String(value):Array.isArray(value)?value.map(asText).join():value===undefined||value===null?'':'[object Object]';
const literal=(v:unknown,data:unknown)=>{if(typeof v==='string')return v;if(typeof v==='number')return String(v);const path=v&&typeof v==='object'?boundPath(v):undefined;return path===undefined?'':asText(atPath(data,path));};
/** A component prop read as snapshot text: a string, else absent. */
const str=(v:unknown)=>typeof v==='string'?v:undefined;
const strOf=(o:unknown,key:string)=>str(member(o,key));
type Node=PageComponent&{id:string};
const named=(n:PageComponent):n is Node=>typeof n.id==='string';
/** One committed surface as snapshot lines (refs = component ids; values = current data). */
function surfaceLines(s:Snapshot,sid:string):Line{
 const nodes=new Map<unknown,Node>(moduleNodes(s,sid).filter(named).map(n=>[n.id,n])),data=moduleData(s,sid);
 const inputByPath=new Map<unknown,unknown>();for(const n of nodes.values()){const path=boundPath(n.value);if(path)inputByPath.set(path,n.id);}
 const ref=(id:string):Record<string,string|true>=>id.includes('__')?{}:{ref:id};
 // A bound input's current value; an unbound input throws, as reading its path always did.
 const valueAt=(n:Node)=>atPath(data,checkPath(boundPath(n.value)));
 const followsOf=(path:string)=>{const input=inputByPath.get(path);return typeof input==='string'?input:path;};
 /** A value that determines what a line shows (M8): a string as itself; one that follows a value as that value, what it follows
  *  and read-only; one the format cannot show, read-only and incomplete. Either is kept as held (boundName) for edits. */
 const said=(v:unknown):{text?:string;attrs:Record<string,string|true>;boundName?:unknown}=>{
  if(v===null||typeof v!=='object')return {text:literal(v,data),attrs:{}};
  const path=followedPath(v);
  return path!==undefined?{text:valueOf(data,path),attrs:{follows:followsOf(path),readonly:true},boundName:readBinding(v)}:{attrs:{readonly:true,incomplete:true},boundName:v};
 };
 const heldName=(v:unknown)=>{const {text,...b}=said(v);return {name:text,...b};};
 const children=(ids:unknown)=>list(ids).flatMap(c=>{const n=nodes.get(c);return n?[line(n)]:[];});
 const inline=(id:unknown)=>{const n=id?nodes.get(id):undefined;return n&&n.component==='Column'?children(n.children):n?[line(n)]:[];};
 const line=(n:Node):Line=>{
  const r=ref(n.id);
  switch(n.component){
   case 'Text':{const b=said(n.text),t=b.text??'',v=n.variant,h=v===undefined&&b.boundName===undefined?headingOf(t):undefined,bound=b.boundName===undefined?undefined:boundHeadingLevel(n);
    // A stored v0.9.1 heading whose text follows a value (page-messages M3): a heading, read-only like any value that follows.
    if(bound)return L('heading',{name:b.text,boundName:b.boundName,attrs:{...r,...(bound!==2?{level:String(bound)}:{}),...b.attrs}});
    if(h&&h.level<=3)return L('heading',{name:h.text,attrs:{...r,...(h.level!==2?{level:String(h.level)}:{})}});
    return L('text',{...b,attrs:{...r,...(v==='caption'?{caption:true as const}:{}),...b.attrs}});}
   case 'Divider':return L('separator',{attrs:r});
   case 'Row':case 'Column':{
    const kids=children(n.children),title=kids[0]?.attrs["ref"]===undefined&&kids[0]?.role==='heading'&&String(member(n.children,'0')).endsWith('__title')?kids.shift()?.name:undefined;
    if(n.id.endsWith('__wrap')){const list=kids.find(k=>k.role==='list');if(list){list.name=title;return list;}}
    return L('group',{name:title,attrs:{...r,...(n.component==='Row'?{layout:'row'}:{})},children:kids});}
   case 'Card':{const body=inline(n.child),title=body[0]?.role==='heading'&&String(member(nodes.get(n.child)?.children,'0')).endsWith('__title')?body.shift()?.name:undefined;return L('article',{name:title,attrs:r,children:body});}
   case 'List':return L('list',{attrs:r,children:list(n.children).flatMap(c=>{const k=nodes.get(c);if(!k)return [];
    if(k.component==='Text')return [L('listitem',said(k.text))];
    const inner=k.component==='Column'?children(k.children):[line(k)],lead=inner[0]?.role==='text'&&String(member(k.children,'0')).endsWith('__text')?inner.shift()?.text:undefined;
    return [L('listitem',{text:lead,children:inner})];})});
   // A title that follows a value reads as that value, what it follows and read-only (M8); one the format cannot show, incomplete.
   case 'Tabs':return L('tablist',{attrs:r,children:list(n.tabs).map(t=>L('tab',{...heldName(member(t,'title')),children:inline(member(t,'child'))}))});
   case 'Callout':{const tone=str(n.tone);const b=said(n.text);return L('note',{name:str(n.title),...b,attrs:{...r,...(tone?{tone}:{}),...b.attrs}});}
   case 'Metric':{const tone=str(n.tone),detail=str(n.detail);return L('meter',{name:str(n.label),text:str(n.value),attrs:{...r,...(tone?{tone}:{}),...(typeof n.progress==='number'?{progress:String(n.progress)}:{})},children:detail?[L('/detail',{text:detail})]:[]});}
   case 'Timeline':return L('list',{attrs:{...r,timeline:true},children:list(n.items).map(i=>L('listitem',{name:strOf(i,'label'),text:strOf(i,'detail'),attrs:clean({when:strOf(i,'when'),state:strOf(i,'state')})}))});
   case 'Flow':{const direction=str(n.direction),edges=list(n.edges);return L('list',{name:str(n.caption),attrs:{...r,flow:true,...(direction?{direction}:{})},children:list(n.nodes).map(x=>{const id=member(x,'id'),to=edges.filter(e=>member(e,'from')===id).map(e=>member(e,'to'));return L('listitem',{name:strOf(x,'label'),text:strOf(x,'detail'),attrs:clean({ref:str(id),to:to.length?to.join(','):undefined,tone:strOf(x,'tone')})});})});}
   case 'Table':return L('table',{name:str(n.caption),attrs:{...r,...(typeof n.highlightColumn==='number'?{highlight:String(n.highlightColumn)}:{})},children:[L('row',{attrs:{header:true},text:joinCells(list(n.columns))}),...list(n.rows).map(x=>L('row',{attrs:clean({tone:strOf(x,'tone')}),text:joinCells(list(member(x,'cells')))}))]});
   case 'Chart':return L('figure',{name:str(n.caption),attrs:clean({...r,chart:str(n.kind),unit:str(n.unit),max:typeof n.max==='number'?String(n.max):undefined}),children:list(n.points).map(p=>{const note=member(p,'note');return L('row',{attrs:clean({tone:strOf(p,'tone')}),text:joinCells([member(p,'label'),member(p,'value'),...(note?[note]:[])])});})});
   case 'Disclosure':{const summary=str(n.summary);return L('group',{name:str(n.title),attrs:{...r,collapsible:true,...(n.open?{expanded:true as const}:{})},children:[...(summary?[L('/summary',{text:summary})]:[]),...inline(n.child)]});}
   case 'TextField':{const b=heldName(n.label);return L('textbox',{...b,text:asText(valueAt(n))||undefined,attrs:{...r,...(n.variant==='longText'?{multiline:true as const}:{}),...b.attrs}});}
   case 'CheckBox':{const b=heldName(n.label);return L('checkbox',{...b,attrs:{...r,...(valueAt(n)===true?{checked:true as const}:{}),...b.attrs}});}
   case 'Slider':{const min:unknown=n.min??0,b=heldName(n.label);return L('slider',{...b,text:asText(valueAt(n)),attrs:{...r,min:String(min),max:String(n.max),...b.attrs}});}
   case 'ChoicePicker':{const picked=valueAt(n),sel:unknown[]=Array.isArray(picked)?picked:[picked],single=n.variant==='mutuallyExclusive';
    const b=heldName(n.label);return L(single?'radiogroup':'listbox',{...b,attrs:{...r,...(n.displayStyle==='chips'?{chips:true as const}:{}),...b.attrs},children:list(n.options).map(o=>{const value=member(o,'value'),c=heldName(member(o,'label'));return L(single?'radio':'option',{...c,attrs:{...(sel.includes(value)?{[single?'checked':'selected']:true as const}:{}),...(typeof value==='string'?{value}:{}),...c.attrs}});})});}
   case 'Button':{const b=heldName(nodes.get(n.child)?.text),name=strOf(member(n.action,'event'),'name'),sends=offeredContext(n).flatMap(([,v])=>{const path=boundPath(v);return path&&inputByPath.has(path)?[inputByPath.get(path)]:[];});
    return L('button',{...b,attrs:clean({...r,action:name&&name!==n.id?name:undefined,...(n.variant==='primary'?{primary:true as const}:n.variant==='borderless'?{borderless:true as const}:{}),sends:sends.length?sends.join(','):undefined,...b.attrs})});}
   default:return L('text',{text:`(${String(n.component)})`,attrs:r});
  }
 };
 // Title once: from our own title helper, else omitted when the surface opens with its own heading.
 const rootKids=children(nodes.get('root')?.children),title=rootKids[0]?.role==='heading'&&String(member(nodes.get('root')?.children,'0')).endsWith('__title')?rootKids.shift()?.name:rootKids[0]?.role==='heading'?undefined:surfaceTitle(moduleNodes(s,sid),sid);
 return L('region',{name:title,attrs:{ref:sid},children:rootKids});
}
/** A page as Exo reads it; a part the format cannot show faithfully is named first, the read marked incomplete (M8). */
export const surfaceSnapshot=(s:Snapshot,sid:string)=>[...readOnly(moduleNodes(s,sid),moduleData(s,sid)).gaps.map(g=>`# incomplete read of page ${sid}: ${g}; read-only, a change that would lose it is refused`),formatLines([surfaceLines(s,sid)])].join('\n');

// ---------- read-only relationships (spec page-messages M8) ----------
/** The path a value follows when it is only a binding; one with anything more is not read faithfully (undefined). */
const followedPath=(v:object)=>Object.keys(v).length===1?boundPath(v):undefined;
const valueOf=(data:unknown,path:string)=>{try{return asText(atPath(data,path));}catch{return '';}};
/** What a page holds that Exo can read but not write, by key: each value that determines what a block shows (a text, a
 *  label, a tab title, an option's label) and follows another value (its block, the part and what it follows), and each such
 *  value the snapshot format cannot show at all (gaps, also listed for the incomplete read). */
function readOnly(nodes:readonly unknown[],data:unknown){
 const byPath=new Map<string,string>(),buttonOf=new Map<unknown,string>();
 for(const n of nodes){const p=boundPath(member(n,'value')),id=member(n,'id');if(p&&typeof id==='string')byPath.set(p,id);if(member(n,'component')==='Button'&&typeof id==='string')buttonOf.set(member(n,'child'),id);}
 const held=new Map<string,{what:string;gap:boolean}>(),gaps:string[]=[];
 /** One held value: subject names the block showing it with its current value, at the same without; part is what it is. */
 const hold=(v:unknown,key:string,subject:(value:string)=>string,at:string,part:string)=>{
  if(v===null||typeof v!=='object')return;
  const path=followedPath(v);
  if(path===undefined){const what=`${at} has ${part} the snapshot format cannot show (${JSON.stringify(v)})`;held.set(`${key}|${JSON.stringify(v)}`,{what,gap:true});gaps.push(what);return;}
  const input=byPath.get(path);held.set(`${key}|${input??path}`,{what:`${subject(JSON.stringify(valueOf(data,path)))} has ${part} that follows ${input!==undefined?`input ${input}`:`the value at ${path}`}`,gap:false});
 };
 const roles:Record<string,string>={TextField:'textbox',CheckBox:'checkbox',Slider:'slider',ChoicePicker:'radiogroup'};
 for(const n of nodes){const id=String(member(n,'id')),kind=String(member(n,'component')),button=buttonOf.get(member(n,'id'));
  if(kind==='Tabs')list(member(n,'tabs')).forEach((t,i)=>{const at=`tab ${String(i+1)} of block ${id}`;hold(member(t,'title'),`${id}|tab ${String(i+1)}`,v=>`tab ${v} (${at})`,at,'a title');});
  else if(kind==='Text'&&button!==undefined)hold(member(n,'text'),`${button}|label`,v=>`button ${v} (block ${button})`,`button ${button}`,'a label');
  else if(kind==='Text'||kind==='Callout')hold(member(n,'text'),`${id}|text`,v=>`${kind==='Text'?'text':'note'} ${v} (block ${id})`,`block ${id}`,'text');
  const role=roles[kind]===undefined?undefined:kind==='ChoicePicker'&&member(n,'variant')!=='mutuallyExclusive'?'listbox':roles[kind];
  if(role!==undefined){hold(member(n,'label'),`${id}|label`,v=>`${role} ${v} (block ${id})`,`block ${id}`,'a label');
   list(member(n,'options')).forEach((o,i)=>{const at=`option ${String(i+1)} of block ${id}`;hold(member(o,'label'),`${id}|option ${String(i+1)}`,v=>`option ${v} (${at})`,at,'a label');});}
 }
 return {held,gaps};
}
/** Refuses a change of page sid that would lose what it holds read-only, or add a relationship Exo cannot write. */
function keepReadOnly(sid:string,was:readonly unknown[],wasData:unknown,now:readonly unknown[],nowData:unknown){
 const before=readOnly(was,wasData).held,after=readOnly(now,nowData).held;
 for(const[k,{what,gap}]of before)if(!after.has(k))throw Error(gap?`Page ${sid}: ${what}, which Exo can read but not write. This change would lose it, so nothing was changed. Change only the other blocks by ref.`:`Page ${sid}: ${what}, a read-only relationship Exo cannot write. This change would replace it with its current value, so nothing was changed. Write that line back as read, with its [follows] and [readonly], or change only the other blocks by ref.`);
 for(const[k,{what}]of after)if(!before.has(k))throw Error(`Page ${sid}: ${what}; a value that follows another is read-only and Exo cannot write one, so nothing was changed. Write it as plain text.`);
}
/** One committed version of a page by its identity, the page's ref and the revision that made the version (spec page-messages
 *  M7, M9): the complete page as it was then, whatever A2UI version it was stored in and whatever came after. */
export function readVersion(versions:readonly Version[],page:string,revision:number):string{
 const mine=versions.filter(v=>v.surface===page&&v.action!=='retired'&&v.action!=='withdrawn'),v=mine.find(x=>x.revision===revision);
 if(!v)throw Error(mine.length?`No version ${String(revision)} of page ${page}; its versions: ${mine.map(x=>String(x.revision)).join(', ')}`:`No page ${page} on the surface or in its history`);
 return surfaceSnapshot(versionSnapshot(v),page);
}

// ---------- edits by ref ----------
export interface Edit {surface:string;ref:string;op:'replace'|'insertAfter'|'insertInto'|'remove';lines?:string}
// A flow step's ref is not a block's: one assigned to a step may also name a block, and an edit by that ref means the block.
const flowStep=(parent:Line|null)=>parent?.role==='list'&&parent.attrs["flow"]!==undefined;
function find(lines:Line[],ref:string,parent:Line|null=null,steps=false):{list:Line[];index:number;node:Line}|null{
 for(let i=0;i<lines.length;i++){const n=lines[i];if(n.attrs["ref"]===ref&&steps===flowStep(parent))return {list:lines,index:i,node:n};const hit=find(n.children,ref,n,steps);if(hit)return hit;}
 return null;
}
function applyEdits(region:Line,edits:Edit[]):Line{
 const root=structuredClone(region);
 for(const e of edits){
  const hit=e.ref===root.attrs["ref"]?{list:[root],index:0,node:root}:find(root.children,e.ref)??find(root.children,e.ref,null,true);if(!hit)throw Error(`No ref ${e.ref} in page ${e.surface}`);
  const fresh=e.op==='remove'?[]:parseLines(e.lines??'');if(e.op!=='remove'&&!fresh.length)throw Error(`Edit ${e.op} on ${e.ref} needs lines`);
  if(e.op==='replace'){if(hit.node===root){if(fresh.length!==1||fresh[0].role!=='region')throw Error('Replacing a page needs one region line');Object.assign(root,fresh[0]);}else hit.list.splice(hit.index,1,...fresh);}
  else if(e.op==='insertAfter'){if(hit.node===root)throw Error('Insert after a page: draw a new page instead');hit.list.splice(hit.index+1,0,...fresh);}
  else if(e.op==='insertInto')hit.node.children.push(...fresh);
  else{if(hit.node===root)throw Error('Remove a page with delete');hit.list.splice(hit.index,1);}
 }
 return root;
}

// ---------- one call → one A2UI delta ----------
/** Every path a built page's components follow. */
const heldPaths=(v:unknown):string[]=>Array.isArray(v)?v.flatMap(heldPaths):v!==null&&typeof v==='object'?Object.entries(v).flatMap(([k,x])=>k==='@path'&&typeof x==='string'?[x]:heldPaths(x)):[];
const isDefault=(v:unknown)=>v===''||v===false||(Array.isArray(v)&&!v.length)||v===undefined;
/** Messages that (re)draw surfaces, apply edits and delete surfaces against the committed canvas.
 *  A redrawn surface keeps the person's input values by component id when the new line leaves them at default. */
export function changeMessages(current:Snapshot|null,args:{snapshot?:string|undefined;edits?:Edit[]|undefined;delete?:string[]|undefined},history?:(surface:string)=>Snapshot|null){
 const existing=new Set(current?moduleIds(current):[]),messages:BuiltMessage[]=[],drawn:string[]=[],edited:string[]=[];
 const replace=(b:Built,source:Snapshot|null)=>{
  let data=b.data;
  if(current&&existing.has(b.sid)){
   const old=moduleData(current,b.sid),oldNodes=new Map(moduleNodes(current,b.sid).map(n=>[n.id,n]));data={...b.data};
   for(const n of b.components)if((n.component==='TextField'||n.component==='CheckBox'||n.component==='Slider'||n.component==='ChoicePicker')&&n.value['@path']){const o=oldNodes.get(n.id),path=boundPath(o?.value);if(path&&o?.component===n.component&&isDefault(data[n.id])){const v=atPath(old,path);if(v!==undefined)data[n.id]=v;}}
   // The value a kept read-only value follows stays with it when no input of the page holds it (M8: unrelated edits preserve it).
   for(const path of heldPaths(b.components)){const key=path.split('/')[1];if(key&&!Object.hasOwn(data,key)&&old&&Object.hasOwn(old,key))data[key]=old[key];}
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
