// Trial: can a person type in and drag blocks of a page that stays A2UI 1.0, drawn by the unmodified official packages?
// The page is written in Exosurface's snapshot format, kept as its A2UI messages, and drawn by A2uiSurface. Text, CheckBox,
// Column and Row are our own implementations of A2UI's component APIs, given through the catalog (a supported extension).
import {createRoot} from 'react-dom/client';
import {useLayoutEffect,useRef} from 'react';
import {A2uiSurface,MarkdownContext,createComponentImplementation} from '@a2ui/react';
import {MessageProcessor,STRICT_VALIDATION,Catalog} from '@a2ui/web_core/v1_0';
import {basicCatalog,TextApi,CheckBoxApi,ColumnApi,RowApi} from '@a2ui/web_core/catalogs/basic/v1';
import {exoReactCatalog} from '../../plugins/bb-plugin-exosurface/legacy/surface/src/exo-components.tsx';
import {renderBlock} from '../../plugins/bb-plugin-exosurface/legacy/surface/src/markdown.ts';
import {snapshotToA2ui,surfaceLines,surfaceSnapshot,applyEdits,buildSurface,parseLines,type Edit,type Line} from '../../plugins/bb-plugin-exosurface/src/snapshot-format.ts';
import {headingOf} from '../../plugins/bb-plugin-exosurface/src/page-messages.ts';
import {checkPageMessages} from '../../plugins/bb-plugin-exosurface/src/page-schema.ts';
import {moduleNodes,moduleData,type Snapshot,type Message} from '../../plugins/bb-plugin-exosurface/src/snapshot-data.ts';

const SEED=`- region "Saturday" [ref=sat]:
  - heading "Saturday in the city" [ref=title] [level=1]
  - group [ref=cols] [layout=row]:
    - group [ref=left]:
      - heading "The day" [ref=day]
      - text [ref=museum]: Museum at ten
      - text [ref=lunch]: Lunch by the river
      - text [ref=market]: Market
    - group [ref=right]:
      - heading "To do" [ref=todo]
      - checkbox "Bring cash" [ref=cash]
      - checkbox "Book dinner" [ref=book] [checked]
  - note "Remember" [ref=anna] [tone=caution]: Anna is **vegetarian**
  - figure "Budget" [ref=budget] [chart=bar] [unit=$]:
    - row: Food | 700
    - row: Transit | 120`;
const SID='sat';
let snap:Snapshot={revision:1,messages:snapshotToA2ui(SEED)};
const log:{kind:string;ms:number;sent:number}[]=[];
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);

// Our own versions of four A2UI blocks.
let typing:{ref:string}|null=null;
const quote=(s:string)=>JSON.stringify(s),esc=(s:string)=>s.replace(/\\/g,'\\\\').replace(/\n/g,'\\n');
const lineOf=(ref:string,text:string,level?:number)=>level?`- heading ${quote(text)} [ref=${ref}] [level=${String(level)}]`:`- text [ref=${ref}]: ${esc(text)}`;
const caret=(el:HTMLElement)=>{const s=getSelection();if(!s?.rangeCount||!el.contains(s.anchorNode))return null;const r=s.getRangeAt(0).cloneRange();r.selectNodeContents(el);const q=s.getRangeAt(0);r.setEnd(q.startContainer,q.startOffset);return r.toString().length;};
const setCaret=(el:HTMLElement,at:number)=>{el.focus({preventScroll:true});const n=el.firstChild,r=document.createRange(),s=getSelection()!;r.setStart(n??el,n?Math.min(at,n.textContent!.length):0);r.collapse(true);s.removeAllRanges();s.addRange(r);};
function Frame({id,children}:{id:string;children:React.ReactNode}){return <div className="blk" data-ref={id}><button type="button" className="grip" aria-label={`Move ${id}`} onPointerDown={e=>{grab(e.nativeEvent,id);}}>⠿</button>{children}</div>;}
const Text=createComponentImplementation(TextApi,({props,context})=>{
 const id=context.componentModel.id,raw=String(props.text??''),h=headingOf(raw),text=h?h.text:raw,el=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{const e=el.current!;if(e.textContent!==text&&typing?.ref!==id){const at=document.activeElement===e?caret(e):null;e.textContent=text;if(at!==null)setCaret(e,at);}},[text,id]);
 let t=0;
 const save=()=>{clearTimeout(t);const v=el.current!.textContent??'';typing=null;if(v!==textNow(id))edit([{surface:SID,ref:id,op:'replace',lines:lineOf(id,v,h?.level)}],'typing');};
 return <Frame id={id}><div ref={el} className={h?`h h${String(h.level)}`:'p'} role="textbox" aria-label={text||'Empty line'} contentEditable="plaintext-only" suppressContentEditableWarning
  onInput={()=>{typing={ref:id};clearTimeout(t);t=window.setTimeout(save,300);}} onBlur={save}
  onKeyDown={e=>{if(e.key!=='Enter')return;e.preventDefault();clearTimeout(t);typing=null;const v=el.current!.textContent??'',at=caret(el.current!)??v.length,n='n'+Date.now().toString(36);
   el.current!.textContent=v.slice(0,at);edit([{surface:SID,ref:id,op:'replace',lines:lineOf(id,v.slice(0,at),h?.level)},{surface:SID,ref:id,op:'insertAfter',lines:lineOf(n,v.slice(at))}],'enter');
   requestAnimationFrame(()=>{const x=document.querySelector<HTMLElement>(`[data-ref="${n}"] [role=textbox]`);if(x)setCaret(x,0);});}}/></Frame>;
});
const CheckBox=createComponentImplementation(CheckBoxApi,({props,context})=>{
 const id=context.componentModel.id,p=props as unknown as {label?:string;value?:boolean;setValue?:(v:boolean)=>void};
 return <Frame id={id}><label className="todo"><input type="checkbox" checked={!!p.value} onChange={e=>{p.setValue?.(e.target.checked);}}/>{p.label}</label></Frame>;
});
const children=(props:any,build:(id:string)=>React.ReactNode)=>((Array.isArray(props.children)?props.children:[]) as any[]).map(c=>typeof c==='string'?build(c):build(c.id));
const Column=createComponentImplementation(ColumnApi,({props,buildChild,context})=><div className="col" data-col={context.componentModel.id}>{children(props,buildChild)}</div>);
const Row=createComponentImplementation(RowApi,({props,buildChild,context})=><div className="row" data-row={context.componentModel.id}>{children(props,buildChild)}</div>);
const OWN:Record<string,any>={Text,CheckBox,Column,Row};
const catalog=new Catalog(exoReactCatalog.id,exoReactCatalog.protocolVersion,[...exoReactCatalog.components.values()].map((c:any)=>OWN[c.name]??c) as any[],[...exoReactCatalog.functions.values()],exoReactCatalog.themeSchema);

const processor=new MessageProcessor<any>([catalog as any],()=>{}, {validationConfig:{...STRICT_VALIDATION,allowOrphanComponents:true,allowDanglingReferences:true,allowMissingRoot:true}} as any);
processor.processMessages(structuredClone(snap.messages) as any);
const surface=()=>processor.getSurfaces().get(SID)!;

const textNow=(ref:string)=>{const n=moduleNodes(snap,SID).find(n=>n.id===ref);if(n?.component!=='Text')return undefined;return headingOf(n.text)?.text??n.text;};
// A tick changes A2UI's data model; take it into the page.
function readData(){const d=surface().dataModel.get('/');if(d&&!same(d,moduleData(snap,SID)))snap={revision:snap.revision+1,messages:snap.messages.map(m=>m.updateDataModel?{...m,updateDataModel:{...m.updateDataModel,value:structuredClone(d) as any}}:m)};}
// Take a changed tree of snapshot lines, check it as A2UI 1.0, and send the renderer only the blocks that differ.
function take(region:Line,kind:string){const t0=performance.now(),b=buildSurface(region),was=new Map(moduleNodes(snap,SID).map(n=>[n.id,n]));
 const next:Message[]=[snap.messages[0]!,{version:'1.0',updateComponents:{surfaceId:SID,components:b.components}},{version:'1.0',updateDataModel:{surfaceId:SID,path:'/',value:b.data}}];
 checkPageMessages(next);const changed=b.components.filter(n=>!same(n,was.get(n.id))),old=moduleData(snap,SID);
 snap={revision:snap.revision+1,messages:next};const out:Message[]=[];if(!same(old,b.data))out.push(next[2]!);if(changed.length)out.push({version:'1.0',updateComponents:{surfaceId:SID,components:changed}});
 processor.processMessages(structuredClone(out) as any);log.push({kind,ms:performance.now()-t0,sent:changed.length});}
export function edit(edits:Edit[],kind='agent'){readData();take(applyEdits(surfaceLines(snap,SID),edits),kind);}
// The edit the snapshot format lacks: a block moves and keeps its ref.
export function move(ref:string,to:{into:string;before:string|null}){readData();const root=structuredClone(surfaceLines(snap,SID));let hit:Line|undefined;
 const pull=(l:Line)=>{const i=l.children.findIndex(c=>c.attrs['ref']===ref);if(i>=0){hit=l.children.splice(i,1)[0];return true;}return l.children.some(pull);};pull(root);if(!hit)throw Error('No '+ref);
 const at=(l:Line):Line|undefined=>(l===root?'root':l.attrs['ref'])===to.into?l:l.children.map(at).find(Boolean);const box=at(root);if(!box)throw Error('No '+to.into);
 const i=to.before===null?-1:box.children.findIndex(c=>c.attrs['ref']===to.before);box.children.splice(i<0?box.children.length:i,0,hit);take(root,'move');}
function grab(e:PointerEvent,ref:string){e.preventDefault();const mark=document.getElementById('mark')!;let to:{into:string;before:string|null}|null=null;
 const over=(v:PointerEvent)=>{const cols=[...document.querySelectorAll<HTMLElement>('[data-col]')].filter(c=>{const r=c.getBoundingClientRect();return v.clientX>=r.left-30&&v.clientX<=r.right&&v.clientY>=r.top-6&&v.clientY<=r.bottom+6;}),col=cols.at(-1);if(!col)return;
  const l=[...document.querySelectorAll<HTMLElement>('.blk')].filter(b=>b.parentElement?.closest('[data-col]')===col&&b.dataset['ref']!==ref),n=l.find(b=>{const r=b.getBoundingClientRect();return v.clientY<r.top+r.height/2;});
  to={into:col.dataset['col']!,before:n?.dataset['ref']??null};const r=(n??l.at(-1)??col).getBoundingClientRect();mark.hidden=false;mark.style.cssText=`left:${String(r.left)}px;top:${String((n?r.top:r.bottom)+scrollY-1)}px;width:${String(r.width)}px`;};
 const up=()=>{removeEventListener('pointermove',over);removeEventListener('pointerup',up);mark.hidden=true;if(to)move(ref,to);};addEventListener('pointermove',over);addEventListener('pointerup',up);}

createRoot(document.getElementById('app')!).render(<MarkdownContext.Provider value={renderBlock}><A2uiSurface surface={surface() as any}/></MarkdownContext.Provider>);
Object.assign(window,{trial:{edit,move,dsl:()=>{readData();return surfaceSnapshot(snap,SID);},valid:()=>{checkPageMessages(snap.messages);return true;},log,text:textNow,rev:()=>snap.revision,caret,setCaret,
 roundTrip:()=>{readData();const a=surfaceSnapshot(snap,SID),m=snapshotToA2ui(a);return same(m,snap.messages)||[JSON.stringify(m).length,JSON.stringify(snap.messages).length];},
 bullets:()=>{const s={revision:1,messages:snapshotToA2ui('- region "x" [ref=x]:\n  - list [ref=l]:\n    - listitem: one\n    - listitem: two')} as Snapshot,ids=(q:Snapshot)=>Object.fromEntries(moduleNodes(q,'x').flatMap(n=>n.component==='Text'?[[n.text,n.id]]:[]));const r=surfaceLines(s,'x');const list=r.children.find(c=>c.role==='list')!;const before=ids(s);list.children.unshift(parseLines('- listitem: zero')[0]!);const b=buildSurface(r);return {before,after:Object.fromEntries(b.components.flatMap(n=>n.component==='Text'?[[n.text,n.id]]:[]))};}}});
