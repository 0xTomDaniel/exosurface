// Refactoring pin (#302): what Exo reads back of a committed page, and the history replayed from session entries.
// Expected texts are the outputs of base 97fc22a, recorded as literals.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {changeMessages,snapshotToA2ui,surfaceSnapshot} from '../legacy/surface/src/snapshot-format.ts';
import {applyDelta,validateSnapshot} from '../legacy/surface/src/workspace.ts';
import {replayHistory} from '../legacy/surface/src/canvas-history.ts';
import {EXO_CATALOG} from '../legacy/surface/src/exo-catalog.ts';

const drawn=`- region "Plan" [ref=plan]:
  - meter "Done" [tone=good] [progress=0.5]: 50%
    - /detail: half way
  - list [flow] [direction=down]:
    - listitem "Start" [ref=a] [to=b]: begin
    - listitem "End" [ref=b]
  - textbox "Name" [ref=name]: Ada
  - button "Go" [ref=go] [primary] [sends=name]`;
// A Tabs title held as an A2UI {path} binding: valid A2UI that the snapshot format itself never writes.
const bound=()=>validateSnapshot({revision:1,messages:[
 {version:'v0.9.1',createSurface:{surfaceId:'m',catalogId:EXO_CATALOG}},
 {version:'v0.9.1',updateComponents:{surfaceId:'m',components:[{id:'root',component:'Column',children:['t']},{id:'t',component:'Tabs',tabs:[{title:{path:'/tt'},child:'x'},{title:'Plain',child:'y'}]},{id:'x',component:'Text',text:'x'},{id:'y',component:'Text',text:'y'}]}},
 {version:'v0.9.1',updateDataModel:{surfaceId:'m',path:'/',value:{tt:'Bound'}}}]});

void test('a committed page reads back as snapshot text, a bound tab title as its JSON, kept through an edit',()=>{
 const s=validateSnapshot({revision:1,messages:snapshotToA2ui(drawn)});
 assert.equal(surfaceSnapshot(s,'plan'),`- region "Plan" [ref=plan]:
  - meter "Done" [ref=m1] [tone=good] [progress=0.5]: 50%
    - /detail: half way
  - list [ref=fl2] [flow] [direction=down]:
    - listitem "Start" [ref=a] [to=b]: begin
    - listitem "End" [ref=b]
  - textbox "Name" [ref=name]: Ada
  - button "Go" [ref=go] [primary] [sends=name]`);
 const tabs=`- region "M" [ref=m]:
  - tablist [ref=t]:
    - tab {"path":"/tt"}:
      - text [ref=x]: x
    - tab "Plain":
      - text [ref=y]: y`;
 assert.equal(surfaceSnapshot(bound(),'m'),tabs);
 const {messages}=changeMessages(bound(),{edits:[{surface:'m',ref:'y',op:'insertAfter',lines:'- text: added'}]});
 assert.equal(surfaceSnapshot(applyDelta(bound(),{baseRevision:1,revision:2,messages}),'m'),`${tabs}\n      - text [ref=t1]: added`);
});

void test('session entries replay into versions: cards name actions, a deletion without cards retires',()=>{
 const draw=(revision:number,id:string)=>({baseRevision:revision-1,revision,messages:snapshotToA2ui(`- region "P ${id}" [ref=${id}]:\n  - text: ${id}`)});
 const tool=(delta:unknown,details:object,timestamp:string)=>({type:'message',timestamp,message:{role:'toolResult',toolName:'update_exosurface',isError:false,details:{delta,...details}}});
 const {versions}=replayHistory([
  tool(draw(1,'p1'),{cards:[{surface:'p1',action:'drew'}]},'2001-01-01T00:00:00.000Z'),
  tool(draw(2,'p2'),{},'2001-01-02T00:00:00.000Z'),
  {type:'custom',customType:'exosurface-composition-commit',data:{source:'canvas-edit',delta:{baseRevision:2,revision:3,messages:[{version:'v0.9.1',updateDataModel:{surfaceId:'p1',path:'/',value:{}}}]}}},
  tool({baseRevision:3,revision:4,messages:[{version:'v0.9.1',deleteSurface:{surfaceId:'p2'}}]},{},'2001-01-04T00:00:00.000Z')]);
 assert.deepEqual(versions.map(v=>[v.revision,v.at,v.surface,v.title,v.action]),[
  [1,'2001-01-01T00:00:00.000Z','p1','P p1','drew'],
  [2,'2001-01-02T00:00:00.000Z','p2','P p2','drew'],
  [3,'1970-01-01T00:00:00.000Z','p1','P p1','changed'],
  [4,'2001-01-04T00:00:00.000Z','p2','P p2','retired']]);
});
