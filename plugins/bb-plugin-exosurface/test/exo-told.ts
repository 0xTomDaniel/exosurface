// #405 (rule: owner ruling 2026-12-24 on #383): everything Exo is told and answered over one scripted conversation, driven
// through the live entry points (server.ts RPCs, the mock BB, host.ts, the release owner, real Pi; test/mock-bb.ts): each
// request the model received, and what the turn left in the session. Ids and times are normalised, nothing else; of a system
// message only the page extension's own sections and tools are kept, every other by its name.
// test/exo-told.test.ts holds it to test/exo-told.json.
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { z } from 'zod';
import { liveFixture, owner, bridge, partsTurn, piRequests, type PiMessage } from './mock-bb.ts';
import { waiter } from './wait.ts';
import { required } from './required.ts';
import { turnViaOwner } from '../legacy/surface/src/canvas-client.ts';

const CATALOG = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';
const TRIP = '- region "Trip plan" [ref=trip]:\n  - heading "Trip plan" [ref=title]\n  - textbox "Who" [ref=who]: Ada\n  - button "Book" [ref=book] [action=book] [sends=who]';
const GARDEN = '- region "Garden plan" [ref=garden]:\n  - heading "Garden plan" [ref=title]\n  - text [ref=step]: Dig the beds.';
const SECTIONS = ['exosurface', 'exosurface_reminder'], TOOLS = ['update_exosurface', 'read_exosurface'];
/** The scripted model's answers (answers.json, test/mock-bb.ts) to what the person says. */
const ANSWERS = {
  'What does the week look like?': 'page: Week plan |  | Monday: dentist at 9 ; Friday: day off',
  'Where should the tomatoes go?': 'ask: Garden beds |  | Tomatoes along the south fence',
  'Is Saturday still free?': 'words: Yes, Saturday still works.',
  'What about Sunday?': 'page: Sunday | Sunday is free. | Sunday is free. | ',
  'And if it rains?': 'page: Rainy Sunday | I can move the picnic. | Picnic moves to Monday',
};

// Loose on purpose: read from Pi's own journal, only the fields the recording keeps.
const entry = z.object({ type: z.string(), customType: z.string().optional(), data: z.unknown().optional(), content: z.unknown().optional(), display: z.unknown().optional(),
  message: z.object({ role: z.string(), toolName: z.string().optional(), isError: z.boolean().optional(), stopReason: z.string().optional() }).optional() });
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
/** Ids as <id>, times as <time>; the page state's own time, always 0, stays. */
const plain = (value: unknown, key = ''): unknown => {
  if (typeof value === 'string') return value.replace(UUID, '<id>').replace(/\b(call|draw|page|read|rewrite|version|parts)_\d{10,}\b/g, '$1_<id>').replace(/\(the version from [^)]*\)/g, '(the version from <time>)').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<time>');
  if (typeof value === 'number') return key === 'durationMs' || key === 'timestamp' && value !== 0 ? '<time>' : value;
  if (Array.isArray(value)) return value.map(v => plain(v));
  return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v, k)])) : value;
};
/** A system message: the page extension's sections and tools whole, any other by its name, all in the order sent. */
const told = (m: PiMessage) => m.role !== 'system' ? m : { role: m.role,
  sections: Object.entries(m.sections ?? {}).map(([name, text]) => SECTIONS.includes(name) ? { name, text } : { name }),
  toolsAdded: (m.toolsAdded ?? []).map(t => TOOLS.includes(t.name) ? t : { name: t.name }), toolsRemoved: m.toolsRemoved ?? [] };

/** Holds the conversation and returns the recording. */
export async function record() {
  const f = await liveFixture();
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(ANSWERS));
  const ownerProcess = await owner(f), host = bridge(f), until = waiter(() => host.errors());
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const pages = () => f.rpc.workspace({ deployment: 'main', cursor: null }), revision = async () => (await pages()).revision;
  const turns = () => host.deltas('primary').filter(d => d.kind === 'turn.boundary').length;
  const journal = () => readFileSync(required(f.piRuns()[0], 'the Pi run').sessionFile, 'utf8').split('\n').filter(Boolean).map(l => entry.parse(JSON.parse(l)));
  // Every distinct message once, in the order the model first received it. A request is the messages it held, by their place
  // here: how many it shares with the start of the request before it, then the others.
  const messages: string[] = [], steps: object[] = []; let requests = 0, entries = 0, last: number[] = [];
  const place = (m: PiMessage) => { const text = JSON.stringify(plain(told(m))), at = messages.indexOf(text); return at >= 0 ? at : messages.push(text) - 1; };
  const request = (sent: readonly PiMessage[]) => { const held = sent.map(place), differs = held.findIndex((at, i) => at !== last[i]), same = differs < 0 ? held.length : differs; last = held; return `the first ${String(same)}, then ${held.slice(same).join(' ')}`; };
  const note = (step: string, outcome?: unknown) => {
    const sent = piRequests(f), kept = journal();
    steps.push({ step, ...(outcome === undefined ? {} : { outcome }), requests: sent.slice(requests).map(r => request(r.messages)),
      journal: kept.slice(entries).map(e => plain(e.type === 'message' ? { type: e.type, ...e.message } : { type: e.type, ...(e.customType ? { customType: e.customType, data: e.data, content: e.content, display: e.display } : {}) })) });
    requests = sent.length; entries = kept.length;
  };
  const turn = async (step: string, start: () => unknown) => {
    const before = turns(); await start();
    await until(`the end of the turn: ${step}`, async () => { const s = await pages(); return turns() > before && s.ready && !s.streaming; });
    note(step);
  };
  const say = (step: string, text: string) => turn(step, () => f.rpc.exo_send({ threadId: 'primary', text }));
  const call = async (step: string, args: object) => say(step, `call: ${JSON.stringify({ baseRevision: await revision(), ...args })}`);
  /** Any tool, its call written whole in one part. */
  const uses = (step: string, tool: string, args: object) => turn(step, () => partsTurn(f, () => f.rpc.exo_send({ threadId: 'primary', text: `parts: ${JSON.stringify({ tool, parts: [JSON.stringify(args)] })}` }), 1, async () => { /* nothing to see */ }));
  const refused = async (step: string, args: object) => uses(step, 'update_exosurface', { baseRevision: await revision(), ...args });
  const edit = async (value: unknown) => f.rpc.edit({ threadId: 'primary', revision: await revision(), surfaceId: 'trip', updates: [{ path: '/who', value }], mutationId: randomUUID() });
  /** A version back with no message, Exo told of it another way: the person's turn as server.ts gives it to the owner. */
  const announced = (version: { surfaceId: string; revision: number }) => { const mutationId = randomUUID(); return turnViaOwner('primary', { id: mutationId, bringBack: { ...version, updates: [], mutationId, announced: true } }, f.home); };
  const back = (surface: string, at: number, updates: { path: string; value: unknown }[] = []) => f.rpc.pending({ threadId: 'primary', op: 'set', version: { surface, revision: at }, updates });

  try {
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    await until('Exo ready', async () => (await pages()).ready); note('the start');
    await say('a message before the first page', 'quiet: hello');
    await uses('Exo reads an empty surface', 'read_exosurface', {});
    await call('Exo draws the first page and says so', { snapshot: TRIP });
    await say('Exo answers with a page and no words', 'What does the week look like?');
    await say('Exo answers in words, then with a page', 'Where should the tomatoes go?');
    await say('Exo only ever answers in words', 'Is Saturday still free?');
    await say('Exo changes a page, then drops its words', 'What about Sunday?');
    await say('Exo changes a page and keeps its words', 'And if it rains?');
    await call('Exo draws a page with another beside it', { snapshot: GARDEN, focus: 'garden', beside: ['trip'] });
    await call('Exo edits a page', { edits: [{ page: 'garden', ref: 'step', op: 'replace', lines: '- text [ref=step]: Plant the beans.' }, { page: 'garden', ref: 'step', op: 'insertAfter', lines: '- text: Water them.' }] });
    await uses('Exo reads every page', 'read_exosurface', {});
    await uses('Exo reads a page', 'read_exosurface', { page: 'trip' });
    await uses('Exo reads an earlier version', 'read_exosurface', { page: 'trip', version: 1 });
    await uses('Exo reads a version that is not there', 'read_exosurface', { page: 'trip', version: 99 });
    await uses('Exo reads a page that is not there', 'read_exosurface', { page: 'absent' });
    await uses('Exo names a version and no page', 'read_exosurface', { version: 1 });
    await refused('refused: an old revision', { baseRevision: 1, snapshot: GARDEN });
    await refused('refused: no revision', { baseRevision: undefined, snapshot: GARDEN });
    await refused('refused: a revision that is no whole number', { baseRevision: 1.5, snapshot: GARDEN });
    await refused('refused: nothing asked', {});
    await refused('refused: an unknown operation', { edits: [{ page: 'garden', ref: 'step', op: 'rewrite', lines: '- text: x' }] });
    await refused('refused: an edit without its page', { edits: [{ ref: 'step', op: 'remove' }] });
    await refused('refused: an edit of a line that is not there', { edits: [{ page: 'garden', ref: 'absent', op: 'remove' }] });
    await refused('refused: a line that is no line', { snapshot: '- region "Bad" [ref=bad]:\n  no dash here' });
    await refused('refused: an unknown role', { snapshot: '- region "Bad" [ref=bad]:\n  - gizmo: x' });
    await refused('refused: a page that is not there withdrawn', { delete: ['absent'] });
    await refused('refused: a page that is not there on stage', { edits: [{ page: 'garden', ref: 'step', op: 'remove' }], focus: 'absent' });
    await edit('Grace'); await edit('Hedy'); note('the person edits a page twice');
    await say('a message after the edits', 'quiet: who goes?');
    await turn('the person presses a button with a typed value', async () => f.rpc.action({ threadId: 'primary', revision: await revision(), actionId: randomUUID(), metadata: { a2uiClientCapabilities: { '1.0': { supportedCatalogIds: [CATALOG] } } },
      event: { version: '1.0', action: { name: 'book', surfaceId: 'trip', sourceComponentId: 'book', timestamp: new Date().toISOString(), context: { who: 'Mary' } } } }));
    await call('Exo withdraws a page', { delete: ['garden'] });
    await uses('Exo reads a page it withdrew', 'read_exosurface', { page: 'garden' });
    await back('garden', 6); await say('a message brings back an earlier version', 'quiet: the garden again');
    await back('trip', 1, [{ path: '/who', value: 'Rosa' }]); await say('a message brings back an earlier version with an edit', 'quiet: the trip again');
    await announced({ surfaceId: 'garden', revision: 6 }); note('a page is brought back, already announced');
    await say('a message after it', 'quiet: and now');
    await announced({ surfaceId: 'trip', revision: 1 }); await edit('Lise'); note('a page is brought back, already announced, then edited');
    await say('a message after both', 'quiet: and then');
    for (const n of ['one', 'two', 'three', 'four', 'five']) await uses(`Exo draws page ${n}`, 'update_exosurface', { baseRevision: await revision(), snapshot: `- region "Plan ${n}" [ref=${n}]:\n  - text: Line of ${n}.` });
    await uses('Exo reads a page from history', 'read_exosurface', { page: 'week_plan' });
    await say('a message with pages in history', 'quiet: all of them');
    return { messages: messages.map((m): unknown => JSON.parse(m)), steps };
  } finally {
    for (const child of [host.child, ownerProcess] as ChildProcess[]) { child.kill('SIGTERM'); if (child.exitCode === null && child.signalCode === null) await new Promise(r => child.once('close', r)); }
    await new Promise(r => setTimeout(r, 1000)); rmSync(f.root, { recursive: true, force: true });
  }
}
