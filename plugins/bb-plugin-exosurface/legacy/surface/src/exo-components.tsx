// React views for the Exo visual catalog. Presentational only: no actions,
// no URLs, no HTML from the model except through the one Markdown renderer
// (./markdown.ts: markdown-it, sanitized by DOMPurify).
// Meaning is always carried by words; tone colour only adds.
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {createComponentImplementation,useMarkdownRenderer} from '@a2ui/react';
import {renderInline,markdownWords as mdWords} from './markdown.ts';
import {CalloutApi,MetricApi,TimelineApi,TableApi,ChartApi,FlowApi,DisclosureApi,exoCatalog} from './exo-catalog.ts';
import {Catalog} from '@a2ui/web_core/v1_0';
import {A2uiText,basicCatalog} from '@a2ui/web_core/catalogs/basic/v1';
import {HEADING_EXTENSION} from '../../../src/page-messages.ts';

// A stored v0.9.1 heading whose text follows a value is read as A2UI 1.0 Text bound to that value, its level kept in
// HEADING_EXTENSION (src/page-messages.ts): drawn as that heading showing the value, as A2UI's own Text drew a v0.9.1 heading
// (plain text in <hN>). Every other Text draws exactly as A2UI's.
type TextHost=HTMLElement&{controller?:{props?:{text?:unknown};extensions?:Record<string,unknown>};render():unknown};
const BaseText=A2uiText.element as unknown as new()=>TextHost;
class HeadingText extends BaseText {
 static tagName='a2ui-exo-text';
 override render(){
  const level=this.controller?.extensions?.[HEADING_EXTENSION],text=this.controller?.props?.text;
  if(typeof level!=='number'||!Number.isInteger(level)||level<1||level>5)return super.render();
  const box=document.createElement('span'),h=document.createElement(`h${String(level)}`);
  box.className='a2ui-text a2ui-text-body';h.textContent=typeof text==='string'?text:String(text??'');box.append(h);return box;
 }
}
const textImplementation={...A2uiText,tagName:HeadingText.tagName,element:HeadingText};
/** A2UI's basic catalog, its Text drawing bound headings as above. */
export const basicReactCatalog=new Catalog(basicCatalog.id,basicCatalog.protocolVersion,[...basicCatalog.components.values()].map(c=>c.name==='Text'?textImplementation:c),[...basicCatalog.functions.values()],basicCatalog.themeSchema,basicCatalog.instructions);

/** Text Exo wrote for one line of a block (a cell, a label, a caption): the one Markdown renderer's inline mode. */
function InlineMd({text}:{text:string}){
 const html=useMemo(()=>renderInline(text),[text]);
 return <span className="exo-md" dangerouslySetInnerHTML={{__html:html}}/>;
}
/** Block text (a note's body): the one Markdown renderer's block mode, as the page renderer hands it (app.tsx). Until it
 *  answers (or with none), the words without their markers: never a literal ** or *. */
function Md({text,inline}:{text:string;inline?:boolean}){
 const render=useMarkdownRenderer(),[html,setHtml]=useState<string|null>(null);
 useEffect(()=>{let live=true;if(inline||!render){setHtml(null);return;}render(text,{renderMode:'block'}).then(h=>{if(live)setHtml(h);}).catch(()=>{if(live)setHtml(null);});return()=>{live=false;};},[text,render,inline]);
 if(inline)return <InlineMd text={text}/>;
 return html===null?<span className="exo-md">{mdWords(text)}</span>:<span className="exo-md" dangerouslySetInnerHTML={{__html:html}}/>;
}

const toneClass=(t?:string)=>t?` exo-tone-${t}`:'';
const calloutLabel={note:'Note',decision:'Decision',caution:'Watch out',good:'Settled'} as const;

const Callout=createComponentImplementation(CalloutApi,({props})=>{
 const tone=props.tone??'note';
 return <aside className={`exo-callout exo-callout-${tone}`} aria-label={props.title?mdWords(props.title):calloutLabel[tone]}>
  {props.title&&<p className="exo-callout-title"><Md text={props.title} inline/></p>}
  <div className="exo-callout-body"><Md text={String(props.text??'')}/></div>
 </aside>;
});

const Metric=createComponentImplementation(MetricApi,({props})=>
 <div className={`exo-metric${toneClass(props.tone)}`}>
  <span className="exo-metric-label"><Md text={props.label} inline/></span>
  <span className="exo-metric-value"><Md text={props.value} inline/></span>
  {props.progress!==undefined&&<span className="exo-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(props.progress*100)} aria-label={`${mdWords(props.label)} progress`}><span style={{width:`${String(props.progress*100)}%`}}/></span>}
  {props.detail&&<span className="exo-metric-detail"><Md text={props.detail} inline/></span>}
 </div>);

const stateWord={done:'Done',now:'Now',next:'Next',later:'Later',blocked:'Blocked'} as const;
const Timeline=createComponentImplementation(TimelineApi,({props})=>
 <ol className="exo-timeline">{props.items.map((it,i)=>{const s=it.state??'later';return <li key={i} className={`exo-tl-${s}`} aria-current={s==='now'?'step':undefined}>
  <span className="exo-tl-when"><Md text={it.when??''} inline/></span>
  <span className="exo-tl-mark" aria-hidden="true"/>
  <span className="exo-tl-body"><span className="exo-tl-label"><Md text={it.label} inline/>{it.state&&<span className="exo-tl-state">{stateWord[s]}</span>}</span>{it.detail&&<span className="exo-tl-detail"><Md text={it.detail} inline/></span>}</span>
 </li>;})}</ol>);

const Table=createComponentImplementation(TableApi,({props})=>
 <div className="exo-table-wrap"><table className="exo-table">
  {props.caption&&<caption><Md text={props.caption} inline/></caption>}
  <thead><tr>{props.columns.map((c,i)=><th key={i} scope="col" className={i===props.highlightColumn?'exo-hl':undefined}><Md text={String(c)} inline/>{i===props.highlightColumn&&<span className="exo-sr"> (recommended)</span>}</th>)}</tr></thead>
  <tbody>{props.rows.map((r,i)=><tr key={i} className={toneClass(r.tone).trim()||undefined}>{r.cells.map((c,j)=>j===0?<th key={j} scope="row" className={j===props.highlightColumn?'exo-hl':undefined}><Md text={String(c)} inline/></th>:<td key={j} className={j===props.highlightColumn?'exo-hl':undefined}><Md text={String(c)} inline/></td>)}</tr>)}</tbody>
 </table></div>);

const fmt=(v:number,unit?:string)=>`${Number.isInteger(v)?v.toLocaleString():v.toLocaleString(undefined,{maximumFractionDigits:2})}${unit?(/^[%$]/.test(unit)?'':' ')+unit:''}`.replace(/^(.*) \$$/,'$$$1');
const Chart=createComponentImplementation(ChartApi,({props})=>{
 const values=props.points.map(p=>p.value),max=props.max??Math.max(...values,0),min=Math.min(0,...values);
 // The unit is text Exo wrote: formatted beside a bar's value; its words in the drawing and the label read aloud.
 const unit=props.unit===undefined?undefined:mdWords(props.unit);
 const summary=`${mdWords(props.caption??'Chart')}: `+props.points.map(p=>`${mdWords(p.label)} ${fmt(p.value,unit)}`).join(', ');
 // Leave one column per point, sized to the widest painted label or value.
 const plot=useRef<SVGSVGElement>(null),[width,setWidth]=useState(0);
 useLayoutEffect(()=>{
  const texts=plot.current?.querySelectorAll('text');
  if(!texts?.length||typeof SVGTextContentElement==='undefined')return;
  const measure=()=>{setWidth(Math.ceil(Math.max(...[...texts].map(t=>t.getComputedTextLength()))));};
  measure();
  if(typeof ResizeObserver==='undefined')return;
  const watch=new ResizeObserver(measure);
  for(const t of texts)watch.observe(t);
  return()=>{watch.disconnect();};
 },[summary,props.kind,props.points]);
 if(props.kind==='bar')return <figure className="exo-chart exo-bars" aria-label={summary}>
  {props.caption&&<figcaption><Md text={props.caption} inline/></figcaption>}
  {props.points.map((p,i)=><div key={i} className={`exo-bar${toneClass(p.tone)}`}>
   <span className="exo-bar-label"><Md text={p.label} inline/></span>
   <span className="exo-bar-track"><span style={{width:`${String(max>min?Math.max(0,(p.value-min)/(max-min))*100:0)}%`}}/></span>
   <span className="exo-bar-value"><Md text={fmt(p.value,props.unit)} inline/>{p.note&&<span className="exo-bar-note"><Md text={p.note} inline/></span>}</span>
  </div>)}
 </figure>;
 const labels=props.points.map(p=>mdWords(p.label));
 // Before layout (including static snapshots), allow an em per character.
 const column=12+(width||12*Math.max(...labels.map(label=>label.length),...values.map(v=>fmt(v,unit).length)));
 const W=Math.max(720,column*labels.length),H=170,pad={l:column/2,r:column/2,t:24,b:30},lo=Math.min(...values),hi=Math.max(...values,props.max??-Infinity),span=hi-lo||1;
 const x=(i:number)=>pad.l+(props.points.length===1?0.5:i/(props.points.length-1))*(W-pad.l-pad.r),y=(v:number)=>pad.t+(1-(v-lo)/span)*(H-pad.t-pad.b);
 const d=props.points.map((p,i)=>`${i?'L':'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
 return <figure className="exo-chart exo-line">
  {props.caption&&<figcaption><Md text={props.caption} inline/></figcaption>}
  <svg ref={plot} style={{minWidth:column*labels.length}} viewBox={`0 0 ${String(W)} ${String(H)}`} role="img" aria-label={summary}>
   <line x1={pad.l} x2={W-pad.r} y1={H-pad.b} y2={H-pad.b} className="exo-axis"/>
   <path d={d} className="exo-line-path"/>
   {props.points.map((p,i)=><g key={i} className={toneClass(p.tone).trim()||undefined}>
    <circle cx={x(i)} cy={y(p.value)} r={i===props.points.length-1?4.5:3}/>
    {(props.points.length<=8||i===0||i===props.points.length-1||p.note||p.tone)&&<text x={x(i)} y={y(p.value)-9} textAnchor="middle" className="exo-line-value">{fmt(p.value,unit)}</text>}
    <text x={x(i)} y={H-10} textAnchor="middle" className="exo-line-label">{labels[i]}</text>
   </g>)}
  </svg>
 </figure>;
});

// Layered left→right (or top→down) flow; longest-path layering, bounded for cycles.
function layers(nodes:{id:string}[],edges:{from:string;to:string}[]){
 const depth=new Map(nodes.map(n=>[n.id,0]));
 for(let pass=0;pass<nodes.length;pass++){let changed=false;for(const e of edges){const next=depth.get(e.from)!+1;if(next>depth.get(e.to)!&&next<nodes.length){depth.set(e.to,next);changed=true;}}if(!changed)break;}
 return depth;
}
// A node box has a fixed width and grows to hold its whole label and detail (spec P10); the layout follows the grown boxes.
// Its height is the browser's measure of its text once painted; before that (and in a DOM with no layout) it is reckoned
// from the words: greedy word wrap at generous glyph widths, so the first paint already holds the text. Sizes in px, as the
// page styles set them (exo-theme.ts .exo-node).
const NW=150,NH=60,PAD_X=10,PAD_Y=7,BORDER=1.5,GAP=1,TEXT_W=NW-2*PAD_X-2*BORDER;
const LABEL={size:13*1.06,line:16.25},DETAIL={size:11.5,line:14.95};// the label's weight (620) widens its glyphs
/** A glyph's width in em, on the wide side of common UI sans-serif faces. */
const glyph=(c:string)=>/\s/.test(c)?0.32:/[ijlrtf.,;:'!|()[\]{}]/.test(c)?0.4:/[mwMW@%]/.test(c)?0.95:/[A-Z]/.test(c)?0.76:0.62;
/** Lines `text` takes at TEXT_W in a font of `size` px: words wrap greedily; a word longer than a line breaks anywhere. */
function lineCount(text:string,size:number){
 let n=1,at=0;const space=glyph(' ')*size;
 for(const word of text.split(/\s+/).filter(Boolean)){
  let w=0;for(const c of word)w+=glyph(c)*size;
  if(at>0&&at+space+w<=TEXT_W){at+=space+w;continue;}
  if(at>0){n++;at=0;}
  if(w<=TEXT_W){at=w;continue;}
  for(const c of word){const g=glyph(c)*size;if(at+g>TEXT_W){n++;at=0;}at+=g;}
 }
 return n;
}
const reckoned=(n:{label:string;detail?:string|undefined})=>2*BORDER+2*PAD_Y+lineCount(mdWords(n.label),LABEL.size)*LABEL.line+(n.detail?GAP+lineCount(mdWords(n.detail),DETAIL.size)*DETAIL.line:0);
/** The height a painted node's text takes, or undefined where nothing is laid out. */
function measuredHeight(node:HTMLElement){
 const label=node.querySelector<HTMLElement>('.exo-node-label'),detail=node.querySelector<HTMLElement>('.exo-node-detail');
 if(!label?.offsetHeight)return undefined;
 return 2*BORDER+2*PAD_Y+label.offsetHeight+(detail?GAP+detail.offsetHeight:0);
}
type Pt=[number,number];
/** A path through `pts` with rounded corners. */
function rounded(pts:Pt[]){
 const f=(n:number)=>String(Math.round(n*10)/10);
 return pts.map(([x,y],i)=>{
  const prev=pts[i-1],next=pts[i+1];
  if(!prev)return `M${f(x)},${f(y)}`;
  if(!next)return `L${f(x)},${f(y)}`;
  const r=Math.min(6,Math.hypot(x-prev[0],y-prev[1])/2,Math.hypot(next[0]-x,next[1]-y)/2),toward=(p:Pt,d:number):Pt=>{const len=Math.hypot(p[0]-x,p[1]-y)||1;return[x+(p[0]-x)/len*d,y+(p[1]-y)/len*d];};
  const[a,b]=[toward(prev,r),toward(next,r)];
  return `L${f(a[0])},${f(a[1])} Q${f(x)},${f(y)} ${f(b[0])},${f(b[1])}`;
 }).join(' ');
}

const Flow=createComponentImplementation(FlowApi,({props})=>{
 const depthCount=Math.max(...layers(props.nodes,props.edges).values())+1;
 // Wide chains read better top-down unless Exo asked otherwise.
 const down=props.direction?props.direction==='down':depthCount>4,GX=down?20:44,GY=down?44:18;
 // Each node's text height as painted, by id (a Map: an id is any ref, "__proto__" too); re-read after each render and
 // whenever the text's box changes size (fonts).
 const nodeEls=useRef(new Map<string,HTMLElement>()),[measured,setMeasured]=useState<ReadonlyMap<string,number>>(new Map()),[,setResized]=useState(0);
 useLayoutEffect(()=>{
  const next=new Map<string,number>();
  for(const[id,el]of nodeEls.current){const h=measuredHeight(el);if(h!==undefined)next.set(id,h);}
  if(next.size!==measured.size||[...next].some(([id,h])=>Math.abs((measured.get(id)??0)-h)>0.5))setMeasured(next);
 });
 useEffect(()=>{
  if(typeof ResizeObserver==='undefined')return;
  const watch=new ResizeObserver(()=>{setResized(n=>n+1);});
  for(const el of nodeEls.current.values())for(const part of el.children)watch.observe(part);
  return()=>{watch.disconnect();};
 },[props.nodes]);
 const geo=useMemo(()=>{
  const depth=layers(props.nodes,props.edges),ranks=new Map<number,string[]>();
  for(const n of props.nodes){const d=depth.get(n.id)??0;ranks.set(d,[...(ranks.get(d)??[]),n.id]);}
  const height=new Map(props.nodes.map(n=>[n.id,Math.max(NH,Math.ceil(measured.get(n.id)??reckoned(n)))]));
  // Ranks (columns left to right, rows top-down) in depth order, each as deep as its tallest node when top-down.
  const start:number[]=[],size:number[]=[];
  for(let d=0,at=0;d<=Math.max(0,...ranks.keys());d++){const ids=ranks.get(d)??[];start[d]=at;size[d]=down?Math.max(NH,...ids.map(id=>height.get(id)??NH)):NW;at+=(size[d]??0)+(down?GY:GX);}
  const pos=new Map<string,{x:number;y:number;h:number}>();
  for(const[d,ids]of ranks){let y=0;ids.forEach((id,i)=>{const h=height.get(id)??NH;pos.set(id,down?{x:i*(NW+GX),y:start[d]??0,h}:{x:start[d]??0,y,h});y+=h+GY;});}
  const boxes=[...pos.values()],right=Math.max(...boxes.map(p=>p.x+NW)),bottom=Math.max(...boxes.map(p=>p.y+p.h));
  // A back edge (to an earlier or the same rank) runs in the gutters, never across a node: out of its node into the gap
  // after that rank, to a lane past the whole drawing (below it left to right, beside it top-down), back to the gap
  // before the target's rank, and into the target from the side forward edges enter. Each back edge has its own lane.
  let k=0;
  const edges=props.edges.flatMap(e=>{const a=pos.get(e.from),b=pos.get(e.to),da=depth.get(e.from)??0,db=depth.get(e.to)??0;if(!a||!b)return[];
   if(db>da){const[x1,y1,x2,y2]=down?[a.x+NW/2,a.y+a.h,b.x+NW/2,b.y]:[a.x+NW,a.y+a.h/2,b.x,b.y+b.h/2];return[{e,back:false,x1,y1,x2,y2,route:[] as Pt[]}];}
   const step=12+(k%3)*8,lane=(down?right:bottom)+20+k*24;k++;
   const route:Pt[]=down
    ?[[a.x+NW/2,a.y+a.h],[a.x+NW/2,(start[da]??0)+(size[da]??0)+step],[lane,(start[da]??0)+(size[da]??0)+step],[lane,(start[db]??0)-step],[b.x+NW/2,(start[db]??0)-step],[b.x+NW/2,b.y]]
    :[[a.x+NW,a.y+a.h/2],[a.x+NW+step,a.y+a.h/2],[a.x+NW+step,lane],[b.x-step,lane],[b.x-step,b.y+b.h/2],[b.x,b.y+b.h/2]];
   return[{e,back:true,x1:0,y1:0,x2:0,y2:0,route}];});
  const xs=[0,right,...edges.flatMap(g=>g.route.map(p=>p[0]+(down&&g.e.label?mdWords(g.e.label).length*6.6+8:0)))],ys=[0,bottom,...edges.flatMap(g=>g.route.map(p=>p[1]+(!down&&g.e.label?16:0)))];
  const minX=Math.min(...xs),minY=Math.min(...ys);
  return{pos,edges,minX,minY,W:Math.max(...xs)-minX,H:Math.max(...ys)-minY};},[props.nodes,props.edges,down,measured]);
 const byId=new Map(props.nodes.map(n=>[n.id,n]));
 const words=(t?:string)=>t===undefined?'':mdWords(t);
 const summary=(props.caption?mdWords(props.caption)+'. ':'')+props.edges.map(e=>`${words(byId.get(e.from)?.label)} → ${words(byId.get(e.to)?.label)}${e.label?` (${mdWords(e.label)})`:''}`).join('; ');
 return <figure className="exo-flow">
  {props.caption&&<figcaption><Md text={props.caption} inline/></figcaption>}
  <svg viewBox={`${String(geo.minX-6)} ${String(geo.minY-6)} ${String(geo.W+12)} ${String(geo.H+12)}`} style={{maxWidth:geo.W+12}} role="img" aria-label={summary||props.nodes.map(n=>mdWords(n.label)).join(', ')}>
   <defs><marker id="exo-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z" className="exo-arrowhead"/></marker></defs>
   {geo.edges.map(({e,back,x1,y1,x2,y2,route},i)=>{
    if(back){const[,p1,p2,p3,p4]=route,mid:Pt=p2&&p3?[(p2[0]+p3[0])/2,(p2[1]+p3[1])/2]:[0,0];
     return <g key={i}><path d={rounded(route)} className="exo-edge exo-edge-back" markerEnd="url(#exo-arrow)"/>{e.label&&<text x={down?mid[0]+6:((p1??mid)[0]+(p4??mid)[0])/2} y={down?mid[1]:mid[1]+13} textAnchor={down?'start':'middle'} className="exo-edge-label">{mdWords(e.label)}</text>}</g>;}
    const c=down?Math.max(20,Math.abs(y2-y1)/2):Math.max(20,Math.abs(x2-x1)/2);
    const d=down?`M${String(x1)},${String(y1)} C${String(x1)},${String(y1+c)} ${String(x2)},${String(y2-c)} ${String(x2)},${String(y2)}`:`M${String(x1)},${String(y1)} C${String(x1+c)},${String(y1)} ${String(x2-c)},${String(y2)} ${String(x2)},${String(y2)}`;
    return <g key={i}><path d={d} className="exo-edge" markerEnd="url(#exo-arrow)"/>{e.label&&<text x={(x1+x2)/2} y={(y1+y2)/2-6} textAnchor="middle" className="exo-edge-label">{mdWords(e.label)}</text>}</g>;})}
   {props.nodes.map(n=>{const p=geo.pos.get(n.id);return p&&<foreignObject key={n.id} x={p.x} y={p.y} width={NW} height={p.h}>
    <div ref={el=>{if(el)nodeEls.current.set(n.id,el);else nodeEls.current.delete(n.id);}} className={`exo-node${toneClass(n.tone)}`}><span className="exo-node-label"><Md text={n.label} inline/></span>{n.detail&&<span className="exo-node-detail"><Md text={n.detail} inline/></span>}</div>
   </foreignObject>;})}
  </svg>
 </figure>;
});

const Disclosure=createComponentImplementation(DisclosureApi,({props,buildChild})=>{
 const [open,setOpen]=useState(!!props.open),child:any=props.child,id=typeof child==='string'?child:child?.id;
 return <details className="exo-disclosure" open={open} onToggle={e=> { setOpen((e.currentTarget).open); }}>
  <summary><span className="exo-disclosure-title"><Md text={props.title} inline/></span>{props.summary&&<span className="exo-disclosure-summary"><Md text={props.summary} inline/></span>}</summary>
  <div className="exo-disclosure-body">{open&&id?buildChild(id):null}</div>
 </details>;
});

export const exoReactCatalog=exoCatalog([Callout,Metric,Timeline,Table,Chart,Flow,Disclosure,textImplementation] as any[]);
