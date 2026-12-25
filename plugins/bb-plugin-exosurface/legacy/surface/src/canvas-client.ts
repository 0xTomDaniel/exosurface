// Command-only owner connection for shared canvas state: no attachment, no model call.
// Keep owner-graph modules relocatable: this reply guard needs no runtime dependency.
function ownerResponse(value:unknown):{id:string;ok?:boolean;error?:string|null}{
 if(typeof value!=='object'||value===null||!('id' in value)||typeof value.id!=='string'||('ok' in value&&value.ok!==undefined&&typeof value.ok!=='boolean')||('error' in value&&value.error!==undefined&&value.error!==null&&typeof value.error!=='string'))throw Error('Invalid owner response');
 return {id:value.id,...('ok' in value&&typeof value.ok==='boolean'?{ok:value.ok}:{}),...('error' in value&&(typeof value.error==='string'||value.error===null)?{error:value.error}:{})};
}
import {assertOwnerCommand,MAX_OWNER_COMMAND_UNITS} from './canvas-input.ts';
import type {Turn} from './persons-turn.ts';
import type {PressEntry} from './press-line.ts';
import{createConnection}from'node:net';import{join}from'node:path';import{HOME}from'./state.ts';
export interface CanvasData {revision:number;surfaceId:string;updates:{path:string;value?:unknown}[];mutationId:string;source:'edit'|'press';keep?:true|undefined}
export function canvasDataViaOwner(threadId:string,request:CanvasData,home=HOME):Promise<void>{return ownerCommand(threadId,'canvas-data',request,home);}
export interface CanvasRestore {surfaceId:string;revision:number;updates:{path:string;value?:unknown}[];mutationId:string;announced?:boolean}
export function restoreViaOwner(threadId:string,request:CanvasRestore,home=HOME):Promise<void>{return ownerCommand(threadId,'canvas-restore',request,home);}
/** The pressed button's label beside the press line, and the page the press came from (press-line.ts), journaled
 *  just before its message is sent. */
export function pressViaOwner(threadId:string,request:PressEntry&{mutationId:string},home=HOME):Promise<void>{return ownerCommand(threadId,'canvas-press',request,home);}
// A turn's command: up to three parts, each under the page command's own bound with the turn's id, and the whole under this one.
const MAX_TURN_UNITS=3*MAX_OWNER_COMMAND_UNITS+1000;
export function assertTurnCommand(turn:Turn){
 const {id,...parts}=turn;for(const part of Object.values(parts))assertOwnerCommand({...part,mutationId:id});
 if(JSON.stringify(turn).length>MAX_TURN_UNITS)throw Error(`Turn exceeds ${String(MAX_TURN_UNITS)} serialized UTF-16 units. Nothing was changed or sent.`);
}
/** A person's whole turn (persons-turn.ts), kept in the thread's Pi just before its message is sent. */
export function turnViaOwner(threadId:string,turn:Turn,home=HOME):Promise<void>{assertTurnCommand(turn);return askOwner(threadId,'canvas-turn',turn.id,turn,home);}
function ownerCommand(threadId:string,type:string,request:{mutationId:string},home:string):Promise<void>{assertOwnerCommand(request);return askOwner(threadId,type,request.mutationId,request,home);}
function askOwner(threadId:string,type:string,id:string,request:object,home:string):Promise<void>{return new Promise((resolve,reject)=>{
 const s=createConnection(join(home,'owner/rpc.sock'));let buffer='',done=false;const end=(e?:Error)=>{if(done)return;done=true;s.destroy();if(e)reject(e);else resolve();};
 s.setEncoding('utf8');s.setTimeout(10000);s.once('timeout',()=> { end(Error('Canvas edit timed out')); });s.once('error',()=> { end(Error('Clone owner unavailable')); });
 s.once('connect',()=>s.write(JSON.stringify({id,type,threadId,request})+'\n'));
 s.on('data',v=>{buffer+=typeof v==='string'?v:v.toString('utf8');if(buffer.length>16000){ end(Error('Owner response exceeds bound')); return; }let i:number;while((i=buffer.indexOf('\n'))>=0){const l=buffer.slice(0,i);buffer=buffer.slice(i+1);try{const r=ownerResponse(JSON.parse(l));if(r.id===id)end(r.ok?undefined:Error(r.error??'Canvas edit rejected'));}catch{end(Error('Invalid owner response'));}}});
 s.once('close',()=>{if(!done)end(Error('Owner disconnected'));});});}
