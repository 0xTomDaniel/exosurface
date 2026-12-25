// Mock-BB harness on the LIVE entry points (#67), shared by test/parallel-threads.test.ts and demo/surfaces.
// Real: package.json bb.server (server.ts: canonical_setup and thread_bind RPCs, its message.dispatch hook), bb.host
// (host.ts) as a child process on JSON-RPC stdio, the release owner (legacy/primary/release-owner.ts) as its own process,
// the packaged runtime (dist/, so build:owner and build:runtime first), and the real Pi 1.10 CLI.
// Fake only at the boundaries: BB (sdk + JSON-RPC peer; spawn runs the registered dispatch hook as BB does), OptChat (a
// Pi extension holding the profile lock and binding entry, plus its profile API module) and the model (a Pi
// provider of its own, STAND_IN, answered by an offline stream; a Pi that loads no extension, as the surface namer, reaches
// the fake model over
// HTTP, test/fake-model-http.ts, through the agent folder's models.json).
import { required } from './required.ts';
import { fakeModelHttp } from './fake-model-http.ts';
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, realpathSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn, type ChildProcess } from 'node:child_process';
import { reaped, PARENT_WATCH } from './reap.ts';
import { settled } from './wait.ts';
import { SHIPPED } from './shipped.ts';
import { z } from 'zod';
import type { BbPluginApi, PluginRpcMethodContract, StandardSchemaV1InferOutput } from '@get-bb/plugin-sdk';
import { threadDeltaNotificationParamsSchema, type ThreadDeltaNotificationParams } from '@get-bb/plugin-sdk/provider-bridge';

type NativeRpcContract = typeof import('../server.ts').rpcContract;
type FixtureRpc = {
  -readonly [Method in keyof NativeRpcContract]: (input: unknown) => Promise<StandardSchemaV1InferOutput<NativeRpcContract[Method]['output']>>;
};

export const PLUGIN = resolve(import.meta.dirname, '..');
const PI_CLI = realpathSync(join(PLUGIN, 'node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js'));
const PI_AI = pathToFileURL(join(PLUGIN, 'node_modules/@earendil-works/pi-ai/dist/index.js')).href;
// The fake model validates what it reads from the test's files with the plugin's own Zod.
const ZOD = import.meta.resolve('zod');
/** The Pi provider that serves the shipped main model offline: its own name, never the vendor's, so Exo still reads the
 *  vendor's capabilities from Pi's catalog and not from this bare entry. */
const STAND_IN = 'fixture-model';
export const INSTRUCTIONS = '# Exo\n\nThe one Exo instructions source.\n';

// OptChat 0.15.3 profile API surface used by src/optchat-init.ts (profilePath, createProfile, loadConfig, saveConfig, readInstructions).
const FAKE_PROFILES = `import{existsSync,mkdirSync,readFileSync,writeFileSync}from'node:fs';import{join}from'node:path';
export const profilePath=n=>{if(!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(n))throw Error('bad profile name');return join(process.env.OPTCHAT_HOME,'profiles',n);};
export function createProfile(n){const d=profilePath(n);if(existsSync(d))throw Error('Profile already exists: '+n);mkdirSync(d,{recursive:true});saveConfig(d,{compactor:{provider:'fixture',model:'compactor',thinking:'low'},subagent:{provider:'fixture',model:'subagent',thinking:'high'}});writeFileSync(join(d,'AGENTS.md'),'# '+n+'\\n\\nThis is the '+n+' profile.\\n');}
export const loadConfig=d=>JSON.parse(readFileSync(join(d,'config.json'),'utf8'));
export const saveConfig=(d,c)=>writeFileSync(join(d,'config.json'),JSON.stringify(c));
export const readInstructions=d=>readFileSync(join(d,'AGENTS.md'),'utf8');`;

// OptChat as Pi sees it: --optchat-profile, one Pi per profile (lock.sock answering "<profile> · PID <pid> · ..."), the
// optchat.profile session entry. The model: a "call: <JSON>" prompt makes that one update_exosurface call; a "together" prompt is answered only once another profile's turn is running
// too, so a refused or queued second turn leaves the first unanswered ("ALONE"); a "quiet:" prompt gets a turn with no words;
// a "hold:" prompt is answered only once the test releases that profile's turn (release()), so another surface opens while it
// runs however long that takes ("hold: quiet: ..." is a held turn with no words); a "fail:" prompt gets a turn the provider
// fails before any streamed reasoning, tool call or words ("hold: fail: ..." fails once released); a "steps: <topic>" prompt is
// answered in several steps, once the turn's first step ("Reading your message") has been seen: a reasoning summary headed "**Planning the <topic>**", a read of <topic>.md, then reasoning
// with no bold headline (as Claude's summaries may come), then the reply. It holds each step until stepsTurn has seen its line.
// A "parts: <JSON>" prompt ({tool?, parts, fails?}) is answered by one tool call written part by part, its parts together the
// call's arguments, each held until partsTurn releases it, as are the end of the call and, once it is answered, the end of the turn, which has no words. With
// fails, the provider fails instead of ending the call.
const FAKE_OPTCHAT = `import{createServer}from'node:net';import{appendFileSync,existsSync,mkdirSync,readdirSync,readFileSync,rmSync,writeFileSync}from'node:fs';import{join}from'node:path';
import{createAssistantMessageEventStream}from${JSON.stringify(PI_AI)};import{z}from${JSON.stringify(ZOD)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),arg=f=>process.argv.includes(f)?process.argv[process.argv.indexOf(f)+1]:undefined;
// stock: the pinned OptChat (liveFixture({ optchat: 'pinned' })) owns the flag, profile lock, binding and context; this is then only the model.
export default function optchat(pi,stock=false){
 if(!stock)pi.registerFlag('optchat-profile',{description:'OptChat profile',type:'string'});
 let lock,recorded=false;const started=[];
 pi.on('message_start',e=>{started.push(e.message);});
 pi.on('session_start',async(_e,ctx)=>{
  const name=pi.getFlag('optchat-profile');if(typeof name!=='string')return;const dir=join(process.env.OPTCHAT_HOME,'profiles',name);
  if(!stock&&!lock){lock=createServer(s=>s.end(name+' · PID '+process.pid+' · fixture'));await new Promise((ok,no)=>{lock.once('error',no);lock.listen(join(dir,'lock.sock'),ok);});}
  if(!stock&&!ctx.sessionManager.getEntries().some(e=>e.type==='custom'&&e.customType==='optchat.profile'))pi.appendEntry('optchat.profile',{name});
  if(process.env.EXO_BB_INFO_FILE&&!recorded){recorded=true;appendFileSync(join(process.env.OPTCHAT_HOME,'pi-runs.jsonl'),JSON.stringify({pid:process.pid,profile:name,cwd:process.cwd(),model:arg('--provider')+'/'+arg('--model')+'/'+arg('--thinking'),instructions:readFileSync(join(dir,'AGENTS.md'),'utf8'),pageExtensions:process.argv.some(a=>a.endsWith('workspace-extension.js')),compactionPoints:process.argv.filter((a,i)=>process.argv[i-1]==='-e'&&a.endsWith('/compaction-point.js')),sessionFile:ctx.sessionManager.getSessionFile()})+'\\n');}
 });
 pi.on('session_shutdown',()=>{lock?.close();});
 // A changing OptChat system prompt is journaled by Pi between the origin entry and the user's message.
 if(!stock)pi.on('input',()=>{if(existsSync(join(process.env.OPTCHAT_HOME,'system-prompt')))pi.setActiveTools(pi.getActiveTools().filter(name=>name!=='read'));});
 // OptChat assembles the final request in context_with_system, its system prompt first; the pages extension, loaded after
 // it, then attaches the page state (legacy/surface/src/workspace-frame.ts).
 // Like OptChat, the run's own messages reach the model as message events delivered them: a custom message Pi never
 // announced with message_end (OptChat's run record) does not reach the model.
 const announced=[],key=m=>m.customType+' '+JSON.stringify(m.content);
 pi.on('message_end',e=>{if(e.message.role==='custom')announced.push(key(e.message));});
 // Loaded after the pages extension, whose own reading of the same part is then done: partsTurn waits for this line.
 pi.on('message_update',e=>{if(e.assistantMessageEvent.type==='toolcall_delta')appendFileSync(join(process.env.OPTCHAT_HOME,'parts.jsonl'),'{}\\n');});
 if(!stock)pi.on('context_with_system',e=>{const seen=[...announced],told=m=>{const i=seen.indexOf(key(m));if(i<0)return false;seen.splice(i,1);return true;};
  const messages=e.messages.filter(m=>m.role!=='custom'||told(m));
  return {messages:[...messages.filter(m=>m.role==='system'),...messages.filter(m=>m.role!=='system')]};});
 // OptChat's status line of agents at work: the text a test writes to OPTCHAT_HOME/at-work, none without it. Last, and only
 // with new input, never after a tool result, as OptChat's buildContext places it. OptChat sends it from context_with_system,
 // which native-optchat.ts keeps off Pi's context today; this fake sends it from Pi's context event, which reaches the request.
 if(!stock)pi.on('context',e=>{const atWork=join(process.env.OPTCHAT_HOME,'at-work');if(!existsSync(atWork)||e.messages.at(-1)?.role==='toolResult')return;
  return {messages:[...e.messages,{role:'user',content:[{type:'text',text:readFileSync(atWork,'utf8')}],timestamp:0}]};});
 // The shipped main model (test/shipped.ts) and Sol, each answered by this offline stream.
 for(const[provider,id]of[${JSON.stringify([STAND_IN, SHIPPED.main.id])},['openai-codex','gpt-6.1-sol']])pi.registerProvider(provider,{baseUrl:'http://fixture.invalid',apiKey:'fixture-not-a-secret',api:provider==='${STAND_IN}'?'anthropic-messages':'openai-codex-responses',
  models:[{id,name:'fixture',reasoning:true,input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},contextWindow:200000,maxTokens:8192}],
  streamSimple:(model,context,options)=>{const stream=createAssistantMessageEventStream();
   const message={role:'assistant',api:model.api,provider:model.provider,model:model.id,content:[],timestamp:Date.now(),stopReason:'stop',usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
   void(async()=>{
   const effort=options?.reasoning;
   const controls=provider==='${STAND_IN}'?(effort?{thinking:{type:'adaptive'},output_config:{effort}}:{thinking:{type:'disabled'}}):{reasoning:{effort:effort??'none'}};
   const input=provider==='${STAND_IN}'?{messages:context.messages,max_tokens:model.maxTokens}:{input:context.messages};
   try{await options?.onPayload?.({model:model.id,stream:true,...input,...controls},model);}
   catch{message.stopReason='error';stream.push({type:'error',reason:'error',error:message});stream.end();return;}
   // OptChat's archival compactor (its own session id): logged apart and answered with one marked summary line.
   if(options?.sessionId==='optchat-compactor'){appendFileSync(join(process.env.OPTCHAT_HOME,'compactor-requests.jsonl'),JSON.stringify({messages:context.messages})+'\\n');const text='ARCHIVE-SUMMARY '+Date.now();message.content.push({type:'text',text});stream.push({type:'start',partial:message});stream.push({type:'done',reason:'stop',message});stream.end();return;}
   // Pi's own compaction (its summarization system prompt, pi-coding-agent compaction/utils.ts) is answered with "PI-SUMMARY:"
   // and the person's messages it was asked to summarize (the "[User]: " lines of its serialized conversation, 80 characters each).
   const partsText=c=>typeof c==='string'?c:(c??[]).filter(p=>p.type==='text').map(p=>p.text).join('');
   if(context.messages[0]?.role==='system'&&partsText(context.messages[0].content).startsWith('You are a context summarization assistant')){
    const asked=[...context.messages.slice(1).map(m=>partsText(m.content)).join('\\n').matchAll(/^\\[User\\]: (.*)$/gm)].map(x=>'- '+x[1].slice(0,80));
    const text='PI-SUMMARY: the person asked:\\n'+asked.join('\\n');message.content.push({type:'text',text});stream.push({type:'start',partial:message});stream.push({type:'done',reason:'stop',message});stream.end();return;}
   appendFileSync(join(process.env.OPTCHAT_HOME,'model-requests.jsonl'),JSON.stringify({profile:pi.getFlag('optchat-profile'),messages:context.messages,started:started.splice(0)})+'\\n');
   // Anthropic refuses a request that ends with Exo's own message (assistant prefill): so does this model.
   if(context.messages.at(-1)?.role==='assistant'){message.stopReason='error';message.errorMessage='400 This model does not support assistant message prefill. The conversation must end with a user message.';stream.push({type:'start',partial:message});stream.push({type:'error',reason:'error',error:message});stream.end();return stream;}
   // The person's messages, without what each request carries as a user message: the pages extension's page state and
   // OptChat's status line.
    const textOf=m=>typeof m.content==='string'?m.content:(m.content??[]).filter(p=>p.type==='text').map(p=>p.text).join('');
    const carried=m=>m.role==='user'&&(textOf(m).startsWith('Machine state of the surface')||textOf(m).startsWith('[OptChat status] '));
    // Nor the pages extension's send-backs (spec E11): its refusal of a words-only ending and its second look at a changed
    // page's closing words. The person's latest message stays the one answered; a default answer repeats its words.
    const returned=m=>m?.role==='user'&&textOf(m).startsWith('You changed the page and ended with words');
    const messages=context.messages.filter(m=>!carried(m)&&!(m.role==='user'&&(textOf(m).startsWith('Your words were not shown')||returned(m))));
    const last=messages.findLast(m=>m.role==='user'),said=typeof last?.content==='string'?last.content:(last?.content??[]).filter(p=>p.type==='text').map(p=>p.text).join('');
    const name=pi.getFlag('optchat-profile'),turns=join(process.env.OPTCHAT_HOME,'turns');stream.push({type:'start',partial:message});
    // "draw: <title>" draws a page with one input and one button on the thread's own pages, then answers once drawn.
    if(said.startsWith('draw: ')&&messages.at(-1)?.role==='user'){const title=said.slice(6).trim();
     const toolCall={type:'toolCall',id:'draw_'+Date.now(),name:'update_exosurface',arguments:{baseRevision:0,snapshot:'- region '+JSON.stringify(title)+' [ref=trip]:\\n  - textbox "Who" [ref=who]: Ada\\n  - button "Book" [ref=book] [action=book] [sends=who]'}};
     message.content.push(toolCall);message.stopReason='toolUse';stream.push({type:'toolcall_start',contentIndex:0,partial:message});stream.push({type:'toolcall_end',contentIndex:0,toolCall,partial:message});
     stream.push({type:'done',reason:'toolUse',message});stream.end();return;}
    const sentBack=textOf(context.messages.filter(m=>!carried(m)).at(-1)??{content:''}).startsWith('Your words were not shown');
    const held=async(topic,n)=>{const gate=join(process.env.OPTCHAT_HOME,'steps',topic+'-'+n);for(const end=Date.now()+60000;!existsSync(gate)&&Date.now()<end;)await sleep(25);rmSync(gate,{force:true});};
    if(said.startsWith('steps: ')&&!sentBack){const topic=said.slice(7).trim(),at=messages.at(-1)?.role,hold=n=>held(topic,n);
     const think=async deltas=>{const block={type:'thinking',thinking:''},i=message.content.push(block)-1;stream.push({type:'thinking_start',contentIndex:i,partial:message});
      for(const delta of deltas){block.thinking+=delta;stream.push({type:'thinking_delta',contentIndex:i,delta,partial:message});await sleep(50);}
      stream.push({type:'thinking_end',contentIndex:i,content:block.thinking,partial:message});};
     if(at==='user'){await hold(1);await think(['**Planning the '+topic+'**','\\n\\n','I should read the note first.']);await hold(2);
      const toolCall={type:'toolCall',id:'read_'+Date.now(),name:'read',arguments:{path:topic+'.md'}};message.content.push(toolCall);message.stopReason='toolUse';
      stream.push({type:'toolcall_start',contentIndex:message.content.length-1,partial:message});stream.push({type:'toolcall_end',contentIndex:message.content.length-1,toolCall,partial:message});
      stream.push({type:'done',reason:'toolUse',message});stream.end();return;}
     if(at==='toolResult'&&messages.at(-1).toolName==='read'){await hold(3);await think(['Now I can answer about the ',topic+'. ','A short reply will do.']);await hold(4);}}
    // "draw <ref>: <title>" draws a page about that topic as page <ref>; "draw <ref>: <title> beside <other>" also asks for
    // page <other> beside it. It tries revision 0 and, told the surface is further on, draws again on that revision.
    const page=/^draw ([a-z]+): (.+?)(?: beside ([a-z]+))?$/.exec(said),stale=messages.at(-1)?.role==='toolResult'?/the surface is at revision (\\d+)/.exec(textOf(messages.at(-1))):null;
    if(page&&(messages.at(-1)?.role==='user'||stale)){const[,ref,title,beside]=page,revision=Number(stale?.[1]??0);
     const toolCall={type:'toolCall',id:'draw_'+Date.now(),name:'update_exosurface',arguments:{baseRevision:revision,snapshot:'- region '+JSON.stringify(title)+' [ref='+ref+']:\\n  - heading '+JSON.stringify(title)+' [ref=title]',...(beside?{focus:ref,beside:[beside]}:{})}};
     message.content.push(toolCall);message.stopReason='toolUse';stream.push({type:'toolcall_start',contentIndex:0,partial:message});stream.push({type:'toolcall_end',contentIndex:0,toolCall,partial:message});
     stream.push({type:'done',reason:'toolUse',message});stream.end();return;}
    // "page: <title> | <closing words> | <line> ; <line> | <second ending>" answers through a page: draws page <title> (its
    // heading, then each line as a paragraph), then ends the turn with the closing words, none when empty. Sent back for
    // those words (spec E11's second look), it ends with <second ending> (none when empty), the same words when omitted. "ask: <title>" first answers only in
    // words; sent back (the pages extension's refusal, spec E11), it draws page <title> instead and ends with no words.
    // "words: <text>" answers only in words, <text>, every time. Each draw tries revision 0 and, told the surface is further
    // on, draws again on that revision.
    // A message the test scripted in OPTCHAT_HOME/answers.json ({message: form}) is answered as that form, so the bubble
    // shows the person's own words.
    const answers=join(process.env.OPTCHAT_HOME,'answers.json'),script=existsSync(answers)?z.record(z.string(),z.string()).parse(JSON.parse(readFileSync(answers,'utf8')))[said]:undefined;
    // "note <ref>: <text> | <closing words>" answers on page <ref>: adds <text> as its last paragraph (an edit), then ends
    // with the closing words, none when empty. Closing words may span lines (Markdown).
    // "recall: <title> | <word>,<word>" (scripted) answers on page <title> with one line per earlier message of this request that
    // holds one of the words, oldest first (its first 160 characters): an answer that is only what the request carried (#358).
    // "archive: <title> | <phrase>" (scripted) navigates OptChat's archive (#360): search for <phrase>, zoom into the oldest
    // hit, every page of it (zoom's "next page: offset N"), ask its date, then answers on page <title> with where and when the
    // match is, never quoting <phrase>: the number of matches, the zoomed message's first two lines save any holding <phrase>,
    // its length when paged, and the date, each as the tools returned them. "archive: <title> | <phrase> | <kind>" takes the
    // oldest hit of that archive kind; for kind tool (a call) first the message after each hit, oldest first, the call's result,
    // until one names the page version the call committed ("Surface revision N: drew page P"), then that hit, and reads
    // that version with read_exosurface (#361).
    const nav=typeof script==='string'?/^archive: (.+?) \\| (.+?)(?: \\| (user|talk|tool|echo|note|work))?$/.exec(script):null,since=messages.slice(messages.lastIndexOf(last)+1),results=n=>since.filter(m=>m.role==='toolResult'&&m.toolName===n).map(textOf),result=n=>results(n).at(-1);
    const hits=nav&&result('search')?[...(result('search')??'').matchAll(/^(\\d+)(?: \\(in [^)]*\\))? · [^\\n]*? · (?:\\[IMP[^\\]]*\\] )?(\\w+)(?: \\([^)]*\\))?: /gm)].filter(h=>!nav[3]||h[2]===nav[3]).map(h=>Number(h[1])).reverse():[];
    const resultOf=id=>results('zoom').find(z=>z.startsWith((id+1)+'+1|')),named=id=>/Surface revision (\\d+): (?:drew|edited) page ([a-z0-9_]+)/.exec(resultOf(id)??'');
    const hitId=nav?.[3]==='tool'?hits.find(id=>resultOf(id)===undefined||named(id)):hits[0];
    const pages=hitId===undefined?[]:results('zoom').filter(z=>z.startsWith(hitId+'+1|')),next=/next page: offset (\\d+)\\]/.exec(pages.at(-1)??'');
    const answered=hitId===undefined||nav?.[3]!=='tool'?undefined:resultOf(hitId),committed=answered===undefined?null:named(hitId);
    if(nav&&!since.some(m=>m.role==='toolResult'&&m.toolName==='update_exosurface')){const found=result('search'),dated=result('date'),id=hitId;
     const call=found===undefined?{name:'search',arguments:{text:nav[2]}}:id!==undefined&&nav[3]==='tool'&&answered===undefined?{name:'zoom',arguments:{id:id+1}}
      :id!==undefined&&!pages.length?{name:'zoom',arguments:{id}}:id!==undefined&&next?{name:'zoom',arguments:{id,offset:Number(next[1])}}:committed&&result('read_exosurface')===undefined?{name:'read_exosurface',arguments:{page:committed[2],version:Number(committed[1])}}
      :id!==undefined&&dated===undefined?{name:'date',arguments:{id}}:undefined;
     if(call){const toolCall={type:'toolCall',id:call.name+'_'+Date.now(),...call};message.content.push(toolCall);message.stopReason='toolUse';stream.push({type:'toolcall_start',contentIndex:0,partial:message});stream.push({type:'toolcall_end',contentIndex:0,toolCall,partial:message});stream.push({type:'done',reason:'toolUse',message});stream.end();return;}}
    const navLines=nav?[...(result('search')===undefined?[]:['matches: '+(/^(\\d+|No) /.exec(result('search')??'')?.[1]??'?')]),...(pages[0]??'').split('\\n').slice(0,2).filter(l=>!l.toLowerCase().includes(nav[2].toLowerCase())),
     ...(pages.length>1?['characters: '+(/ of (\\d+)\\]/.exec(pages.at(-1)??'')?.[1]??'?')]:[]),...(answered===undefined?[]:[answered.split('\\n')[0]??'']),...(committed?[(result('read_exosurface')??'').split('\\n')[0]??'']:[]),...(result('date')===undefined?[]:['date: '+result('date')])].filter(Boolean).map(l=>l.slice(0,400).replace(/[;|]/g,' ')):undefined;
    const recall=typeof script==='string'?/^recall: (.+?) \\| (.+)$/.exec(script):null,recalled=recall?messages.slice(0,messages.lastIndexOf(last)).flatMap(m=>{const t=textOf(m);return recall[2].split(',').some(w=>t.includes(w))?[t.slice(0,160).replace(/[;|\\n]/g,' ')]:[];}):[];
    // "decide: <title> | <word>,<word>" (scripted) answers on page <title> by rule from the person's earlier messages of this
    // request that hold one of the words, oldest first, each read by its label: per word, the last "Proposal:" or
    // "Correction:" is the decision and every earlier one superseded; "Agreed exception:" lines apply; "Rejected alternative:"
    // lines stay rejected with their reason. A missing or misordered message changes the answer (#358).
    const decide=typeof script==='string'?/^decide: (.+?) \\| (.+)$/.exec(script):null,decided=[];
    if(decide){const said2=messages.slice(0,messages.lastIndexOf(last)).filter(m=>m.role==='user').map(textOf),words=decide[2].split(',');
     for(const w of words){const chain=said2.filter(t=>t.includes(w)&&/^(Proposal|Correction):/.test(t));chain.forEach((t,i)=>decided.push((i===chain.length-1?'decision: ':'superseded: ')+t));}
     for(const t of said2)if(words.some(w=>t.includes(w))){if(t.startsWith('Agreed exception:'))decided.push('exception applied: '+t);if(t.startsWith('Rejected alternative:'))decided.push('still rejected: '+t);}}
    const form=/^(page|ask|words|note [a-z_]+): (.*)$/s.exec(nav?'page: '+nav[1]+' |  | '+(navLines??[]).join(' ; '):decide?'page: '+decide[1]+' |  | '+decided.map(t=>t.replace(/[;|]/g,' ')).join(' ; '):recall?'page: '+recall[1]+' |  | '+recalled.join(' ; '):typeof script==='string'?script:said),refused=sentBack;
    if(form){const[,kind,rest]=form,[title,closing='',body='',second]=rest.split(' | '),after=messages.at(-1),drawn=after?.role==='toolResult'&&after.toolName==='update_exosurface';
     const stale2=drawn?/the surface is at revision (\\d+)/.exec(textOf(after)):null,end=t=>{if(t){const at=message.content.push({type:'text',text:t})-1;stream.push({type:'text_start',contentIndex:at,partial:message});stream.push({type:'text_delta',contentIndex:at,delta:t,partial:message});stream.push({type:'text_end',contentIndex:at,content:t,partial:message});}stream.push({type:'done',reason:'stop',message});stream.end();};
     // A scripted "together" message is answered only once another profile's turn runs too, as below.
     if(said.includes('together')&&!drawn){mkdirSync(turns,{recursive:true});writeFileSync(join(turns,name),'');for(const end=Date.now()+5000;readdirSync(turns).length<2&&Date.now()<end;)await sleep(50);}
     if(kind==='words')return end(title);
     if(returned(context.messages.filter(m=>!carried(m)).at(-1)))return end(second??closing);
     if(drawn&&!stale2&&!after.isError)return end(kind==='ask'?'':closing);
     if(kind==='ask'&&!refused&&!drawn)return end('In words: '+title+'.');
     const ref=title.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'').slice(0,40)||'page';
     const snapshot='- region '+JSON.stringify(title)+' [ref='+ref+']:\\n  - heading '+JSON.stringify(title)+' [level=1] [ref=title]'+body.split(' ; ').filter(Boolean).map((l,i)=>'\\n  - text [ref=line'+i+']: '+l).join('');
     const note=kind.startsWith('note ')?kind.slice(5):undefined,change=note?{edits:[{page:note,ref:note,op:'insertInto',lines:'- text: '+title}]}:{snapshot};
     const toolCall={type:'toolCall',id:'page_'+Date.now(),name:'update_exosurface',arguments:{baseRevision:Number(stale2?.[1]??0),...change}};
     const ci=message.content.push(toolCall)-1;message.stopReason='toolUse';stream.push({type:'toolcall_start',contentIndex:ci,partial:message});stream.push({type:'toolcall_end',contentIndex:ci,toolCall,partial:message});
     stream.push({type:'done',reason:'toolUse',message});stream.end();return;}
    // "call: <JSON>" makes one update_exosurface call with exactly those arguments, well-formed or not, then answers. A
    // message scripted (answers.json) as "call: <JSON>" makes that call, so the bubble shows the person's own words.
    const call=[said,script].find(s=>typeof s==='string'&&s.startsWith('call: '));
    if(call&&messages.at(-1)?.role==='user'){
     const toolCall={type:'toolCall',id:'call_'+Date.now(),name:'update_exosurface',arguments:z.json().parse(JSON.parse(call.slice(6)))};
     message.content.push(toolCall);message.stopReason='toolUse';stream.push({type:'toolcall_start',contentIndex:0,partial:message});stream.push({type:'toolcall_end',contentIndex:0,toolCall,partial:message});
     stream.push({type:'done',reason:'toolUse',message});stream.end();return;}
    // "parts: <JSON>" (said, or scripted in answers.json) writes one tool call part by part, as described above.
    const written=[said,script].find(s=>typeof s==='string'&&s.startsWith('parts: '));
    if(written){
     const{tool,parts,fails}=z.strictObject({tool:z.string().default('update_exosurface'),parts:z.array(z.string()),fails:z.boolean().default(false)}).parse(JSON.parse(written.slice(7)));
     if(messages.at(-1)?.role!=='user'){await held('part',parts.length+2);stream.push({type:'done',reason:'stop',message});stream.end();return;}
     const toolCall={type:'toolCall',id:'parts_'+Date.now(),name:tool,arguments:{}};message.content.push(toolCall);stream.push({type:'toolcall_start',contentIndex:0,partial:message});
     for(const[i,delta]of parts.entries()){await held('part',i+1);stream.push({type:'toolcall_delta',contentIndex:0,delta,partial:message});}
     await held('part',parts.length+1);
     if(fails){message.stopReason='error';message.errorMessage='This model does not support that setting.';stream.push({type:'error',reason:'error',error:message});stream.end();return;}
     toolCall.arguments=z.record(z.string(),z.json()).parse(JSON.parse(parts.join('')));message.stopReason='toolUse';stream.push({type:'toolcall_end',contentIndex:0,toolCall,partial:message});
     stream.push({type:'done',reason:'toolUse',message});stream.end();return;}
    // "rewrite <ref>" (said, or scripted in answers.json) reads page <ref> with read_exosurface, writes it back unchanged:
    // update_exosurface with exactly the snapshot text read, at the revision read, then ends with "Rewritten as read.", the
    // same words when those are sent back for a second look (its own words are then the last message). The
    // person's message is the one before the pages extension's note of their page edits, when there is one.
    const asked=messages.filter(m=>m.role==='user').map(textOf).filter(t=>!/ changed pages on the surface since your last turn/.test(t)).at(-1)??'';
    const rewrite=[said,script,asked,existsSync(answers)?z.record(z.string(),z.string()).parse(JSON.parse(readFileSync(answers,'utf8')))[asked]:undefined].map(s=>typeof s==='string'?/^rewrite ([a-z_]+)$/.exec(s):null).find(Boolean),before=messages.at(-1);
    if(rewrite&&(before?.role==='user'||before?.role==='toolResult'&&before.toolName==='read_exosurface')){
     const read=before.role==='user'?null:textOf(before),revision=read?/^Revision (\\d+)\\./.exec(read):null;
     const toolCall=read?{type:'toolCall',id:'rewrite_'+Date.now(),name:'update_exosurface',arguments:{baseRevision:Number(revision?.[1]),snapshot:read.slice(read.indexOf('\\n')+1)}}:{type:'toolCall',id:'read_'+Date.now(),name:'read_exosurface',arguments:{page:rewrite[1]}};
     message.content.push(toolCall);message.stopReason='toolUse';stream.push({type:'toolcall_start',contentIndex:0,partial:message});stream.push({type:'toolcall_end',contentIndex:0,toolCall,partial:message});
     stream.push({type:'done',reason:'toolUse',message});stream.end();return;}
    if(rewrite&&(before?.role==='toolResult'||before?.role==='assistant')){const text='Rewritten as read.',at=message.content.push({type:'text',text})-1;stream.push({type:'text_start',contentIndex:at,partial:message});stream.push({type:'text_delta',contentIndex:at,delta:text,partial:message});
     stream.push({type:'text_end',contentIndex:at,content:text,partial:message});stream.push({type:'done',reason:'stop',message});stream.end();return;}
    // "read <ref>@<revision>" (said, or scripted in answers.json; the person's message before the
    // pages extension's note of their page edits, when there is one) reads that version of page <ref> with read_exosurface, then
    // ends the turn with no words (nothing to show).
    const version=[said,script,asked].map(s=>typeof s==='string'?/^read ([a-z_]+)@(\\d+)$/.exec(s):null).find(Boolean);
    if(version){const after=messages.at(-1);
     if(after?.role==='toolResult'&&after.toolName==='read_exosurface'){stream.push({type:'done',reason:'stop',message});stream.end();return;}
     const toolCall={type:'toolCall',id:'version_'+Date.now(),name:'read_exosurface',arguments:{page:version[1],version:Number(version[2])}};
     message.content.push(toolCall);message.stopReason='toolUse';stream.push({type:'toolcall_start',contentIndex:0,partial:message});stream.push({type:'toolcall_end',contentIndex:0,toolCall,partial:message});
     stream.push({type:'done',reason:'toolUse',message});stream.end();return;}
    // A message scripted (answers.json) as "hold: ..." or "fail: ..." is held or fails the same: a press's line cannot say so. A
    // turn stopped while held ends as a provider ends an aborted request.
    const doing=typeof script==='string'?script:said;
    if(doing.startsWith('hold:'))for(const end=Date.now()+60000;!existsSync(join(process.env.OPTCHAT_HOME,'release',name))&&!options?.signal?.aborted&&Date.now()<end;)await sleep(25);
    if(options?.signal?.aborted){message.stopReason='aborted';message.errorMessage='Request was aborted';stream.push({type:'error',reason:'aborted',error:message});stream.end();return;}
    if(doing.replace(/^hold: /,'').startsWith('fail:')){message.stopReason='error';message.errorMessage='This model does not support that setting.';stream.push({type:'error',reason:'error',error:message});stream.end();return;}
    if(said.includes('together')){mkdirSync(turns,{recursive:true});writeFileSync(join(turns,name),'');for(const end=Date.now()+5000;readdirSync(turns).length<2&&Date.now()<end;)await sleep(50);}
    const text=(said.includes('together')&&readdirSync(turns).length<2?'ALONE: ':'Exo ('+name+'): ')+said;
    if(!said.replace(/^hold: /,'').startsWith('quiet:')){const at=message.content.push({type:'text',text})-1;stream.push({type:'text_start',contentIndex:at,partial:message});stream.push({type:'text_delta',contentIndex:at,delta:text,partial:message});
    stream.push({type:'text_end',contentIndex:at,content:text,partial:message});}stream.push({type:'done',reason:'stop',message});stream.end();})();
   return stream;}});
}`;

/** The records of a JSON-lines file FAKE_OPTCHAT appends to from its own process: each line its newline ends. A reader
 *  polling while Pi appends can see a record's first bytes before its newline; that record is not yet written, so the
 *  text after the last newline is left for the next read (an exo-block run once read a torn model request, #292). */
const records = (file: string) => existsSync(file) ? readFileSync(file, 'utf8').split('\n').slice(0, -1) : [];
// A Pi run record as FAKE_OPTCHAT writes it (pi-runs.jsonl).
const piRun = z.strictObject({ pid: z.number(), profile: z.string(), cwd: z.string(), model: z.string(), instructions: z.string(), pageExtensions: z.boolean(), compactionPoints: z.array(z.string()), sessionFile: z.string() });
// The owner's state file, read only for its readiness.
const ownerState = z.object({ ready: z.boolean().optional() });

type Hook = (context: unknown) => Promise<{ action: string; message?: string }>;
type MentionProvider = Parameters<BbPluginApi['ui']['registerMentionProvider']>[0];
// BB 0.48's rpc host, as PluginRpc.register documents it (@get-bb/plugin-sdk bundled-types/bb-plugin-sdk.d.ts); its refusal
// is thrown here.
function checkedRpc(method: string, schema: PluginRpcMethodContract | undefined, handler: (input: unknown) => unknown) {
  if (!schema) throw new Error(`mock BB: rpc ${method} registered without a contract entry`);
  const validated = async (side: 'input' | 'output', value: unknown) => {
    const r = await schema[side]['~standard'].validate(value);
    if (r.issues) throw new Error(`mock BB: rpc ${method} ${side} invalid: ${JSON.stringify(r.issues)}`);
    return r.value;
  };
  return async (input: unknown) => validated('output', await handler(await validated('input', input)));
}
/** A BB thread as bb.sdk.threads returns it. */
interface Thread { id: string; providerId: string; projectId: string; parentThreadId: string | null; environmentId: string; title: string | null; status: string; createdAt: number }
interface Spawn { prompt: string; projectId: string; parentThreadId?: string; title?: string; providerId: string; model?: string; reasoningLevel?: string; permissionMode?: string; environment: unknown }
interface Send { threadId: string; input: { type: string; text: string }[] }
/** A client/turn/requested row of BB's thread event log. */
interface RequestRow { id: string; threadId: string; seq: number; createdAt: number; scope: { kind: 'thread' }; type: string; data: { direction: 'outbound'; initiator: string; senderThreadId: string | null; source: 'spawn' | 'tell'; input: { type: 'text'; text: string; mentions: never[] }[] } }
/** server.ts (package.json bb.server) registered against a mock BB; its RPC handlers and its message.dispatch hook. */
async function serverRpc(vault: string) {
  const handlers = {} as Record<string, (input: unknown) => Promise<unknown>> & FixtureRpc, hooks: Hook[] = [], mentions: MentionProvider[] = [];
  // BB's threads: the ones spawned here (setup's is 'primary'), and any other id read as an existing Exo thread.
  const threads = new Map<string, Thread>(), spawns: Spawn[] = [], sends: Send[] = [];
  // The thread's provider as BB reaches it on a send (a test sets deliver to its host.ts bridge); unset, sends are only recorded.
  const provider: { deliver?: (threadId: string, text: string) => void } = {};
  // Threads read but not spawned here keep their updates (title) beside, so spawned ids stay as they were.
  const others = new Map<string, Thread>(), metadata = new Map<string, Record<string, unknown>>();
  // BB's thread event log, the client/turn/requested rows only: one per admitted message, with its author as BB resolves it
  // (dispatch-author.ts, resolveDispatchAuthor: a retry is "system", a message from another thread "agent" with its
  // senderThreadId, a system notice "system", anything else, a person's send or a plugin's sdk send, "user").
  const requested = new Map<string, RequestRow[]>();
  const logRequest = (threadId: string, text: string, initiator: string, senderThreadId: string | null, source: 'spawn' | 'tell') => {
    const rows = requested.get(threadId) ?? []; requested.set(threadId, rows);
    rows.push({ id: `event-${threadId}-${String(rows.length + 1)}`, threadId, seq: rows.length + 1, createdAt: Date.now(), scope: { kind: 'thread' }, type: 'client/turn/requested', data: { direction: 'outbound', initiator, senderThreadId, source, input: [{ type: 'text', text, mentions: [] }] } });
  };
  /** BB's dispatch of a message to an existing thread by its author: the dispatch pass (its context carrying that author),
   *  then the request row in the thread's event log, then the turn goes to the thread's provider. */
  const dispatch = async (threadId: string, text: string, initiator: 'user' | 'agent' | 'system', senderThreadId: string | null) => {
    for (const hook of hooks) {
      const decision = await hook({ thread: thread(threadId), project: { id: 'project' }, environment: null, input: { text, blocks: [{ type: 'text', text }] }, attempt: 'start-turn', attemptKind: 'start-turn', initiator, senderThreadId, queuedMessages: [] });
      if (decision.action === 'reject') throw new Error(`mock BB: dispatch rejected: ${String(decision.message)}`);
    }
    logRequest(threadId, text, initiator, senderThreadId, 'tell');
    required(provider.deliver, 'mock BB: no provider to deliver to')(threadId, text);
  };
  // BB faults a test sets: the next `threadGet` reads of a thread (bb.sdk.threads.get) fail as a lost connection does.
  const faults = { threadGet: 0 };
  const thread = (threadId: string): Thread => threads.get(threadId) ?? others.get(threadId) ?? ({ id: threadId, providerId: 'exo-spike', projectId: 'project', parentThreadId: null, environmentId: 'env', title: null, status: 'idle', createdAt: 0 });
  // BB's thread lifecycle events (bb.events) and the plugin's log lines.
  type Listener = (payload: { thread: Thread; lastAssistantText: string | null }) => unknown;
  const listeners: Record<string, Listener[]> = {}, logs: string[] = [];
  /** BB fires thread.idle when a thread's turn ends; resolves once every listener has returned. */
  const idle = async (threadId: string) => { await Promise.all((listeners['thread.idle'] ?? []).map(h => h({ thread: thread(threadId), lastAssistantText: null }))); };
  // BB's realtime: what the plugin publishes goes to a test's app view (deliver); unset, it is dropped. Background services
  // are registered here and run only once a test starts them (streams()).
  const realtime: { deliver?: (channel: string, payload: unknown) => void } = {}, services: { name: string; start: (signal: AbortSignal) => Promise<void> }[] = [];
  const bb = { providers: { register() { /* the provider is host.ts, run by bridge() */ } }, background: { service(name: string, s: { start: (signal: AbortSignal) => Promise<void> }) { services.push({ name, start: s.start }); } }, realtime: { publish(channel: string, payload: unknown) { realtime.deliver?.(channel, payload); } }, ui: { registerMentionProvider(provider: MentionProvider) { mentions.push(provider); } },
    events: { on(name: string, handler: Listener) { (listeners[name] ??= []).push(handler); } },
    log: Object.fromEntries(['debug', 'info', 'warn', 'error'].map(level => [level, (m: string) => { logs.push(`${level}: ${m}`); }])),
    experimental_hooks: { on(_name: string, hook: Hook) { hooks.push(hook); } }, rpc: { register(contract: Record<string, PluginRpcMethodContract>, h: typeof handlers) { for (const [method, handler] of Object.entries(h)) handlers[method] = checkedRpc(method, contract[method], handler); } },
    sdk: {
      threads: {
        async get({ threadId }: { threadId: string }) { if (faults.threadGet > 0) { faults.threadGet--; throw new Error('mock BB: connection lost'); } return thread(threadId); }, async list() { return [...threads.values()]; },
        async update({ threadId, title }: { threadId: string; title?: string | null }) {
          const t = thread(threadId); if (title !== undefined) t.title = title;
          if (!threads.has(threadId)) others.set(threadId, t);
          return t;
        },
        // The plugin's own namespace of a thread's metadata; set merges keys, as BB does.
        async getPluginMetadata({ threadId }: { threadId: string }) { return { ...(metadata.get(threadId) ?? {}) }; },
        async updatePluginMetadata({ threadId, set = {}, remove = [] }: { threadId: string; set?: Record<string, unknown>; remove?: string[] }) {
          const next = { ...(metadata.get(threadId) ?? {}), ...set }; for (const k of remove) delete next[k];
          metadata.set(threadId, next); return { ...next };
        },
        // BB creates the thread, then runs the dispatch pass on its first message before any provider sees it.
        async spawn(args: Spawn) {
          spawns.push(args);
          const id = threads.size ? `thread-${String(threads.size + 1)}` : 'primary';
          // createdAt as BB stamps it: the wall-clock milliseconds it was made, each thread after the one before.
          const createdAt = Math.max(Date.now(), ...[...threads.values()].map(t => t.createdAt + 1));
          const created: Thread = { id, providerId: args.providerId, projectId: args.projectId, parentThreadId: args.parentThreadId ?? null, environmentId: 'env', title: args.title ?? null, status: 'idle', createdAt };
          threads.set(id, created);
          for (const hook of hooks) {
            const decision = await hook({ thread: created, project: { id: args.projectId }, environment: null, input: { text: args.prompt, blocks: [{ type: 'text', text: args.prompt }] }, attemptKind: 'start-turn', initiator: 'user', senderThreadId: null, queuedMessages: [] });
            if (decision.action === 'reject') throw new Error(`mock BB: dispatch rejected: ${String(decision.message)}`);
          }
          logRequest(id, args.prompt, 'user', null, 'spawn');
          return created;
        },
        // A plugin's send on an existing thread (no sender thread: BB's author is "user"): recorded; with a provider, dispatched.
        async send(args: Send) {
          sends.push(args);
          if (!provider.deliver) return {};
          await dispatch(args.threadId, args.input.map(p => p.text).join(''), 'user', null);
          return {};
        },
        // BB's thread event log (bb.sdk.threads.events.list) with BB 0.48's query rules (threadEventsQuerySchema and its
        // route): limit, afterSeq and beforeSeq are digit strings; limit at most 100 (THREAD_EVENT_LIST_PAGE_SIZE), refused
        // with HTTP 400 as the SDK reports it; absent, one page of 100. Rows after afterSeq and before beforeSeq, by type,
        // oldest first or newest first.
        events: {
          async list({ threadId, types, order = 'asc', limit, afterSeq, beforeSeq }: { threadId: string; types?: string[]; order?: 'asc' | 'desc'; limit?: string; afterSeq?: string; beforeSeq?: string }) {
            for (const [name, value] of [['limit', limit], ['afterSeq', afterSeq], ['beforeSeq', beforeSeq]] as const)
              if (value !== undefined && !/^\d+$/.test(value)) throw new Error(`HTTP 400: ${name} must be a string of digits`);
            if (limit !== undefined && Number(limit) > 100) throw new Error('HTTP 400: Thread event limit cannot exceed 100');
            const page = limit === undefined ? 100 : Number(limit);
            if (page <= 0) throw new Error('HTTP 400: limit must be a positive integer');
            const rows = (requested.get(threadId) ?? []).filter(r => (!types || types.includes(r.type)) && (afterSeq === undefined || r.seq > Number(afterSeq)) && (beforeSeq === undefined || r.seq < Number(beforeSeq)));
            return (order === 'desc' ? [...rows].reverse() : rows).slice(0, page);
          },
        },
      },
      projects: { async list() { return [{ id: 'project', name: 'Exo' }]; }, async get() { return { id: 'project', sources: [{ hostId: 'host', path: vault }] }; } },
    } };
  const load = async () => { (await import(pathToFileURL(join(PLUGIN, 'server.ts')).href)).default(bb); };
  await load();
  /** BB restarted: the plugin registers anew, and what it held in memory is gone. */
  const restart = async () => { hooks.length = mentions.length = services.length = 0; for (const name of Object.keys(listeners)) listeners[name] = []; await load(); };
  /** Starts the plugin's background services as BB does, except the isolated clone's (its home is outside the fixture). */
  const streams = () => {
    const stop = new AbortController();
    for (const s of services) if (s.name !== 'workspace-stream') s.start(stop.signal).catch((e: unknown) => { if (!stop.signal.aborted) throw e; });
    return () => { stop.abort(); };
  };
  /** BB's stored name of a thread, as the person (or BB) set it; what thread_list reads as the surface's title. */
  const retitle = (threadId: string, title: string) => { threads.set(threadId, { ...thread(threadId), title }); };
  /** A message reaching a thread from someone other than the person: another thread's `bb thread tell` (agent, with its
   *  sender) or a system notice (system), dispatched as BB does. */
  const tell = (threadId: string, text: string, from: { senderThreadId: string } | 'system') =>
    dispatch(threadId, text, from === 'system' ? 'system' : 'agent', from === 'system' ? null : from.senderThreadId);
  /** The person's queued message sent with BB's explicit Send-now: BB skips the dispatch pass for it by design (BB 0.48
   *  dispatch: `if (!sendNow && hasMessageDispatchHooks())`), then logs the request (author "user") and starts the turn. */
  const sendNow = (threadId: string, text: string) => { logRequest(threadId, text, 'user', null, 'tell'); required(provider.deliver, 'mock BB: no provider to deliver to')(threadId, text); };
  /** What Exo alone reads beside a message sent with this pill: BB resolves each pill of the composer once, as the person sends. */
  const pill = async (itemId: string) => (await required(mentions[0], 'mock BB: no mention provider').resolve(itemId)).context;
  /** The person's message from BB's composer, dispatched as its turn starts. */
  const compose = (threadId: string, text: string) => dispatch(threadId, text, 'user', null);
  // The native registration supplies these methods; checkedRpc validates every returned value with that method's public schema.
  // Inputs intentionally remain unknown: negative tests send malformed public wire payloads through the same validator.
  return { handlers, spawns, sends, provider, realtime, streams, retitle, idle, logs, tell, sendNow, pill, compose, restart, faults, metadata };
}

/** Which OptChat the fixture installs: the fake above (default), or the pinned stock OptChat source (pi-optchat, a dev
 *  dependency) copied in whole, with the fake only as its model and archival compactor (#358). */
export interface FixtureOptions { optchat?: 'fake' | 'pinned' }
const PINNED_OPTCHAT = join(PLUGIN, 'node_modules/pi-optchat');

/** Exo installed and not set up (#130): the plugin registered on a mock BB with the installer's local config, no set-up
 *  run yet. Sets EXO_CONFIG. */
export async function installedFixture(options: FixtureOptions = {}) {
  if (!existsSync(join(PLUGIN, 'dist', 'canonical-initialization.js')) || !existsSync(join(PLUGIN, 'dist', 'optchat-init.js'))) throw new Error('Run npm run build:owner && npm run build:runtime first (the packaged runtime is what the owner launches)');
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'exo-live-')));
  const home = join(root, 's'), optchatHome = join(root, 'o'), vault = join(root, 'v'), optchat = join(root, 'optchat');
  mkdirSync(vault); writeFileSync(join(vault, 'AGENTS.md'), '# Vault\n');
  mkdirSync(join(optchat, 'src'), { recursive: true });
  writeFileSync(join(optchat, 'package.json'), JSON.stringify({ name: 'pi-optchat', version: '0.15.3', type: 'module', pi: { extensions: ['./src/index.js'] } }));
  if (options.optchat === 'pinned') {
    // Copied, not linked: the fixture adds its model and entry beside OptChat's own source.
    cpSync(join(PINNED_OPTCHAT, 'src'), join(optchat, 'src'), { recursive: true });
    writeFileSync(join(optchat, 'src', 'model.js'), FAKE_OPTCHAT);
    writeFileSync(join(optchat, 'src', 'fixture.ts'), "import model from './model.js';import optchat from './index.ts';\nexport default async function fixture(pi: never){model(pi,true);await optchat(pi);}\n");
    writeFileSync(join(optchat, 'package.json'), JSON.stringify({ name: 'pi-optchat', version: '0.15.3', type: 'module', pi: { extensions: ['./src/fixture.ts'] } }));
  } else { writeFileSync(join(optchat, 'src', 'profiles.ts'), FAKE_PROFILES); writeFileSync(join(optchat, 'src', 'index.js'), FAKE_OPTCHAT); }
  // The installer's local config names the state homes and profile; setup confirms the rest and refuses any conflict.
  mkdirSync(join(root, '.config/exo'), { recursive: true });
  writeFileSync(join(root, '.config/exo/exosurface.toml'), `[models.routes]\n${SHIPPED.main.vendor} = ["Fixture"]\n[providers.Fixture]\npi_provider = "${STAND_IN}"\n`);
  const config = join(root, 'exosurface.json');
  writeFileSync(config, JSON.stringify({ ownerLabel: 'fixture.owner', primaryStateDir: home, primaryOptchatHome: optchatHome, primaryProfile: 'exo-optchat', primaryAgentDir: join(home, 'pi-config'), vault, optchat, piCli: PI_CLI }));
  process.env["EXO_CONFIG"] = config; // legacy/primary reads its local config once, at import: one fixture per process.
  // The model as reached over HTTP (the namer's Pi): answers every request with model.state.reply. Closed when this process exits.
  const model = await fakeModelHttp(JSON.parse); model.agentDir(join(home, 'pi-config'));
  const previous = process.env['HOME'];
  process.env['HOME'] = root;
  const { handlers: rpc, spawns, sends, provider, realtime, streams, retitle, idle, logs, tell, sendNow, pill, compose, restart, faults, metadata } = await serverRpc(vault).finally(() => {
    if (previous === undefined) delete process.env['HOME']; else process.env['HOME'] = previous;
  });
  /** Lets the profile's "hold:" turn be answered. */
  const release = (profile: string) => { mkdirSync(join(optchatHome, 'release'), { recursive: true }); writeFileSync(join(optchatHome, 'release', profile), ''); };
  return { root, home, optchatHome, vault, optchat, piCli: PI_CLI, config, rpc, spawns, sends, provider, realtime, streams, retitle, idle, logs, tell, sendNow, pill, compose, restart, faults, metadata, model, release, piRuns: () => records(join(optchatHome, 'pi-runs.jsonl')).map(l => piRun.parse(JSON.parse(l))) };
}
type Fixture = Awaited<ReturnType<typeof installedFixture>>;

/** A fresh canonical install made through server.ts's canonical_setup RPC, as the setup panel runs it. Sets EXO_CONFIG. */
export async function liveFixture(options: FixtureOptions = {}) {
  const f = await installedFixture(options);
  const setup = await f.rpc.canonical_setup({ operationId: 'fixture-operation', projectId: 'project', vault: f.vault, piCli: f.piCli, optchat: f.optchat, authorizeInitialization: true });
  // The person's own instructions, written after setup: every Exo thread must read exactly these.
  writeFileSync(join(f.optchatHome, 'profiles', setup.profile, 'AGENTS.md'), INSTRUCTIONS);
  return { ...f, setup };
}
// A request the fake model received, as FAKE_OPTCHAT writes it (model-requests.jsonl); messages are Pi's, kept as sent.
const modelRequest = z.strictObject({ profile: z.string(), messages: z.array(z.unknown()), started: z.array(z.object({ role: z.string(), content: z.unknown().optional() })) });
/** Each request the model received, in order: its profile and messages as sent (the page state among them). */
export const modelRequests = (f: Pick<Fixture, 'optchatHome'>) => records(join(f.optchatHome, 'model-requests.jsonl')).map(l => modelRequest.parse(JSON.parse(l)));
// Pi's messages as a request carries them (Message in @earendil-works/pi-ai 1.10 dist/types.d.ts), every field Pi defines:
// an unknown message, part or field is refused, so nothing reaching the model can pass a reader unseen.
// Open JSON only where Pi types it open (JsonValue, JsonObject, a tool's TSchema parameters); every other record strict.
const jsonObject = z.record(z.string(), z.json());
const textPart = z.strictObject({ type: z.literal('text'), text: z.string(), textSignature: z.string().optional() });
const imagePart = z.strictObject({ type: z.literal('image'), data: z.string(), mimeType: z.string() });
const thinkingPart = z.strictObject({ type: z.literal('thinking'), thinking: z.string(), thinkingSignature: z.string().optional(), redacted: z.boolean().optional() });
const toolCallPart = z.strictObject({ type: z.literal('toolCall'), id: z.string(), name: z.string(), arguments: jsonObject, thoughtSignature: z.string().optional(), namespace: z.string().optional(), argumentsError: z.string().optional() });
const cost = z.strictObject({ input: z.number(), output: z.number(), cacheRead: z.number(), cacheWrite: z.number(), total: z.number(), totalFromProvider: z.boolean().optional() });
const usage = z.strictObject({ input: z.number(), output: z.number(), cacheRead: z.number(), cacheWrite: z.number(), cacheWrite1h: z.number().optional(), reasoning: z.number().optional(), imageOutput: z.number().optional(), totalTokens: z.number(), cost });
const constrainedSampling = z.union([z.literal(false), z.strictObject({ type: z.literal('json_schema'), strict: z.enum(['prefer', 'require']) }),
  z.strictObject({ type: z.literal('grammar'), variants: z.strictObject({ openai_lark: z.string().optional(), openai_regex: z.string().optional() }) })]);
const tool = z.strictObject({ name: z.string(), description: z.string(), parameters: jsonObject, constrainedSampling: constrainedSampling.optional() });
const diagnostic = z.strictObject({ type: z.string(), timestamp: z.number(), error: z.strictObject({ name: z.string().optional(), message: z.string(), stack: z.string().optional(), code: z.union([z.string(), z.number()]).optional() }).optional(), details: jsonObject.optional() });
const deferred = z.strictObject({ provider: z.string(), modelId: z.string(), api: z.string(), id: z.string(), expiresAt: z.number().optional(), pollAfterMs: z.number().optional(), data: z.json().optional() });
const nestedCalls = z.strictObject({ calls: z.array(z.strictObject({ id: z.string(), name: z.string(), arguments: jsonObject.optional(), argumentsBytes: z.number().optional(),
  status: z.enum(['ok', 'error', 'unfinished']), durationMs: z.number().optional(), error: z.string().optional() })), complete: z.boolean() });
const thinkingLevel = z.enum(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
const piMessage = z.discriminatedUnion('role', [
  z.strictObject({ role: z.literal('system'), content: z.union([z.string(), z.array(textPart)]), sections: z.record(z.string(), z.string().nullable()).optional(), toolsAdded: z.array(tool).optional(), toolsRemoved: z.array(z.strictObject({ name: z.string() })).optional(), timestamp: z.number() }),
  z.strictObject({ role: z.literal('user'), content: z.union([z.string(), z.array(z.discriminatedUnion('type', [textPart, imagePart]))]), timestamp: z.number() }),
  z.strictObject({ role: z.literal('assistant'), content: z.array(z.discriminatedUnion('type', [textPart, thinkingPart, toolCallPart])), api: z.string(), provider: z.string(), model: z.string(),
    responseModel: z.string().optional(), responseId: z.string().optional(), providerThinkingLevel: z.string().optional(), thinkingLevel: thinkingLevel.optional(), diagnostics: z.array(diagnostic).optional(),
    usage, stopReason: z.enum(['pending', 'stop', 'length', 'toolUse', 'error', 'aborted', 'deferred']), deferred: deferred.optional(), errorMessage: z.string().optional(), rawStopReason: z.string().optional(), endTurn: z.boolean().optional(), timestamp: z.number(), durationMs: z.number().optional() }),
  z.strictObject({ role: z.literal('toolResult'), toolCallId: z.string(), toolName: z.string(), content: z.array(z.discriminatedUnion('type', [textPart, imagePart])), details: z.json().optional(),
    usage: usage.optional(), nestedCalls: nestedCalls.optional(), isError: z.boolean(), timestamp: z.number(), durationMs: z.number().optional() }),
]);
export type PiMessage = z.infer<typeof piMessage>;
/** modelRequests with every message parsed once against Pi's message shapes (above), for readers of what the model saw. */
export const piRequests = (f: Pick<Fixture, 'optchatHome'>) => modelRequests(f).map(r => ({ ...r, messages: z.array(piMessage).parse(r.messages) }));

const childEnv = (f: Fixture) => ({ EXO_CONFIG: f.config, HOME: f.root, TMPDIR: f.root, PATH: process.env["PATH"] ?? '/usr/bin:/bin' });

/** The release owner as launchd runs it, from source. Resolves once it reports ready. */
export async function owner(f: Fixture, keys: Record<string,string> = {}) {
  const child = reaped(spawn(process.execPath, [...PARENT_WATCH, '--no-warnings', join(PLUGIN, 'legacy/primary/release-owner.ts')], { cwd: f.vault, env: { ...childEnv(f), ...keys }, stdio: ['ignore', 'pipe', 'pipe'] }));
  let errors = ''; required(child.stderr, "Expected child.stderr to be non-null").on('data', (b: Buffer) => { errors += b.toString(); });
  const state = join(f.home, 'owner', 'state.json'), ready = () => existsSync(state) && ownerState.parse(JSON.parse(readFileSync(state, 'utf8'))).ready === true;
  await settled(() => child.exitCode !== null || ready(), 15000, 25);
  if (child.exitCode === null && ready()) return child;
  child.kill(); throw new Error(`Owner did not become ready: ${existsSync(state) ? readFileSync(state, 'utf8') : 'no state'}\n${errors}`);
}

// A line host.ts writes, as BB reads it: a JSON-RPC message; a thread/delta's params are checked by BB's own schema.
const bridgeMessage = z.strictObject({ jsonrpc: z.literal('2.0'), id: z.union([z.number(), z.string()]).optional(), method: z.string().optional(), params: z.unknown().optional(), result: z.unknown().optional(),
  error: z.strictObject({ code: z.number(), message: z.string(), data: z.unknown().optional() }).optional() });
// thread/start's result (legacy/primary/host.ts).
const threadStarted = z.strictObject({ providerThreadId: z.string(), sessionRestorable: z.boolean() });
export interface BridgeLine { at: number; value: z.infer<typeof bridgeMessage>; delta?: ThreadDeltaNotificationParams }
/** host.ts (package.json bb.host) as BB runs it: a child process speaking JSON-RPC lines on stdio. */
export function bridge(f: Fixture) {
  const shim = `import{createInterface}from'node:readline';const{handleLine}=await import(${JSON.stringify(pathToFileURL(join(PLUGIN, 'host.ts')).href)});for await(const line of createInterface({input:process.stdin}))handleLine(line);`;
  const child: ChildProcess = reaped(spawn(process.execPath, [...PARENT_WATCH, '--no-warnings', '--input-type=module', '-e', shim], { cwd: f.vault, env: childEnv(f), stdio: ['pipe', 'pipe', 'pipe'] }));
  const t0 = Date.now(), lines: BridgeLine[] = [], providers = new Map<string, string>(); let buffer = '', errors = '', id = 0;
  required(child.stdout, "Expected child.stdout to be non-null").setEncoding('utf8'); required(child.stderr, "Expected child.stderr to be non-null").on('data', (b: Buffer) => { errors += b.toString(); });
  // As BB does when a turn ends (the bridge's turn.boundary), the thread goes idle: thread.idle to the plugin's listeners.
  required(child.stdout, "Expected child.stdout to be non-null").on('data', (chunk: string) => { buffer += chunk; let end: number; while ((end = buffer.indexOf('\n')) >= 0) { const l = buffer.slice(0, end); buffer = buffer.slice(end + 1); if (l.trim()) {
    const value = bridgeMessage.parse(JSON.parse(l)), delta = value.method === 'thread/delta' ? threadDeltaNotificationParamsSchema.parse(value.params) : undefined;
    lines.push({ at: Date.now() - t0, value, ...(delta ? { delta } : {}) });
    if (delta?.deltas.some(d => d.kind === 'turn.boundary')) void f.idle(delta.threadId);
  } } });
  const options = { model: 'exo-opus-5-5', reasoningLevel: 'high', permissionMode: 'full', permissionScope: 'full', approvalReviewer: null, permissionEscalation: null, providerOptions: {} };
  const request = (method: string, params: object) => { const n = ++id; required(child.stdin, "Expected child.stdin to be non-null").write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); return n; };
  const response = async (n: number, ms = 15000) => {
    if (await settled(() => lines.some(l => l.value.id === n), ms, 20)) return required(lines.find(l => l.value.id === n), "Expected lines.find(l => l.value.id === n) to be non-null").value;
    throw new Error(`No response to request ${String(n)}: ${errors}`);
  };
  const deltas = (threadId: string) => lines.flatMap(l => l.delta?.threadId === threadId ? l.delta.deltas.map(d => ({ at: l.at, ...d })) : []);
  /** The turn this bridge started: from its turn.open to the boundary after Exo's reply. */
  const turn = (threadId: string) => {
    const d = deltas(threadId), reply = d.findIndex(x => x.kind === 'item.textClose'), open = d.slice(0, reply + 1).filter(x => x.kind === 'turn.open').at(-1);
    const end = reply < 0 ? undefined : d.slice(reply).find(x => x.kind === 'turn.boundary');
    return { open, end, replies: d.filter(x => x.kind === 'item.textClose').map(x => x.text) };
  };
  /** The turn of the message sent as request `asked` (send's answer) has ended: a turn's end after the bridge answered the
   *  message. After a restart the bridge only attaches with the first message, and before answering it ends the turn it
   *  replays from the journal: not this one's end. */
  const ended = (asked: number) => { const answered = lines.findIndex(l => l.value.id === asked); return answered >= 0 && lines.slice(answered).some(l => l.delta?.deltas.some(d => d.kind === 'turn.boundary')); };
  return {
    child, lines, errors: () => errors, deltas, turn, ended,
    models: () => response(request('model/list', {})),
    interrupt: (threadId: string) => response(request('thread/stop', { threadId, providerThreadId: providers.get(threadId), activeTurnId: null, intent: 'interrupt' })),
    /** thread/start, with the thread's first message as BB sends it for a spawned thread. */
    async start(threadId: string, input?: object[], providerThreadId?: string) {
      const answer = await response(request('thread/start', { threadId, ...(providerThreadId ? { providerThreadId } : {}), cwd: f.vault, instructionMode: 'append', options, ...(input ? { input } : {}) }));
      const result = answer.result === undefined ? undefined : threadStarted.parse(answer.result);
      if (result) providers.set(threadId, result.providerThreadId);
      return { ...answer, result };
    },
    /** turn/start as BB sends the person's message; `model`, the one picked in BB's model picker (default Opus). */
    send: (threadId: string, text: string, model = options.model) => request('turn/start', { threadId, providerThreadId: providers.get(threadId), clientRequestId: `creq_abcdefghi${'23456789'.charAt(id % 8)}`, options: { ...options, model }, input: [{ type: 'text', text }] }),
    async settled(threadIds: string[], ms = 20000) {
      if (!(await settled(() => threadIds.every(t => turn(t).end), ms, 20))) throw new Error(`Turns did not settle: ${JSON.stringify(lines.map(l => l.value))}\n${errors}`);
    },
  };
}

/** A raw owner view socket, as OwnerClient speaks it: one request, one response. */
export function ownerRequest(f: Fixture, value: object) {
  return new Promise<unknown>((resolve, reject) => {
    void import('node:net').then(({ createConnection }) => {
      const socket = createConnection(join(f.home, 'owner', 'rpc.sock')); let buffer = '';
      socket.setEncoding('utf8'); socket.on('error', reject);
      socket.on('data', c => { buffer += c.toString(); const at = buffer.indexOf('\n'); if (at >= 0) { socket.destroy(); resolve(JSON.parse(buffer.slice(0, at))); } });
      socket.write(JSON.stringify({ id: 'probe', ...value }) + '\n');
    });
  });
}

/** A "steps: <topic>" send on a surface (the fake model above): records each change of what the surface's exo_block reports
 * until Exo's turn has ended. The model holds each step until its line has been seen here, so none is missed under load. */
type ExoBlock = Awaited<ReturnType<FixtureRpc['exo_block']>>;
export async function stepsTurn(f: Fixture, threadId: string, topic: string, seen: (block: ExoBlock) => void = () => { /* no observer */ }): Promise<ExoBlock[]> {
  const blocks: ExoBlock[] = [], gates = join(f.optchatHome, 'steps'); let released = 0;
  mkdirSync(gates, { recursive: true });
  await f.rpc.exo_send({ threadId, text: `steps: ${topic}` });
  for (const end = Date.now() + 60000; ;) {
    if (Date.now() > end) throw new Error(`Exo's turn did not end: ${JSON.stringify(blocks)}`);
    const block = await f.rpc.exo_block({ threadId });
    if (JSON.stringify(block) !== JSON.stringify(blocks.at(-1))) { blocks.push(block); seen(block); }
    for (const lines = new Set(blocks.map(b => b.activity).filter(Boolean)).size; released < lines;) writeFileSync(join(gates, `${topic}-${String(++released)}`), '');
    if (!block.working) return blocks;
    await new Promise(r => setTimeout(r, 25));
  }
}

/** Starts a "parts:" turn (the fake model above) with `send` and lets the model write its call's `count` parts one by one:
 *  `seen(n)` runs once the pages extension has read part n, the model held there; the model then ends the call, and with
 *  `answered` is held again once the call's result has reached it, before it ends the turn. */
export async function partsTurn(f: Pick<Fixture, 'optchatHome'>, send: () => unknown, count: number, seen: (part: number) => Promise<void>, answered?: () => Promise<void>) {
  const gates = join(f.optchatHome, 'steps'), asked = () => records(join(f.optchatHome, 'model-requests.jsonl')).length, read = () => records(join(f.optchatHome, 'parts.jsonl')).length, before = read();
  const release = (n: number) => { writeFileSync(join(gates, `part-${String(n)}`), ''); };
  mkdirSync(gates, { recursive: true });
  // What a turn that failed left released.
  for (const name of readdirSync(gates)) if (name.startsWith('part-')) rmSync(join(gates, name));
  await send();
  for (let n = 1; n <= count; n++) {
    release(n);
    if (!(await settled(() => read() >= before + n, 30000, 20))) throw new Error(`Part ${String(n)} of Exo's call was not read`);
    await seen(n);
  }
  const requests = asked();
  release(count + 1);
  if (answered) {
    if (!(await settled(() => asked() > requests, 30000, 20))) throw new Error('Exo\'s call was not answered');
    await answered();
  }
  release(count + 2);
}

/** stepsTurn as the person sees it: after a "steps: <topic>" send from the rendered surface view, samples `line` (the activity
 * line on screen, undefined when it shows none) until `done` holds, releasing each held step of the fake model once a new
 * line has been seen on screen. Returns each line seen, in order. Wall-clock (Date.now()) deadline. */
export async function stepsShown(f: Fixture, topic: string, line: () => string | undefined, done: () => boolean, ms = 60000) {
  const lines: string[] = [], gates = join(f.optchatHome, 'steps'); let released = 0;
  mkdirSync(gates, { recursive: true });
  for (const end = Date.now() + ms; ;) {
    const now = line();
    if (now !== undefined && now !== lines.at(-1)) lines.push(now);
    for (const count = new Set(lines).size; released < count;) writeFileSync(join(gates, `${topic}-${String(++released)}`), '');
    if (done()) return lines;
    if (Date.now() > end) throw new Error(`Exo's turn did not end on screen; lines seen: ${JSON.stringify(lines)}`);
    await new Promise(r => setTimeout(r, 25));
  }
}
