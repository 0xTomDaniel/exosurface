// Whether Exo works on a surface, and on what: the one answer the Exo block, the status line and the page's inertness read (spec
// pages-and-activity E4, E8, E9, F6; #416). No React and no host here. It is made of what the host tells of the turn and of the pages
// (screen-host.ts), and of the person's own act: an accepted send or press shows as working itself, from its acceptance until the
// turn it started ends, whatever the host still tells of the time before. An act's turn is the first one whose message is another than
// the thread's latest just before the act. A host that names no messages: the turn is Exo seen at work since the act, or a turn that
// reads differently on the same page or has the act's words. If no turn starts, the act ends when a host that said it waits for its
// turn says so no longer, else after 30 s in which the host told Exo idle; the only clock here.
import type {Following,ScreenHost,Turn} from './screen-host.ts';
import {FIRST_STEP} from '../../primary/src/first-step.ts';
const UNSTARTED_MS=30_000;
/** `before`: the turn just before the act, null when the host could not say, undefined until it answers; `page`: the page it was asked
 *  on. `ahead`: what the acts before it said whose turns had not started. `seen`: Exo at work since. `waits`: the host said the act
 *  waits for its turn. `over`: its turn has ended, the pages not told since. */
interface Act{said:string;typed:boolean;before:Turn|null|undefined;page:string|undefined;ahead:string[];seen:boolean;waits:boolean;over:boolean;idleMs:number}
/** `words`: none while working. `error`: why the turn cannot be told, or that Exo has not started. */
export interface Work{working:boolean;said:string;words:string;activity?:string;error:string}
/** `changed`: `now` reads differently. `behind`: the turn is over, and the pages last told are from before that: ask for them. */
interface Listener{changed:()=>void;behind?:()=>void}
export class ExoWork{
 readonly threadId:string;private readonly host:ScreenHost;private readonly listeners=new Set<Listener>();
 private following:Following|null=null;private page:string|undefined;
 // What the host last told: the turn (none since the act, or since the page in view changed), the pages' own busy flag.
 private turn:Turn|null=null;private streaming=false;private step:string|undefined;private failed='';
 private act:Act|null=null;private lost:Act|null=null;
 private clock:{since:number;timer:ReturnType<typeof setTimeout>}|null=null;
 now:Work={working:false,said:'',words:'',error:''};
 constructor(host:ScreenHost,threadId:string){this.host=host;this.threadId=threadId;}
 /** The turn is followed while anyone listens; the person's act is kept when nobody does. Returns the stop. */
 listen(listener:Listener){
  this.listeners.add(listener);if(!this.following)this.follow();
  return()=>{if(!this.listeners.delete(listener)||this.listeners.size>0)return;this.unfollow();this.page=undefined;this.streaming=false;this.tell();};
 }
 /** The page in view, whose own latest turn shows when Exo does not work on an act (#134); none, the thread's. */
 show(page:string|undefined){if(page===this.page)return;this.page=page;if(!this.following)return;this.unfollow();this.follow();this.tell();}
 /** The pages say whether Exo is at work. A change makes the turn last told old, so it is asked for again;
  *  so is an idle tell while an act waits for its turn. */
 pages(streaming:boolean){
  if(streaming!==this.streaming){
   this.streaming=streaming;if(this.act){this.act.seen||=streaming;this.act.over=false;this.turn=null;}
   this.following?.refresh();
  }else if(!this.act?.over){
   // A turn can begin and end between two tells of the pages. Not while they say Exo works: an idle turn then asks for the pages
   // (`behind`), and the two would ask each other without end.
   if(!streaming&&this.act&&this.turn&&!this.turn.working)this.following?.refresh();
   return;
  }
  this.settle(true);
 }
 /** The person's act: shown as working once `send` says the host accepted it; refused (or rejected), all stays as it was. `typed`: a
  *  message, not a press. */
 async take(said:string,send:()=>Promise<boolean>,typed=false):Promise<boolean>{
  // Asked before the act goes out, which does not wait for the answer.
  const act:Act={said,typed,before:undefined,page:this.page,ahead:[],seen:false,waits:false,over:false,idleMs:0};
  const before=this.host.turn(this.threadId,act.page).catch(()=>null);
  if(!await send())return false;
  const older=this.act;this.count(false);this.lost=null;this.turn=null;this.step=undefined;this.act=act;
  this.following?.refresh();this.tell();
  void before.then(turn=>{if(older&&turn&&!this.begun(older,turn))act.ahead=[...older.ahead,older.said];act.before=turn;if(this.act===act)this.settle();});
  return true;
 }
 private follow(){
  this.following=this.host.followTurn(this.threadId,this.page,{
   turn:now=>{this.turn=now;this.failed='';this.settle();if(!now.working&&(this.streaming||this.act?.over))for(const l of this.listeners)l.behind?.();},
   failed:message=>{this.failed=message;this.count(false);this.tell();}});
 }
 private unfollow(){this.following?.stop();this.following=null;this.turn=null;this.failed='';this.count(false);}
 /** Whether `turn` is the act's own, or one after it. */
 private begun(act:Act,turn:Turn){
  if(act.before===undefined)return false;
  const was=act.before?.messageId;
  if(was===undefined||turn.messageId===undefined){
   act.seen||=this.streaming||turn.working;
   return act.seen||(act.before!==null&&(act.page===this.page||turn.said===act.said)&&(turn.said!==act.before.said||turn.words!==act.before.words));
  }
  if(turn.messageId===was)return false;
  const older=act.ahead.indexOf(turn.said);if(older<0)return true;
  // The turn of an act before it: its own is still to come.
  act.ahead=act.ahead.slice(older+1);act.before=turn;return false;
 }
 private settle(pagesTold=false){
  const{act,lost,turn}=this,atWork=this.streaming||!!turn?.working;let idle=false;
  if(turn&&lost&&(atWork||this.begun(lost,turn)))this.lost=null;
  if(turn&&act){
   if(this.begun(act,turn)){
    // The page is live again only with the turn's result on it.
    act.over=!atWork;if(act.over&&(pagesTold||![...this.listeners].some(l=>l.behind)))this.act=null;
   }
   // The act's words with the old message: it waits for its turn, unless the turn before said the same (a press names no message).
   else if(atWork)act.waits||=turn.working&&turn.said===act.said&&(act.typed||(!!act.before&&act.before.said!==act.said));
   else if(act.waits)this.giveUp();
   else{idle=true;this.step=undefined;}
  }
  this.count(idle);this.tell();
 }
 private giveUp(){this.count(false);this.lost=this.act;this.act=null;}
 /** The 30 s, counted only while the host tells Exo idle and the act's turn has not started. */
 private count(idle:boolean){
  if(idle&&!this.clock&&this.act)this.clock={since:Date.now(),timer:setTimeout(()=>{this.giveUp();this.tell();},UNSTARTED_MS-this.act.idleMs)};
  if(idle||!this.clock)return;
  clearTimeout(this.clock.timer);if(this.act)this.act.idleMs+=Date.now()-this.clock.since;this.clock=null;
 }
 private tell(){
  const{act,turn}=this,working=!!act||this.streaming||!!turn?.working;
  if(!working)this.step=undefined;else if(turn?.working)this.step=turn.activity;
  const now:Work={working,said:act?.said??turn?.said??'',words:working?'':turn?.words??'',...(working?{activity:this.step??FIRST_STEP}:{}),error:this.lost?'Exo has not started.':this.failed};
  if(JSON.stringify(now)===JSON.stringify(this.now))return;
  this.now=now;for(const l of this.listeners)l.changed();
 }
}
const works=new WeakMap<ScreenHost,Map<string,ExoWork>>();
/** The surface's one ExoWork on this host, kept while the person looks at another surface. */
export function exoWork(host:ScreenHost,threadId:string):ExoWork{
 const all=works.get(host)??new Map<string,ExoWork>(),work=all.get(threadId)??new ExoWork(host,threadId);
 works.set(host,all.set(threadId,work));return work;
}
