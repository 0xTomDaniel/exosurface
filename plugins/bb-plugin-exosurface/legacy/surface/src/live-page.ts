// The live page: one surface's pages as its host tells them, and the rules for acting on them. No React and no host here.
// Edited inputs are saved to the page (no message, no turn) after 900 ms in which nothing changed, a delivery included: one
// save at a time, one page's edits in each, on the revision held, and kept in the view until the page shows them. A save the
// host refuses says nothing; the next change tries again. While Exo is busy or drawing nothing is saved and presses are ignored.
import {WorkspaceView} from './workspace-view.ts';
import type {Following,PageNow,ScreenHost} from './screen-host.ts';
import type {PressAction} from './workspace.ts';
const QUIET_MS=900,MAX_UPDATES=16;
export class LivePage{
 private readonly host:ScreenHost;private readonly on:{changed:()=>void;accepted:()=>void};
 private readonly view:WorkspaceView;private readonly following:Following;
 private state:PageNow|null=null;private error='';private acting=false;private saving=false;private closed=false;
 private quiet:ReturnType<typeof setTimeout>|undefined;
 /** `surface`: none is Home. `on.changed`: `now` may read differently; `on.accepted`: the host accepted a press. */
 constructor(host:ScreenHost,surface:string|undefined,on:{changed:()=>void;accepted:()=>void},catalogs?:ConstructorParameters<typeof WorkspaceView>[2]){
  this.host=host;this.on=on;
  this.view=new WorkspaceView(a=>{void this.press(a);},()=>{this.changed();},catalogs);
  this.following=host.followPage(surface,()=>this.view.epoch?this.view.cursor():null,{
   page:now=>{this.view.accept(now.delivery);this.state=now;this.error='';this.changed();},
   failed:message=>{this.error=message;this.on.changed();}});
 }
 get now(){return {view:this.view,threadId:this.state?.threadId??null,ready:this.state?.ready??false,busy:this.busy,error:this.error};}
 private get busy(){return this.acting||!!this.state?.streaming||!!this.view.preview||!!this.view.committed?.incomplete;}
 refresh(){this.following.refresh();}
 close(){this.closed=true;clearTimeout(this.quiet);this.following.stop();this.view.dispose();}
 press(action:PressAction){return this.act(async threadId=>{if(await this.host.press(threadId,this.view.committed?.revision??0,action))this.on.accepted();});}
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
 /** Something changed: the quiet before a save starts over. */
 private changed(){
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
