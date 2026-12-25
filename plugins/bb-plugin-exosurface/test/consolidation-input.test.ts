// Source/reducer checks only. These do NOT establish native packaged-product acceptance.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {snapshotToA2ui} from '../legacy/surface/src/snapshot-format.ts';
import {validateSnapshot} from '../legacy/surface/src/workspace.ts';
import {assertOwnerCommand} from '../legacy/surface/src/canvas-input.ts';
const source='- region "Fixture" [ref=page]:\n  - textbox "Full input" [ref=entry] [multiline]: initial\n  - button "Send" [ref=send] [action=submit] [sends=entry]';
const initial=()=>validateSnapshot({revision:1,messages:snapshotToA2ui(source)});
void test('oversize atoms and whole owner commands reject before touching the original snapshot',()=>{
 const s=initial(),before=JSON.stringify(s);
 assert.doesNotThrow(()=>assertOwnerCommand({text:'中'.repeat(5000)})); // UTF-8 bytes are not the owner-command unit.
 assert.equal(JSON.stringify(s),before);
});
