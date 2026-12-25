// #388 (spec page-messages, acceptance-earlier-page-press; pages-and-activity, acceptance-keep): every kind of page change,
// driven through the live entry points (server.ts RPCs, the mock BB, host.ts, the release owner, real Pi; test/mock-bb.ts),
// and what each leaves behind: the workspace answer, the page versions, the page state Exo's model receives and the session
// entries. Ids and times are normalised, nothing else. test/page-changes.test.ts holds it to test/page-changes.json.
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { z } from 'zod';
import { liveFixture, owner, bridge, piRequests } from './mock-bb.ts';
import { waiter } from './wait.ts';
import { required } from './required.ts';
import { automatic } from './memory-focus.ts';

const CATALOG = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json', EXO_CATALOG = 'urn:exosurface:catalog:exo-visual:v1';
const TRIP = '- region "Trip plan" [ref=trip]:\n  - heading "Trip plan" [ref=title]\n  - textbox "Who" [ref=who]: Ada\n  - button "Book" [ref=book] [action=book] [sends=who]';
const page = (ref: string, title: string) => `- region "${title}" [ref=${ref}]:\n  - heading "${title}" [ref=title]\n  - text [ref=step]: First line of ${title}.`;
/** A surface as the legacy checkpoint tool stored it: two pages and no stage, so the newest is in view only for being newest. */
const CHECKPOINT = { revision: 60, messages: [['old', 'Old plan'], ['newer', 'Newer plan']].flatMap(([id, title]) => [
  { version: 'v0.9.1', createSurface: { surfaceId: id, catalogId: EXO_CATALOG } },
  { version: 'v0.9.1', updateComponents: { surfaceId: id, components: [{ id: 'root', component: 'Column', children: ['title', 'who'] }, { id: 'title', component: 'Text', text: title, variant: 'h2' }, { id: 'who', component: 'TextField', label: 'Who', value: { path: '/who' }, variant: 'shortText' }] } },
  { version: 'v0.9.1', updateDataModel: { surfaceId: id, path: '/', value: { who: 'Ada' } } }]) };

// Loose on purpose: read from Pi's own journal, only the fields the recording keeps.
const entry = z.object({ type: z.string(), id: z.string().optional(), timestamp: z.string().optional(), customType: z.string().optional(), data: z.unknown().optional(), content: z.unknown().optional(),
  message: z.object({ role: z.string(), toolName: z.string().optional(), isError: z.boolean().optional(), content: z.unknown().optional(), details: z.unknown().optional() }).optional() });
type Entry = z.infer<typeof entry>;
const version = z.looseObject({ revision: z.number(), at: z.string(), surface: z.string() });
const changeOf = z.object({ delta: z.object({ revision: z.number() }) });
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/** Drives every kind of page change once, in order, and returns the recording. */
export async function record() {
  const f = await liveFixture(), epochs: string[] = [], steps: object[] = [];
  let ownerProcess = await owner(f), host = bridge(f), started = Date.now(), restarted = false, cursor: { epoch: string; revision: number } | null = null, requests = 0;
  // The request that carried the last message to Exo, none (0) until this turn's is sent.
  let asked = 0;
  const send = (threadId: string, text: string) => { asked = host.send(threadId, text); };
  f.provider.deliver = send;
  const until = waiter(() => host.errors());
  /** The turn of that message has ended: a turn's end after the bridge answered the message. After a restart the bridge only
   *  attaches with the first message, and before answering it ends the turn it replays from the journal: not this one's end. */
  const ended = () => { const answered = host.lines.findIndex(l => l.value.id === asked); return answered >= 0 && host.lines.slice(answered).some(l => l.delta?.deltas.some(d => d.kind === 'turn.boundary')); };
  const pages = (from: typeof cursor = null) => f.rpc.workspace({ deployment: 'main', cursor: from });
  const revision = async () => (await pages()).revision;
  const file = () => required(f.piRuns()[0], 'the Pi run').sessionFile;
  const entries = (): Entry[] => readFileSync(file(), 'utf8').split('\n').filter(Boolean).map(l => entry.parse(JSON.parse(l)));

  /** The epoch by its order of appearance; an id as <id>; a time in words as <time>. */
  const plain = (value: unknown): unknown => {
    if (typeof value === 'string') {
      const known = epochs.indexOf(value); if (known >= 0) return `epoch ${String(known + 1)}`;
      return value.replace(UUID, '<id>').replace(/\b(call|draw|page)_\d{10,}\b/g, '$1_<id>').replace(/\(the version from [^)]*\)/g, '(the version from <time>)').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<time>');
    }
    if (Array.isArray(value)) return value.map(plain);
    return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)])) : value;
  };
  /** The page versions the server reads; each time told as the moment of the change or, replayed, as its session entry's. */
  const versions = () => {
    const written = new Map(entries().flatMap(e => { const c = changeOf.safeParse(e.type === 'custom' ? e.data : e.message?.details); return c.success ? [[c.data.delta.revision, e.timestamp] as const] : []; }));
    return readFileSync(join(f.home, 'workspace', 'history.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => version.parse(JSON.parse(l)))
      .map(v => ({ ...v, at: Date.parse(v.at) >= started ? '<live>' : restarted && written.get(v.revision) === v.at ? '<its entry>' : v.at }));
  };
  let seen: unknown[] = [];
  /** Records what a step left: the answer to the last cursor and to none, the versions it added (all, when rewritten), the page state sent. */
  const note = async (step: string, outcome?: unknown) => {
    const caught = await pages(cursor), whole = await pages();
    if (!epochs.includes(whole.delivery.epoch)) epochs.push(whole.delivery.epoch);
    cursor = { epoch: whole.delivery.epoch, revision: whole.revision };
    const now = versions(), grew = seen.length <= now.length && JSON.stringify(now.slice(0, seen.length)) === JSON.stringify(seen), sent = piRequests(f), last = sent.length > requests ? automatic(required(sent.at(-1), 'the last request').messages) : undefined;
    steps.push({ step, ...(outcome === undefined ? {} : { outcome: plain(outcome) }), answer: plain(caught), checkpoint: plain(whole.delivery.checkpoint), versions: { from: grew ? seen.length : 0, added: plain(grew ? now.slice(seen.length) : now) }, ...(last ? { pageState: last } : {}) });
    seen = now; requests = sent.length;
  };
  const idle = () => until('Exo idle', async () => { const s = await pages(); return s.ready && !s.streaming; });
  const turn = async (start: () => unknown) => { asked = 0; const out = await start(); await until('the end of the turn', ended); await idle(); return out; };
  const call = async (args: object) => turn(async () => { send('primary', `call: ${JSON.stringify({ baseRevision: await revision(), ...args })}`); });
  const refused = async (work: Promise<unknown>) => work.then(() => 'accepted', (e: unknown) => e instanceof Error ? e.message : String(e));
  const edit = async (surfaceId: string, updates: { path: string; value: unknown }[], more: { keep?: true; revision?: number } = {}) => f.rpc.edit({ threadId: 'primary', revision: more.revision ?? await revision(), surfaceId, updates, ...(more.keep ? { keep: true } : {}), mutationId: randomUUID() });
  const press = async (who: string, rewind?: { surface: string; revision: number }) => turn(async () => f.rpc.action({ threadId: 'primary', revision: await revision(), ...(rewind ? { rewind } : {}), actionId: randomUUID(), metadata: { a2uiClientCapabilities: { '1.0': { supportedCatalogIds: [CATALOG] } } },
    event: { version: '1.0', action: { name: 'book', surfaceId: 'trip', sourceComponentId: 'book', timestamp: new Date().toISOString(), context: { who } } } }));
  const say = (text: string, from?: string) => turn(() => f.rpc.exo_send({ threadId: 'primary', text, ...(from ? { page: from } : {}) }));
  const stop = async () => { for (const child of [host.child, ownerProcess] as ChildProcess[]) { child.kill('SIGTERM'); if (child.exitCode === null && child.signalCode === null) await new Promise(r => child.once('close', r)); } };
  const start = async () => { const answer = await host.start('primary'); if (answer.error) throw new Error(answer.error.message); await idle(); };
  const restart = async (stopped: () => void = () => { /* nothing done while stopped */ }) => { await stop(); stopped(); started = Date.now(); restarted = true; ownerProcess = await owner(f); host = bridge(f); await start(); };

  try {
    await start();
    await call({ snapshot: TRIP }); await note('Exo draws the first page');
    await call({ snapshot: page('garden', 'Garden plan') }); await note('Exo draws a second page');
    await call({ edits: [{ page: 'garden', ref: 'step', op: 'replace', lines: '- text [ref=step]: Dig the beds.' }] }); await note('Exo edits a page');
    await call({ baseRevision: 1, snapshot: page('late', 'Late plan') }); await note('Exo\'s stale call is refused');
    await call({ edits: [{ page: 'garden', ref: 'absent', op: 'remove' }] }); await note('Exo\'s edit of nothing is refused');
    await edit('trip', [{ path: '/who', value: 'Grace' }]); await note('the person edits a page that is not on stage');
    await note('the person\'s edits are refused', { stale: await refused(edit('trip', [{ path: '/who', value: 'Late' }], { revision: 1 })), path: await refused(edit('trip', [{ path: '/other', value: 'x' }])), value: await refused(edit('trip', [{ path: '/who', value: 7 }])), empty: await refused(edit('trip', [])), keep: await refused(edit('absent', [], { keep: true })), send: await refused(f.rpc.exo_send({ threadId: 'primary', text: 'from nowhere', page: 'absent' })) });
    await edit('trip', [], { keep: true }); await note('the person keeps a page');
    await press('Hedy'); await note('a press with a typed value on a page that is not on stage');
    await press('Hedy'); await note('a press with nothing new typed on the page on stage');
    await say('quiet: from the garden', 'garden'); await note('a send from a page that is not on stage');
    await call({ snapshot: page('lime', 'Lime plan'), focus: 'lime', beside: ['trip'] }); await note('Exo draws a page with another beside');
    await say('quiet: from the trip', 'trip'); await note('a send from the page beside');
    await call({ delete: ['garden'] }); await note('Exo withdraws a page');
    await f.rpc.pending({ threadId: 'primary', op: 'set', version: { surface: 'garden', revision: 2 } });
    await say('quiet: bring the garden back'); await note('a message brings back a withdrawn page');
    await f.rpc.pending({ threadId: 'primary', op: 'set', version: { surface: 'trip', revision: 1 }, updates: [{ path: '/who', value: 'Mary' }] });
    await press('Mary', { surface: 'trip', revision: 1 }); await note('a press on an earlier version brings it back with its typed value');
    for (const n of ['one', 'two', 'three', 'four', 'five']) await call({ snapshot: page(n, `Plan ${n}`) });
    await note('Exo draws up to eight pages');
    await call({ snapshot: page('six', 'Plan six') }); await note('a ninth page slides one into history');
    await call({ edits: [{ page: 'lime', ref: 'step', op: 'replace', lines: '- text [ref=step]: Back again.' }] }); await note('Exo edits a page from history');
    await restart(); await note('a restart');
    await edit('trip', [{ path: '/who', value: 'Rosa' }]); await note('the person edits after the restart');
    await restart(() => { appendFileSync(file(), `${JSON.stringify({ type: 'message', id: 'c0ffee01', parentId: required(entries().at(-1)?.id, 'the last entry'), timestamp: '2026-01-02T03:04:05.000Z', message: { role: 'toolResult', toolCallId: 'legacy', toolName: 'publish_workspace', content: [{ type: 'text', text: 'Legacy checkpoint' }], details: { workspace: CHECKPOINT }, isError: false, timestamp: 1767323045000 } })}\n`); });
    await note('a restart on a legacy checkpoint');
    await say('quiet: from the newest', 'newer'); await note('a send from the page on stage only because it is the newest');
    await edit('old', [{ path: '/who', value: 'Lise' }]); await note('the person edits a page of the checkpoint');
    await restart(); await note('a restart after the checkpoint');
    const { OwnerClient } = await import('../legacy/primary/src/owner-client.ts');
    const client = await OwnerClient.open('primary', () => { /* no view */ }, () => { /* closed below */ });
    try { await client.send('attach'); const before = await revision(); await client.send('prompt', { message: '/workspace-clear' }); await until('the clear', async () => await revision() === before + 1); }
    finally { await client.close(); }
    await note('the person clears the surface');
    await call({ snapshot: TRIP }); await note('Exo draws after the clear');
    await restart(); await note('a restart after the clear');
    const journal = entries().map(e => plain(e.type === 'message' ? { type: e.type, role: e.message?.role, ...(e.message?.role === 'user' ? { content: e.message.content } : {}), ...(e.message?.role === 'toolResult' ? { toolName: e.message.toolName, isError: e.message.isError, content: e.message.content, details: e.message.details } : {}) }
      : { type: e.type, ...(e.customType ? { customType: e.customType, data: e.data, content: e.content } : {}) }));

    // The catch-up window: how many changes back a view can still catch up without a new checkpoint.
    const reach = async () => { const { revision: at, delivery } = await pages(); let back = 0; while (back < at && !('checkpoint' in (await pages({ epoch: delivery.epoch, revision: at - back - 1 })).delivery)) back++; return back; };
    for (let n = 0; n < 131; n++) await edit('trip', [{ path: '/who', value: `Guest ${String(n)}` }]);
    const small = await reach();
    for (let n = 0; n < 40; n++) await edit('trip', [{ path: '/who', value: String(n % 10).repeat(16000) }]);
    return { steps, journal, window: { small, large: await reach() } };
  } finally { await stop(); await new Promise(r => setTimeout(r, 1000)); rmSync(f.root, { recursive: true, force: true }); }
}
