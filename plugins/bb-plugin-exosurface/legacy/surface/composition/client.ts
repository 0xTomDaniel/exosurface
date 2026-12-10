import {createConnection} from 'node:net';
import {join} from 'node:path';
import {HOME} from '../src/state.ts';
import type {Mode} from './provider.ts';
// Transport-owned structural copy; archived engine remains intact and unreachable.
export interface CompositionRequest {runId:string;baseRevision:number;mode:Mode;prompt:string;resumeRunId?:string|undefined}
// One non-attaching command connection. Never launches Pi or replaces a view owner.
export function composeViaOwner(threadId:string,request:CompositionRequest):Promise<void>{
 return new Promise((resolve,reject)=>{
  const socket=createConnection(join(HOME,'owner/rpc.sock'));let buffer='',done=false;
  const finish=(error?:Error)=>{if(done)return;done=true;socket.destroy();error?reject(error):resolve();};
  socket.setEncoding('utf8');socket.setTimeout(60000);socket.once('timeout',()=> { finish(Error('Composition command timed out; inspect native run before retrying')); });socket.once('error',()=> { finish(Error('Existing clone owner unavailable; no fallback spawned')); });
  socket.once('connect',()=>socket.write(JSON.stringify({id:request.runId,type:'compose',threadId,request})+'\n'));
  socket.on('data',chunk=>{buffer+=chunk;if(buffer.length>16000){ finish(Error('Owner response exceeds bound')); return; }let at:number;while((at=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,at);buffer=buffer.slice(at+1);try{const v:unknown=JSON.parse(line);if(typeof v!=='object'||v===null||!('id' in v)||!('ok' in v))throw Error('Invalid owner response');if(v.id===request.runId)finish(v.ok?undefined:Error('Native composition request rejected; inspect retained state'));}catch{finish(Error('Invalid owner response'));}}});
  socket.once('close',()=>{if(!done)finish(Error('Owner disconnected; inspect retained native run before retrying'));});
 });
}
