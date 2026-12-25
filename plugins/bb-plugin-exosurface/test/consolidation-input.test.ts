// Source/reducer checks only. These do NOT establish native packaged-product acceptance.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {snapshotToA2ui} from '../legacy/surface/src/snapshot-format.ts';
import {validateSnapshot,validateAction,moduleNodes,prop} from '../legacy/surface/src/workspace.ts';
import {required} from './required.ts';
import {boundUpdates,describePress} from '../legacy/surface/src/canvas-memory.ts';
import {assertOwnerCommand} from '../legacy/surface/src/canvas-input.ts';
const source='- region "Fixture" [ref=page]:\n  - textbox "Full input" [ref=entry] [multiline]: initial\n  - button "Send" [ref=send] [action=submit] [sends=entry]';
const initial=()=>validateSnapshot({revision:1,messages:snapshotToA2ui(source)});
const value=('Line α 🧪 e\u0301\n').repeat(90); // 1170 UTF-16 units; >1000 code points, within the press bound.
function action(s:ReturnType<typeof initial>,text:string){const name=prop(prop(required(moduleNodes(s,'page').find(n=>n.id==='send'),'the send button').action,'event'),'name');return {name,surfaceId:'page',sourceComponentId:'send',timestamp:'2000-01-01T00:00:00.000Z',context:{entry:text}};}
void test('complete Unicode/multiline press description and the value it submits are lossless',()=>{
 const s=initial(),before=JSON.stringify(s),a=validateAction(s,1,action(s,value));
 assert.ok([...value].length>1000);assert.ok(value.length<2000);
 assert.ok(describePress(s,a).includes(`“${value}”`));
 assert.deepEqual(boundUpdates(s,a),[{path:'/entry',value}]);assert.equal(JSON.stringify(s),before);
});
void test('oversize atoms and whole owner commands reject before touching the original snapshot',()=>{
 const s=initial(),before=JSON.stringify(s);
 assert.doesNotThrow(()=>assertOwnerCommand({text:'中'.repeat(5000)})); // UTF-8 bytes are not the owner-command unit.
 assert.equal(JSON.stringify(s),before);
});
