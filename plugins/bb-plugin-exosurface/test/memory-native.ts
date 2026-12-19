// #358 (spec conversation-memory: acceptance-native-history, -index-scope, -trunk-shared, -local-reasoning): two
// surfaces on the pinned stock OptChat (liveFixture({ optchat: 'pinned' })) loaded through dist/native-optchat.mts, the
// real Pi CLI and the scripted offline model (test/mock-bb.ts). On Home the person sends a long request Exo answers only
// on a page, asks for an edit, then makes a proposal, corrects it, agrees an exception and rejects an alternative with its
// reason, and asks for a recommendation repeating none of them. Home's "decide" answer is drawn by rule from the person's
// messages its request carried (the last proposal or correction decides, earlier ones are superseded, the exception
// applies, the rejection keeps its reason), so a missing or misordered message changes the rendered answer. On a second
// surface (top level: the product has no nested surfaces; child-reads-parent is follow-up #363) the person states another
// plan, then asks to continue it; its "recall" answer lists the earlier messages its request carried that name the topic.
// Shared by test/memory-native.test.ts and demo/surfaces memory-native.
import type { ChildProcess } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { liveFixture, owner, bridge, modelRequests, piRequests, type PiMessage } from './mock-bb.ts';
import { settled } from './wait.ts';
import { required } from './required.ts';

/** The long request: over 9,000 characters, answered only on a page. */
export const LONG = `Plan the garden beds. ${Array.from({ length: 300 }, (_, i) => `Bed ${String(i + 1)} gets compost.`).join(' ')} End of the garden request.`;
export const EDIT = 'Add the shed';
const LONG_ANSWER = 'page: Garden plan |  | Beds: compost first ; Path: gravel', EDIT_ANSWER = 'note garden_plan: Shed: north corner | ';
/** The parent's discussion, in order: proposal, correction, agreed exception, rejected alternative with its reason. */
export const PARENT = [
  'Proposal: build the deck from oak',
  'Correction: not oak, build the deck from larch',
  'Agreed exception: the pond may stay in shade',
  'Rejected alternative: moving the pond, because the old roots block the dig',
];
export const RECOMMEND = 'What do you recommend for the deck and the pond now?';
/** The second surface's own plan and constraint, and its follow-up. */
export const CHILD = ['Child plan: paint the fence blue', 'Constraint for the fence: no ladders'];
const CONTINUE = 'Continue my plan';
/** Words the scripted answers look for: Home's ("decide", test/mock-bb.ts) and the second surface's ("recall"). */
const PARENT_TOPICS = 'deck,pond', CHILD_TOPICS = 'fence';

const textOf = (content: string | readonly { type: string; text?: string }[]) => typeof content === 'string' ? content : content.map(p => p.type === 'text' ? p.text ?? '' : '').join('');
/** The conversation a request carried, in order: each user text, Exo's words and Exo's page operations (as JSON). */
export const conversation = (messages: readonly PiMessage[]) => messages.flatMap(m =>
  m.role === 'user' ? [`user: ${textOf(m.content)}`] : m.role === 'assistant'
    ? m.content.flatMap(p => p.type === 'text' && p.text ? [`exo: ${p.text}`] : p.type === 'toolCall' ? [`${p.name}: ${JSON.stringify(p.arguments)}`] : []) : []);
/** A request's turns in order, typed: the person's text, Exo's words, or one tool call Exo made with its arguments. */
export type Turn = { kind: 'user' | 'exo'; text: string } | { kind: 'call'; name: string; arguments: Readonly<Record<string, unknown>> };
export const turns = (messages: readonly PiMessage[]): Turn[] => messages.flatMap((m): Turn[] =>
  m.role === 'user' ? [{ kind: 'user', text: textOf(m.content) }] : m.role === 'assistant'
    ? m.content.flatMap((p): Turn[] => p.type === 'text' ? [{ kind: 'exo', text: p.text }] : p.type === 'toolCall' ? [{ kind: 'call', name: p.name, arguments: p.arguments }] : []) : []);

/** The page each recall answer drew, as the owner store keeps it: its text lines, in order. */
const component = z.object({ component: z.string(), text: z.unknown().optional() });
const lines = (checkpoint: { messages: readonly { updateComponents?: { surfaceId?: string; components?: readonly unknown[] } }[] }, surface: string) =>
  checkpoint.messages.filter(m => m.updateComponents?.surfaceId === surface).flatMap(m => m.updateComponents?.components ?? [])
    .map(c => component.parse(c)).flatMap(c => c.component === 'Text' && typeof c.text === 'string' ? [c.text] : []);

export interface Observed {
  /** Every request each surface's model received, and the first one each follow-up made. */
  home: { requests: { messages: PiMessage[] }[]; followUp: number }; child: { requests: { messages: PiMessage[] }[]; followUp: number };
  /** The rendered answer pages: their text lines. */
  recommended: string[]; continued: string[];
  /** What OptChat archived on Home (its memory journal) and what its compactor was asked, independently of the turns. */
  archived: string; compactorRequests: number;
}

/** Runs both conversations above on a fresh fixture and returns what each model request carried and what was rendered;
 *  the fixture's processes are stopped and removed. */
export async function run(): Promise<Observed> {
  const f = await liveFixture({ optchat: 'pinned' });
  const answers: Record<string, string> = { [LONG]: LONG_ANSWER, [EDIT]: EDIT_ANSWER, [RECOMMEND]: `decide: Recommendation | ${PARENT_TOPICS}`, [CONTINUE]: `recall: Fence plan | ${CHILD_TOPICS}`,
    ...Object.fromEntries([...PARENT, ...CHILD].map(t => [t, `words: Noted: ${t.split(':')[0] ?? ''}.`])) };
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(answers));
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (t, x) => { host.send(t, x); };
  const turns = (thread: string) => host.deltas(thread).filter(d => d.kind === 'turn.boundary').length;
  const turn = async (thread: string, text: string) => { const before = turns(thread); host.send(thread, text); if (!(await settled(() => turns(thread) > before, 60000))) throw new Error(`Exo's turn on ${JSON.stringify(text.slice(0, 60))} did not end`); };
  const requestsOf = (profile: string) => piRequests(f).filter(r => r.profile === profile);
  const checkpoint = async (threadId: string) => required((await f.rpc.workspace({ deployment: 'main', threadId, cursor: null })).delivery.checkpoint, 'the pages');
  try {
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    const child = (await f.rpc.thread_new(null)).threadId, spawn = required(f.spawns.at(-1), 'the child spawn');
    const started = await host.start(child, [{ type: 'text', text: spawn.prompt }]); if (started.error) throw new Error(started.error.message);
    for (const t of [LONG, EDIT, ...PARENT]) await turn('primary', t);
    for (const t of CHILD) await turn(child, t);
    const homeProfile = required(modelRequests(f).find(r => r.profile === f.setup.profile), 'a Home request').profile;
    const childProfile = required(modelRequests(f).find(r => r.profile !== homeProfile), 'a child request').profile;
    const homeFollow = requestsOf(homeProfile).length; await turn('primary', RECOMMEND);
    const childFollow = requestsOf(childProfile).length; await turn(child, CONTINUE);
    const memory = join(f.optchatHome, 'profiles', homeProfile, 'main');
    const compactor = join(f.optchatHome, 'compactor-requests.jsonl');
    return {
      home: { requests: requestsOf(homeProfile), followUp: homeFollow }, child: { requests: requestsOf(childProfile), followUp: childFollow },
      recommended: lines(await checkpoint('primary'), 'recommendation'), continued: lines(await checkpoint(child), 'fence_plan'),
      archived: existsSync(memory) ? readdirSync(memory).map(n => readFileSync(join(memory, n), 'utf8')).join('') : '',
      compactorRequests: existsSync(compactor) ? readFileSync(compactor, 'utf8').split('\n').length - 1 : 0,
    };
  } finally {
    for (const c of [host.child, ownerProcess]) c.kill('SIGTERM');
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    if (await settled(() => ended(host.child) && ended(ownerProcess), 15000)) { await new Promise(r => setTimeout(r, 500)); rmSync(f.root, { recursive: true, force: true }); }
    else console.error(`fixture processes still running; fixture kept at ${f.root}`);
  }
}
