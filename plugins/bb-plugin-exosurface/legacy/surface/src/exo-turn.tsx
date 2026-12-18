// The surface view's Exo block and input (#69, #79; spec pages-and-activity S1, S2, E1-E4, E7, E8), for whichever thread is
// in view. The block opens the page: the person's latest message as a bubble, then any words Exo ended that turn with, drawn
// as part of the page, or while Exo works one line of what it is doing (E9: the exo_block activity, from the send the turn's first step);
// the person never writes in it.
// The input sends a turn on the thread and is empty again once BB accepts it. There is no transcript: earlier turns
// stay in the thread.
// It floats over the bottom of the surface in the page's column (#80, S11): the page scrolls beneath it, and the content
// under it fades out from its middle down.
import {useCallback,useEffect,useState,type FormEvent,type KeyboardEvent} from 'react';
import {createPortal} from 'react-dom';
import {useRpc} from '@get-bb/plugin-sdk/app';
import {renderBlock} from './markdown';
import type {rpcContract} from '../../primary/server';
import {FIRST_STEP} from '../../primary/src/first-step';

interface Block {working:boolean;said:string;words:string;activity?:string}
// A send from the input refreshes the block of that thread at once (both are mounted in the same surface view).
const sent=new Set<(threadId:string,text:string)=>void>();
/** Calls `listener` on each send BB accepted from the input (not on a page press, a poll or a turn ending); returns the unsubscribe. */
export function onSend(listener:(threadId:string,text:string)=>void){sent.add(listener);return()=>{sent.delete(listener);};}

/** `page`: the page in view, whose own latest turn the block shows (#134); none, the thread's latest turn. */
export function ExoBlock({threadId,page}:{threadId:string|null;page?:string}){
 const rpc=useRpc<typeof rpcContract>();
 const[block,setBlock]=useState<Block|null>(null),[error,setError]=useState('');
 useEffect(()=>{
  setBlock(null);setError('');if(!threadId)return;
  let stopped=false,timer:ReturnType<typeof setTimeout>|undefined,working=false;
  const read=async()=>{clearTimeout(timer);try{const b=await rpc.call('exo_block',{threadId,...(page?{page}:{})});if(stopped)return;working=b.working;setBlock(b);setError('');}catch(e){if(!stopped)setError(String(e));}
   finally{if(!stopped)timer=setTimeout(read,working?1000:4000);}};
  const onSent=(id:string,text:string)=>{if(id===threadId){working=true;setBlock({working:true,said:text,words:'',activity:FIRST_STEP});void read();}};
  sent.add(onSent);void read();
  return()=>{stopped=true;clearTimeout(timer);sent.delete(onSent);};
 },[threadId,page,rpc]);
 const[anchor,setAnchor]=useState<HTMLElement|null>(null),slot=useTitleSlot(anchor,page);
 return <section ref={setAnchor} aria-label="Exo" data-exo-block="" className="exo-block mb-6 text-sm">
  {block?.said?<p data-exo-said="" className="exo-bubble">{block.said}</p>:null}
  <div data-exo-reply="" className="exo-reply">{block?.working?<p role="status" aria-live="polite" className="exo-activity"><span className="exo-shimmer">{block.activity??FIRST_STEP}</span></p>
   :block?.words&&!slot?<ClosingWords words={block.words}/>:null}</div>
  {!block?.working&&block?.words&&slot?createPortal(<ClosingWords words={block.words}/>,slot):null}
  {error&&<p role="alert" className="text-destructive">{error}</p>}
 </section>;
}

/** Where the words Exo ended a turn with go on the page in view: right under its title (the page's first block, when it is a
 *  heading), in a slot this block keeps there; none on a page without a title, where they stay at the top of the page. The
 *  slot is outside the page model: rendered per turn, never stored in the page. */
function useTitleSlot(anchor:HTMLElement|null,page:string|undefined){
 const[slot,setSlot]=useState<HTMLElement|null>(null);
 useEffect(()=>{
  const root=anchor?.parentElement;setSlot(null);if(!root||!page)return;
  const el=document.createElement('div');el.setAttribute('data-exo-remark-slot','');
  const place=()=>{
   const first=root.querySelector(`.exo-stage [data-surface="${CSS.escape(page)}"] .a2ui-text`),title=first?.firstElementChild&&/^H[1-3]$/.test(first.firstElementChild.tagName)?first.parentElement:null;// A2UI 1.0: a heading is the Text's Markdown
   if(!title){if(el.isConnected){el.remove();setSlot(null);}return;}
   if(title.nextSibling!==el){title.after(el);setSlot(el);}
  };
  const watch=new MutationObserver(place);watch.observe(root,{childList:true,subtree:true});place();
  return()=>{watch.disconnect();el.remove();};
 },[anchor,page]);
 return slot;
}

/** Words Exo ended its turn with, drawn as part of the page (spec E8): the one Markdown renderer's block mode (./markdown.ts, sanitized) and body
 *  text, marked as Exo's remark (a look no page block has, so Exo cannot draw it); not a reply strip. Rendered per turn from
 *  the journal, never kept in the page. */
function ClosingWords({words}:{words:string}){
 const[html,setHtml]=useState('');
 useEffect(()=>{let live=true;void renderBlock(words).then(h=>{if(live)setHtml(h.trim());});return()=>{live=false;};},[words]);
 return <div data-exo-remark="" className="exo-generated exo-closing exo-remark" aria-label="Exo"><span className="a2ui-text body" dangerouslySetInnerHTML={{__html:html}}/></div>;
}

/** `page`: the page in view, journaled beside each send as the page it came from (spec E10). */
export function SurfaceInput({threadId,page}:{threadId:string|null;page?:string}){
 const rpc=useRpc<typeof rpcContract>();
 const[text,setText]=useState(''),[sending,setSending]=useState(false),[error,setError]=useState('');
 const send=useCallback(async()=>{
  if(!threadId||sending||!text.trim())return;setSending(true);setError('');
  try{await rpc.call('exo_send',{threadId,text,...(page?{page}:{})});setText('');for(const listener of sent)listener(threadId,text);}
  catch(e){setError(String(e));}finally{setSending(false);}
 },[threadId,page,sending,text,rpc]);
 const submit=(e:FormEvent)=>{e.preventDefault();void send();};
 const keys=(e:KeyboardEvent<HTMLTextAreaElement>)=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send();}};
 return <div className="exo-dock"><div aria-hidden="true" className="exo-fade"/><form aria-label="Message Exo" onSubmit={submit} className="exo-input flex items-end gap-2">
  <textarea aria-label="Message" value={text} onChange={e=> { setText(e.target.value); }} onKeyDown={keys} rows={2} disabled={!threadId}
   placeholder={threadId?'Message Exo':'Exo is not attached yet.'} className="min-w-0 flex-1 resize-none rounded-md border border-border bg-transparent px-3 py-2 text-sm"/>
  <button type="submit" disabled={!threadId||sending||!text.trim()} className="rounded-md border border-border px-3 py-2 text-sm hover:bg-accent">Send</button>
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 </form></div>;
}
