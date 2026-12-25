// #405, seam `surface server RPCs`: what the person's view gets while Exo writes a page call. The fake model writes the call
// in parts, each held until the test has read the view (partsTurn, test/mock-bb.ts); host.ts, the release owner, the real Pi
// CLI and its page extension are real. A drawing is `delivery.preview` of the `workspace` answer, beside the pages as they are.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { liveFixture, owner, bridge, partsTurn } from './mock-bb.ts';
import { waiter } from './wait.ts';
import { required } from './required.ts';

const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
const until = waiter(() => host.errors());
const start = await host.start('primary');
assert.equal(start.error, undefined, JSON.stringify(start));
after(async () => {
  for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
  await new Promise(r => setTimeout(r, 1000));
  rmSync(f.root, { recursive: true, force: true });
});

type View = Awaited<ReturnType<typeof view>>;
const view = () => f.rpc.workspace({ deployment: 'main', cursor: null });
const turns = () => host.deltas('primary').filter(d => d.kind === 'turn.boundary').length;
/** Exo writes `parts` as one call; answers what the view got after each part, once the call was answered (Exo's turn still
 *  going on; none when it fails), and once the turn has ended. */
async function writes(parts: string[], more: { tool?: string; fails?: true } = {}) {
  const before = turns(), during: View[] = [], answered: View[] = [];
  await partsTurn(f, () => f.rpc.exo_send({ threadId: 'primary', text: `parts: ${JSON.stringify({ parts, ...more })}` }), parts.length, async () => { during.push(await view()); }, more.fails ? undefined : async () => { answered.push(await view()); });
  await until('the end of the turn', async () => { const s = await view(); return turns() > before && s.ready && !s.streaming; });
  return { during, answered: answered[0], after: await view() };
}
const pageMessages = z.array(z.looseObject({ updateComponents: z.looseObject({ components: z.array(z.looseObject({ text: z.string().optional(), caption: z.string().optional() })) }).optional() }));
/** The texts and table captions of page messages, in order. */
const words = (messages: unknown) => pageMessages.parse(messages).flatMap(m => m.updateComponents?.components ?? []).flatMap(c => c.text ?? c.caption ?? []);
/** The words drawn after each part, null for no drawing. */
const drawings = (during: View[]) => during.map(s => s.delivery.preview && words(s.delivery.preview.messages));
const CATALOG = 'urn:exosurface:catalog:exo-visual:v1';

void test('rule: drawing while Exo writes: nothing before the first complete line, then each complete line, then the finished page in its place', async () => {
  const { during, answered, after } = await writes(['{"baseRevision":0,"snapshot":"- region \\"Trip', ' plan\\" [ref=trip]:\\', 'n  - heading \\"Trip plan\\" [ref=title]\\n  - te', 'xt [ref=one]: Pack light\\n', '  - text [ref=two]: Lea', 've early"', '}']);
  assert.deepEqual(drawings(during), [null, null, ['## Trip plan'], ['## Trip plan', 'Pack light'], ['## Trip plan', 'Pack light'], ['## Trip plan', 'Pack light', 'Leave early'], ['## Trip plan', 'Pack light', 'Leave early']]);
  // A drawing is page messages from the revision Exo writes from, beside the pages as they are.
  const { toolCallId, ...first } = required(during[2]?.delivery.preview, 'the first drawing');
  assert.match(toolCallId, /^parts_\d+$/);
  assert.deepEqual(first, { baseRevision: 0, messages: [
    { version: '1.0', createSurface: { surfaceId: 'trip', catalogId: CATALOG } },
    { version: '1.0', updateComponents: { surfaceId: 'trip', components: [{ id: 'root', component: 'Column', children: ['title'] }, { id: 'title', component: 'Text', text: '## Trip plan' }] } },
    { version: '1.0', updateDataModel: { surfaceId: 'trip', path: '/', value: {} } }] });
  for (const s of during) assert.deepEqual([s.revision, s.delivery.checkpoint], [0, null]);
  for (const s of [answered, after]) assert.deepEqual([s?.revision, s?.delivery.preview, words(s?.delivery.checkpoint?.messages)], [1, null, ['## Trip plan', 'Pack light', 'Leave early']]);
});

void test('rule: drawing while Exo writes: nothing for a call made from an old revision', async () => {
  const { during, after } = await writes(['{"baseRevision":0,"snapshot":"- region \\"Late plan\\" [ref=late]:\\n  - heading \\"Late plan\\"\\n', '  - text: Too late\\n"}']);
  assert.deepEqual(drawings(during), [null, null]);
  assert.deepEqual([after.revision, after.delivery.preview], [1, null]);
});

void test('rule: drawing while Exo writes: a part that does not check out keeps the last good drawing, and a refused call leaves none', async () => {
  const { during, answered, after } = await writes(['{"baseRevision":1,"snapshot":"- region \\"Garden\\" [ref=garden]:\\n  - heading \\"Garden\\"\\n', '  - table \\"Beds\\":\\n', '    - row [header]: Bed | Crop\\n    - row: South | Beans\\n', '  - gizmo: Unknown\\n', '  - text: After it\\n"}']);
  const garden = ['## Garden'], beds = ['## Garden', 'Beds'];
  assert.deepEqual(drawings(during), [garden, garden, beds, beds, beds]);
  for (const s of [answered, after]) assert.deepEqual([s?.revision, s?.delivery.preview], [1, null]);
});

void test('rule: drawing while Exo writes: a turn that ends mid-call leaves no drawing', async () => {
  const { during, after } = await writes(['{"baseRevision":1,"snapshot":"- region \\"Garden\\" [ref=garden]:\\n  - heading \\"Garden\\"\\n', '  - text: Beans'], { fails: true });
  assert.deepEqual(drawings(during), [['## Garden'], ['## Garden']]);
  assert.deepEqual([after.revision, after.delivery.preview], [1, null]);
});

// Exo has only the snapshot tool here, so the older call, drawn as it is written, is refused when complete.
void test('rule: drawing while Exo writes: the older page tool draws each complete message, then each complete component', async () => {
  const create = { version: '1.0', createSurface: { surfaceId: 'old', catalogId: CATALOG } }, data = { version: '1.0', updateDataModel: { surfaceId: 'old', path: '/', value: {} } };
  const root = { id: 'root', component: 'Column', children: ['a', 'b'] }, a = { id: 'a', component: 'Text', text: 'One' }, b = { id: 'b', component: 'Text', text: 'Two' };
  const components = (...of: object[]) => ({ version: '1.0', updateComponents: { surfaceId: 'old', components: of } });
  const { during, answered, after } = await writes([`{"baseRevision":1,"messages":[${JSON.stringify(create)}`, `,{"version":"1.0","updateComponents":{"surfaceId":"old","components":[${JSON.stringify(root)}`, `,${JSON.stringify(a)},{"id":"b","component":"Te`, 'xt","text":"Two"}]', `}},${JSON.stringify(data)}`, ']}'], { tool: 'apply_workspace' });
  assert.deepEqual(during.map(s => s.delivery.preview?.messages), [undefined, [create], [create, components(root, a)], [create, components(root, a, b)], [create, components(root, a, b)], [create, components(root, a, b), data]]);
  for (const s of [answered, after]) assert.deepEqual([s?.revision, s?.delivery.preview], [1, null]);
});
