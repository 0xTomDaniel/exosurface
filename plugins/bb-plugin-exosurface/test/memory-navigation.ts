// #360 (spec conversation-memory: acceptance-parent-knows-child, -memory-navigation, -missing-original): a surface on the
// pinned stock OptChat (liveFixture({ optchat: 'pinned' })) through dist/native-optchat.mts, the real Pi CLI and the scripted
// offline model (test/mock-bb.ts). The person talks once, so the surface has a session and an archive. While Exo is stopped,
// its session gains what the archive never saw (the fixture writes it, as Pi records it): a page-only answer of two page
// draws recorded at the same instant, and before it a Pi summary whose originals are gone from the session. Exo starts;
// the person asks for the first draft's exact words, for the second draft's, and for an exact quote of the summarized
// discussion; Exo restarts; the person asks for the first draft's words again. Each answer comes from the model's own
// search, zoom and date calls on OptChat's archive tools ("archive:" in test/mock-bb.ts) and is rendered as a page.
// Shared by test/memory-navigation.test.ts and demo/surfaces memory-navigation.
import type { ChildProcess } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { liveFixture, owner, bridge, piRequests, type PiMessage } from './mock-bb.ts';
import { settled } from './wait.ts';
import { required } from './required.ts';
import { MACHINE_STATE } from '../legacy/surface/src/workspace-frame.ts';

/** The phrases only the session-only page-only answer holds: its first draw, its second. */
export const FIRST = 'Ochre lantern itinerary', SECOND = 'Saffron kite route';
/** The instant both draws were recorded, and the page versions each committed (as the page tool reported them). */
export const AT = Date.parse('2026-11-03T09:15:00.000Z'), FIRST_PAGE = 'trip@1', SECOND_PAGE = 'trip@2';
/** Pi's summary of a discussion whose originals the session no longer holds, and the phrase the person quotes from it. */
export const SUMMARY = 'Summary: the person chose the cedar deck over the larch deck.';
const SUMMARIZED = 'cedar deck';
const ASK_FIRST = 'What exact words did the first trip draft use?', ASK_SECOND = 'And the second draft?', ASK_QUOTE = 'Quote exactly what I said about the deck.';
/** The answer pages, by the page ref each draws. */
const PAGES = { first: 'first_draft', second: 'second_draft', quote: 'deck_quote', again: 'first_draft_again' } as const;
const ANSWERS = { Hello: 'words: Hello.', [ASK_FIRST]: `archive: First draft | ${FIRST}`, [ASK_SECOND]: `archive: Second draft | ${SECOND}`, [ASK_QUOTE]: `archive: Deck quote | ${SUMMARIZED}` };
const ASK_AGAIN = 'Once more: the first trip draft, exact words?';

/** What the session-only answer is, as Pi writes it: the person's request, one assistant message with two page draws at
 *  the same instant, their results; before them a Pi summary whose parent entry is gone. Chained to the session's leaf. */
function sessionOnly(leaf: string) {
  const entry = (id: string, parentId: string | null, rest: object) => JSON.stringify({ id, parentId, timestamp: new Date(AT).toISOString(), ...rest });
  const draw = (id: string, text: string) => ({ type: 'toolCall', id, name: 'update_exosurface', arguments: { baseRevision: 0, snapshot: `- region "Trip" [ref=trip]:\n  - text [ref=plan]: ${text}` } });
  const result = (id: string, revision: number) => ({ role: 'toolResult', toolCallId: id, toolName: 'update_exosurface', content: [{ type: 'text', text: `Surface revision ${String(revision)}: drew page trip.` }], details: { revision, cards: [{ surface: 'trip', action: 'drew', revision }] }, isError: false, timestamp: AT });
  return [
    entry('k-orphan', 'gone-before-compaction', { type: 'compaction', summary: SUMMARY, firstKeptEntryId: 'gone-before-compaction', tokensBefore: 1200 }),
    entry('so-user', leaf, { type: 'message', message: { role: 'user', content: [{ type: 'text', text: 'Draft the trip page twice' }], timestamp: AT } }),
    entry('so-draws', 'so-user', { type: 'message', message: { role: 'assistant', api: 'anthropic-messages', provider: 'anthropic', model: 'claude-opus-5-5', content: [draw('d1', FIRST), draw('d2', SECOND)], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: 'toolUse', timestamp: AT } }),
    entry('so-r1', 'so-draws', { type: 'message', message: result('d1', 1) }),
    entry('so-r2', 'so-r1', { type: 'message', message: result('d2', 2) }),
  ].join('\n') + '\n';
}

const sessionLine = z.object({ type: z.string(), id: z.string().optional(), customType: z.string().optional(), data: z.object({ name: z.string() }).partial().optional() });
/** The surface's Pi session: the newest session file bound to its profile. */
function sessionOf(optchatHome: string, profile: string) {
  const files: string[] = [], walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n.endsWith('.jsonl')) files.push(p); } };
  walk(join(optchatHome, 'pi-sessions'));
  const bound = files.filter(f => readFileSync(f, 'utf8').split('\n').filter(Boolean).some(l => { const v = sessionLine.parse(JSON.parse(l)); return v.customType === 'optchat.profile' && v.data?.name === profile; }));
  return required(bound.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0], 'the surface session');
}

const component = z.object({ component: z.string(), text: z.unknown().optional() });
/** What one archive tool returned to the model, as the request carried it. */
export interface Tools { search?: string; zoom?: string; date?: string }
export interface Observed {
  /** Each answer page's text lines, as the owner store keeps them. */
  answers: Record<keyof typeof PAGES, string[]>;
  /** What search, zoom and date returned for each question, from the model's requests. */
  tools: Record<keyof typeof PAGES, Tools>;
  /** OptChat's archive log (its main/*.jsonl), for the demo's count of originals added. */
  archive: { i: number; kind: string; text: string; date: string }[];
}
const archived = z.object({ i: z.number(), kind: z.string(), text: z.string(), date: z.string() });

export async function run(): Promise<Observed> {
  const f = await liveFixture({ optchat: 'pinned' });
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify({ ...ANSWERS, [ASK_AGAIN]: `archive: First draft again | ${FIRST}` }));
  let ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (t, x) => { host.send(t, x); };
  const turns = () => host.deltas('primary').filter(d => d.kind === 'turn.boundary').length;
  const turn = async (text: string) => { const before = turns(); host.send('primary', text); if (!(await settled(() => turns() > before, 60000))) throw new Error(`Exo's turn on ${JSON.stringify(text)} did not end`); };
  const stop = async () => { for (const c of [host.child, ownerProcess]) { c.kill('SIGTERM'); if (c.exitCode === null && c.signalCode === null) await new Promise(r => c.once('close', r)); } };
  const restart = async () => { await stop(); ownerProcess = await owner(f); host = bridge(f); f.provider.deliver = (t, x) => { host.send(t, x); }; const again = await host.start('primary'); if (again.error) throw new Error(again.error.message); };
  const lines = async (ref: string) => ((await f.rpc.workspace({ deployment: 'main', threadId: 'primary', cursor: null })).delivery.checkpoint?.messages ?? [])
    .filter(m => m.updateComponents?.surfaceId === ref).flatMap(m => m.updateComponents?.components ?? []).map(c => component.parse(c)).flatMap(c => c.component === 'Text' && typeof c.text === 'string' ? [c.text] : []);
  // An answer is in once its page shows the date the model looked up, or the search's own words for no match.
  const ask = async (text: string, ref: string) => { await turn(text); if (!(await settled(async () => (await lines(ref)).some(l => l.startsWith('matches: ')), 60000))) throw new Error(`No answer page ${ref} for ${JSON.stringify(text)}`); };
  const textOf = (m: PiMessage) => m.role === 'system' || m.role === 'user' || m.role === 'toolResult' ? (typeof m.content === 'string' ? m.content : m.content.map(p => p.type === 'text' ? p.text : '').join('')) : '';
  /** The archive tools' results in the last request answering a question (its latest message from the person): those after it, by tool. */
  const tools = (question: string): Tools => {
    const said = (ms: readonly PiMessage[]) => ms.filter(m => m.role === 'user' && !textOf(m).startsWith(MACHINE_STATE)).map(textOf).at(-1);
    const asked = piRequests(f).map(r => r.messages).filter(ms => said(ms) === question).at(-1) ?? [];
    const after = asked.slice(asked.map(m => m.role === 'user' && textOf(m) === question).lastIndexOf(true));
    return Object.fromEntries(after.flatMap(m => m.role === 'toolResult' && ['search', 'zoom', 'date'].includes(m.toolName) ? [[m.toolName, textOf(m)]] : []));
  };
  try {
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    await turn('Hello');
    await stop();
    const session = sessionOf(f.optchatHome, f.setup.profile), leaf = required(readFileSync(session, 'utf8').split('\n').filter(Boolean).map(l => sessionLine.parse(JSON.parse(l))).at(-1)?.id, 'the session leaf');
    appendFileSync(session, sessionOnly(leaf));
    ownerProcess = await owner(f); host = bridge(f); f.provider.deliver = (t, x) => { host.send(t, x); };
    const resumed = await host.start('primary'); if (resumed.error) throw new Error(resumed.error.message);
    await ask(ASK_FIRST, PAGES.first); await ask(ASK_SECOND, PAGES.second); await ask(ASK_QUOTE, PAGES.quote);
    await restart();
    await ask(ASK_AGAIN, PAGES.again);
    const memory = join(f.optchatHome, 'profiles', f.setup.profile, 'main');
    return {
      answers: { first: await lines(PAGES.first), second: await lines(PAGES.second), quote: await lines(PAGES.quote), again: await lines(PAGES.again) },
      archive: existsSync(memory) ? readdirSync(memory).sort().flatMap(n => readFileSync(join(memory, n), 'utf8').split('\n').filter(Boolean).map(l => archived.parse(JSON.parse(l)))) : [],
      tools: { first: tools(ASK_FIRST), second: tools(ASK_SECOND), quote: tools(ASK_QUOTE), again: tools(ASK_AGAIN) },
    };
  } finally {
    for (const c of [host.child, ownerProcess]) c.kill('SIGTERM');
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    if (await settled(() => ended(host.child) && ended(ownerProcess), 15000)) { await new Promise(r => setTimeout(r, 500)); rmSync(f.root, { recursive: true, force: true }); }
    else console.error(`fixture processes still running; fixture kept at ${f.root}`);
  }
}
