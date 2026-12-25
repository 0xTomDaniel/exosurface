// #345 at the snapshot format (seam `Snapshot format read and change`): a page with every block Exo can write, stored in A2UI
// 1.0 and in v0.9.1 (test/all-blocks.ts), read by Exo and written back as read, in the surface's page history
// replayed from session entries (legacy/surface/src/snapshot-format.ts). Expected: the texts and the press written out by hand, and the page as stored before the write.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeMessages, surfaceSnapshot } from '../legacy/surface/src/snapshot-format.ts';
import { replayHistory } from '../legacy/surface/src/canvas-history.ts';
import { atPath, boundPath, moduleData, moduleNodes, offeredContext, prop, validateAction, type Snapshot } from '../legacy/surface/src/workspace.ts';
import { required } from './required.ts';
import { PAGES, edits, PRESS, STORED_V091, edited, page, read } from './all-blocks.ts';

const tool = (delta: object, cards: object[]) => ({ type: 'message', timestamp: '2026-03-01T09:00:00.000Z', message: { role: 'toolResult', toolName: 'update_exosurface', isError: false, details: { delta, cards } } });
/** What the person sees of a page: its blocks (by id, so order and nesting are in their children) and its values. */
const shown = (blocks: readonly { id?: unknown }[], data: unknown) => ({ blocks: [...blocks].sort((x, y) => String(x.id).localeCompare(String(y.id))), data });
const surfaceShown = (s: Snapshot | null, ref: string) => { const n = required(s, 'the page'); return shown(moduleNodes(n, ref), moduleData(n, ref)); };
/** What the button sends: its action and each value its context resolves to, as the renderer resolves it. */
const sends = (s: Snapshot | null, ref: string) => {
  const n = required(s, 'the page'), button = moduleNodes(n, ref).find(c => c.id === PRESS.ref), data = moduleData(n, ref);
  return { action: prop(prop(button?.action, 'event'), 'name'), values: Object.fromEntries(offeredContext(button).map(([k, v]) => [k, atPath(data, required(boundPath(v), 'a bound value'))])) };
};

void test('page-messages#acceptance-read-round-trip: in the surface page history, every block stored in A2UI 1.0 or v0.9.1 reads and writes back as it was, its button sends the same, its refs still edit it', () => {
  for (const { ref, title, stored, note } of PAGES) {
    const messages = stored === '1.0' ? changeMessages(null, { snapshot: page(ref, title) }).messages : structuredClone(STORED_V091);
    const branch: unknown[] = [tool({ baseRevision: 0, revision: 1, messages }, [{ surface: ref, action: 'drew' }])];
    const change = (args: Parameters<typeof changeMessages>[1]) => { const { current } = replayHistory(branch), revision = current?.revision ?? 0;
      branch.push(tool({ baseRevision: revision, revision: revision + 1, messages: changeMessages(current, args).messages }, [{ surface: ref, action: 'edited' }])); return replayHistory(branch).current; };
    const before = replayHistory(branch).current, text = surfaceSnapshot(required(before, 'the page'), ref);
    assert.equal(text, read(ref, title, note), stored);
    const after = change({ snapshot: text });
    assert.equal(surfaceSnapshot(required(after, 'the page'), ref), text, stored);
    assert.deepEqual(surfaceShown(after, ref), surfaceShown(before, ref), stored);
    for (const s of [before, after]) {
      assert.deepEqual(sends(s, ref), { action: PRESS.action, values: PRESS.values }, stored);
      validateAction(required(s, 'the page'), required(s, 'the page').revision, { name: PRESS.action, surfaceId: ref, sourceComponentId: PRESS.ref, timestamp: '2026-03-01T09:00:00.000Z', context: PRESS.values });
    }
    assert.equal(surfaceSnapshot(required(change({ edits: edits(note).map(e => ({ surface: ref, ...e })) }), 'the page'), ref), edited(ref, title, note), stored);
  }
});
