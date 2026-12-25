// The live page: one surface's pages as its host tells them, and the rules for acting on them. No React and no host here.
// Edited inputs are saved to the page (no message, no turn) after 900 ms in which nothing changed, a delivery included: one
// save at a time, one page's edits in each, on the revision held, and kept in the view until the page shows them. A save the
// host refuses says nothing; the next change tries again. While Exo is busy or drawing nothing is saved and presses are ignored:
// busy from an accepted press or send until its turn ends (exo-work.ts).
import {WorkspaceView} from './workspace-view.ts';
import {exoWork,type ExoWork} from './exo-work.ts';
import {pressedLabel} from './canvas-memory.ts';
import type {Following,PageNow,ScreenHost} from './screen-host.ts';
import type {PressAction} from './workspace.ts';
const QUIET_MS=900,MAX_UPDATES=16;
export class LivePage{
 private readonly host:ScreenHost;private readonly on:{changed:()=>void;accepted:()=>void};
 private readonly view:WorkspaceView;private readonly following:Following;
 private state:PageNow|null=null;private error='';private acting=false;private saving=false;private closed=false;
 private quiet:ReturnType<typeof setTimeout>|undefined;
 private work:ExoWork|null=null;private unlisten:(()=>void)|undefined;private worked=false;private taking=false;
 /** `surface`: none is Home. `on.changed`: `now` may read differently; `on.accepted`: the host accepted a press. */
 constructor(host:ScreenHost,surface:string|undefined,on:{changed:()=>void;accepted:()=>void},catalogs?:ConstructorParameters<typeof WorkspaceView>[2]){
  this.host=host;this.on=on;
  this.view=new WorkspaceView(a=>{void this.press(a);},()=>{this.changed();},catalogs);
  this.following=host.followPage(surface,()=>this.view.epoch?this.view.cursor():null,{
   page:now=>{
    // One tell for the whole state, once all of it is taken.
    this.taking=true;try{this.view.accept(now.delivery);this.state=now;this.error='';this.join(now.threadId);this.work?.pages(now.streaming);}finally{this.taking=false;}
    this.changed();},
   failed:message=>{this.error=message;this.on.changed();}});
 }
 get now(){return {view:this.view,threadId:this.state?.threadId??null,ready:this.state?.ready??false,busy:this.busy,error:this.error,turn:this.work?.now};}
 private get busy(){return this.acting||!!this.work?.now.working||!!this.view.preview||!!this.view.committed?.incomplete;}
 refresh(){this.following.refresh();}
 close(){this.closed=true;clearTimeout(this.quiet);this.unlisten?.();this.following.stop();this.view.dispose();}
 press(action:PressAction){
  const{committed}=this.view;
  return this.pressed(committed?pressedLabel(committed,action):action.sourceComponentId,threadId=>this.host.press(threadId,committed?.revision??0,action));
 }
 /** A press the host sends in its own way (BB: on an earlier version of the page), by the button's label; whether it was accepted. */
 async pressed(label:string,send:(threadId:string)=>Promise<boolean>):Promise<boolean>{
  let accepted=false;
  await this.act(async threadId=>{accepted=await exoWork(this.host,threadId).take(label,()=>send(threadId));if(accepted)this.on.accepted();});
  return accepted;
 }
 async keep(surfaceId:string){
  const revision=this.view.committed?.revision;if(revision===undefined)return;
  await this.act(async threadId=>{await this.host.edit(threadId,revision,{surfaceId,updates:[],keep:true});this.refresh();});
 }
 /** One act of the person at a time, none while Exo is busy; a refusal is shown. */
 private async act(send:(threadId:string)=>Promise<void>){
  const threadId=this.state?.threadId;if(!threadId||this.busy)return;
  this.acting=true;this.error='';this.changed();
  try{await send(threadId);}catch(e){this.error=String(e);}finally{this.acting=false;this.changed();}
 }
 /** Follows Exo's work on the surface the pages are of. */
 private join(threadId:string|null){
  if(threadId===(this.work?.threadId??null))return;
  this.unlisten?.();this.work=threadId===null?null:exoWork(this.host,threadId);
  this.unlisten=this.work?.listen({behind:()=>{this.refresh();},changed:()=>{
   const working=!!this.work?.now.working;if(working!==this.worked){this.worked=working;this.changed();}else if(!this.taking)this.on.changed();}});
 }
 /** Something changed: the quiet before a save starts over. */
 private changed(){
  if(this.taking)return;
  clearTimeout(this.quiet);
  if(!this.closed&&!this.busy&&!this.saving&&this.view.drafts.edits.size>0)this.quiet=setTimeout(()=>{void this.save();},QUIET_MS);
  this.on.changed();
 }
 private async save(){
  const threadId=this.state?.threadId,revision=this.view.committed?.revision,edits=[...this.view.drafts.edits.values()],surfaceId=edits[0]?.surfaceId;
  if(!threadId||revision===undefined||surfaceId===undefined)return;
  this.saving=true;
  try{await this.host.edit(threadId,revision,{surfaceId,updates:edits.filter(d=>d.surfaceId===surfaceId).slice(0,MAX_UPDATES).map(({path,value})=>({path,value}))});}
  catch{/* stale or busy: the edits stay, and the answer to this refresh starts the quiet again */}finally{this.saving=false;this.refresh();}
 }
}
