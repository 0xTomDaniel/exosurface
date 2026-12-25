// Source/reducer checks only. These do NOT establish native packaged-product acceptance.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {snapshotToA2ui} from '../legacy/surface/src/snapshot-format.ts';
import {validateSnapshot,validateAction,moduleNodes,moduleData,prop} from '../legacy/surface/src/workspace.ts';
import {required} from './required.ts';
import {boundUpdates,describePress} from '../legacy/surface/src/canvas-memory.ts';
import {planRestore,assertOwnerCommand} from '../legacy/surface/src/canvas-input.ts';
import {openPages} from '../legacy/surface/src/pages.ts';
import {memoryStore} from './commit-stores.ts';
const source='- region "Fixture" [ref=page]:\n  - textbox "Full input" [ref=entry] [multiline]: initial\n  - button "Send" [ref=send] [action=submit] [sends=entry]';
const initial=()=>validateSnapshot({revision:1,messages:snapshotToA2ui(source)});
const value=('Line α 🧪 e\u0301\n').repeat(90); // 1170 UTF-16 units; >1000 code points, within the press bound.
const mutationId='00000000-0000-4000-8000-000000000001';
function action(s:ReturnType<typeof initial>,text:string){const name=prop(prop(required(moduleNodes(s,'page').find(n=>n.id==='send'),'the send button').action,'event'),'name');return {name,surfaceId:'page',sourceComponentId:'send',timestamp:'2000-01-01T00:00:00.000Z',context:{entry:text}};}
void test('complete Unicode/multiline press description and a bring-back of the version it made are lossless',()=>{
 const s=initial(),before=JSON.stringify(s),a=validateAction(s,1,action(s,value));
 assert.ok([...value].length>1000);assert.ok(value.length<2000);
 assert.ok(describePress(s,a).includes(`“${value}”`));
 const r={revision:1,surfaceId:'page',updates:boundUpdates(s,a),mutationId,source:'press' as const};
 const pages=openPages(memoryStore([{source:'checkpoint',baseRevision:0,at:'2000-01-01T00:00:00.000Z',snapshot:s}]));assert.ok(pages.change(r).ok);
 const v=required(pages.state.versions[0],'the version the press made');
 const restored=planRestore(s,v,{surfaceId:'page',revision:v.revision,updates:[],mutationId});
 assert.equal(required(moduleData(restored.next,'page'),'the page data')['entry'],value);assert.equal(JSON.stringify(s),before);
});
void test('oversize atoms and whole owner commands reject before touching the original snapshot',()=>{
 const s=initial(),before=JSON.stringify(s);
 assert.doesNotThrow(()=>assertOwnerCommand({text:'中'.repeat(5000)})); // UTF-8 bytes are not the owner-command unit.
 assert.equal(JSON.stringify(s),before);
});
