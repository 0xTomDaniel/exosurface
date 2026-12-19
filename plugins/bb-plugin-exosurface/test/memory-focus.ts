// #353 (spec conversation-memory, acceptance-context-focus): several kept pages and a repeatedly edited page in view,
// then a follow-up. Exo draws three pages the person keeps, then a notes page on stage with one page asked beside it,
// edits the notes page twice, the person edits its note three times (the last note longer than the 12,000 characters the
// rest of the page state holds), then sends a follow-up. Driven through the mock BB (test/mock-bb.ts, its scripted model
// answering each message as answers.json says) to the real Pi CLI; every request the model received is read back.
// Shared by test/memory-focus.test.ts and demo/surfaces memory-focus.
import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveFixture, owner, bridge, modelRequests } from './mock-bb.ts';
import { settled } from './wait.ts';
import { z } from 'zod';
import { required } from './required.ts';
import { MACHINE_STATE } from '../legacy/surface/src/workspace-frame.ts';
import { boundPath } from '../legacy/surface/src/workspace.ts';

/** The three pages Exo draws and the person keeps: their refs and titles. */
export const KEPT = [{ ref: 'week_plan', title: 'Week plan' }, { ref: 'trip_plan', title: 'Trip plan' }, { ref: 'budget_plan', title: 'Budget plan' }];
const DRAWS = KEPT.map(k => ({ ask: `Plan the ${k.title.split(' ')[0]?.toLowerCase() ?? ''}`, answer: `page: ${k.title} | | First line of the ${k.title.toLowerCase()}` }));
/** The page in view: its ref and the page asked beside it. */
export const STAGE = 'notes', BESIDE = 'trip_plan';
const NOTES_ASK = 'Start my event notes', NOTES = '- region "Event notes" [ref=notes]:\n  - heading "Event notes" [ref=title]\n  - textbox "Notes" [ref=note] [multiline]';
/** Exo's two edits to the page in view: the line each adds. */
export const EXO_EDITS = [{ ask: 'Add the venue', answer: 'note notes: Venue: the old library | ', line: 'Venue: the old library' }, { ask: 'Add the time', answer: 'note notes: Time: seven in the evening | ', line: 'Time: seven in the evening' }];
/** What the person types in the note, in order: the last is longer than 12,000 characters. */
export const TYPED = ['Guests: twelve', 'Guests: fifteen', `Guests: twenty. ${Array.from({ length: 600 }, (_, i) => `Seat ${String(i + 1)} by the window.`).join(' ')}`];
const FOLLOW_UP = 'What is left to decide?';
/** The page in view after every edit, complete, as the snapshot format writes it (worked by hand from the edits above). */
export const CURRENT = ['- region [ref=notes]:', '  - heading "Event notes" [ref=title]', `  - textbox "Notes" [ref=note] [multiline]: ${TYPED.at(-1) ?? ''}`,
  ...EXO_EDITS.map((e, i) => `  - text [ref=t${String(i + 1)}]: ${e.line}`)].join('\n');

// A request's messages as Pi sent them (the model-request log, an edge): only the fields read here. Pi's messages carry
// more (timestamps, usage, details), so these schemas drop the rest rather than refuse it.
const part = z.object({ type: z.string(), text: z.string().optional(), name: z.string().optional(), arguments: z.unknown().optional() });
const message = z.object({ role: z.string(), content: z.union([z.string(), z.array(part)]).optional() });
type Message = z.infer<typeof message>;
const parsed = (messages: readonly unknown[]): Message[] => messages.map(m => message.parse(m));
const textOf = (m: Message) => typeof m.content === 'string' ? m.content : (m.content ?? []).map(p => p.text ?? '').join('');
/** The automatic page context of one request: each message the pages extension added, not the person's or Exo's. */
export const automatic = (messages: readonly unknown[]) => parsed(messages).filter(m => m.role === 'user' && textOf(m).startsWith(MACHINE_STATE)).map(textOf);
/** The refs of every page a text holds in full (a region line opening its children), in order. */
export const fullPages = (text: string) => [...text.matchAll(/^- region(?: "[^"\n]*")? \[ref=([\w-]+)\]:$/gm)].map(m => m[1] ?? '');
/** The update_exosurface calls Exo made, as the request carries them: Pi's native page operations. */
export const pageCalls = (messages: readonly unknown[]) => parsed(messages).flatMap(m => m.role === 'assistant' && Array.isArray(m.content) ? m.content.filter(p => p.type === 'toolCall' && p.name === 'update_exosurface') : []);

export interface Observed { requests: { messages: unknown[] }[]; followUp: number }
/** Runs the conversation above on a fresh fixture and returns every request the model received, the index of the first
 *  one the follow-up made among them, and the fixture's processes stopped and removed. */
export async function run(): Promise<Observed> {
  const f = await liveFixture(), answers: Record<string, string> = Object.fromEntries([...DRAWS, ...EXO_EDITS].map(d => [d.ask, d.answer]));
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(answers));
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (t, x) => { host.send(t, x); };
  const pages = () => f.rpc.workspace({ deployment: 'main', cursor: null });
  const turns = () => host.deltas('primary').filter(d => d.kind === 'turn.boundary').length;
  const turn = async (text: string) => { const before = turns(); host.send('primary', text); if (!(await settled(() => turns() > before, 30000))) throw new Error(`Exo's turn on ${JSON.stringify(text)} did not end`); };
  try {
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    for (const d of DRAWS) await turn(d.ask);
    for (const k of KEPT) await f.rpc.edit({ threadId: 'primary', revision: (await pages()).revision, surfaceId: k.ref, updates: [], keep: true, mutationId: randomUUID() });
    answers[NOTES_ASK] = `call: ${JSON.stringify({ baseRevision: (await pages()).revision, snapshot: NOTES, focus: STAGE, beside: [BESIDE] })}`;
    writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(answers));
    await turn(NOTES_ASK);
    for (const e of EXO_EDITS) await turn(e.ask);
    const drawn = required((await pages()).delivery.checkpoint, 'the pages').messages.flatMap(m => m.updateComponents?.components ?? []);
    const path = required(boundPath(drawn.find(n => n.component === 'TextField')?.value), 'the note binding');
    for (const value of TYPED) await f.rpc.edit({ threadId: 'primary', revision: (await pages()).revision, surfaceId: STAGE, updates: [{ path, value }], mutationId: randomUUID() });
    const followUp = modelRequests(f).length;
    await turn(FOLLOW_UP);
    return { requests: modelRequests(f), followUp };
  } finally {
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    if (await settled(() => ended(host.child) && ended(ownerProcess), 15000)) { await new Promise(r => setTimeout(r, 500)); rmSync(f.root, { recursive: true, force: true }); }
    else console.error(`fixture processes still running; fixture kept at ${f.root}`);
  }
}
