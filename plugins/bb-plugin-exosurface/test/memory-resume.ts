// #361 (spec conversation-memory: acceptance-compact-resume, -archive-original, -commit-linked): one surface on the pinned
// stock OptChat (liveFixture({ optchat: 'pinned' })) through dist/native-optchat.mts, the real Pi CLI and the scripted
// offline model (test/mock-bb.ts). Pi's compaction settings (its agent folder's settings.json) leave about 15,000 tokens of
// working context, so Pi compacts on its own; the scripted model answers Pi's summary request. The person has Exo draw a
// long page, write a toast on another page, then edit it, then read the long page back whole (over OptChat's 30,000-character
// archive cap, so the archive keeps only its head and tail); as that turn ends Pi is past its threshold and compacts. The
// person continues with a long message, then in that same session, no restart, asks for the middle of the read. The person starts a packing list and edits it,
// Exo restarts, and the person follows up and asks for the toast's first wording. Both archive
// answers come from the model's own search, zoom, date and page-version calls ("archive:" in test/mock-bb.ts).
// Shared by test/memory-resume.test.ts and demo/surfaces memory-resume.
import type { ChildProcess } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { liveFixture, owner, bridge, piRequests, type PiMessage } from './mock-bb.ts';
import { settled } from './wait.ts';
import { MACHINE_STATE } from '../legacy/surface/src/workspace-frame.ts';

/** The toast's first wording, drawn as a page-only answer, and the phrase the person later asks for. */
export const PASSAGE = 'Raise a glass to the ochre harbour and the keepers of its light';
const PASSAGE_PHRASE = 'ochre harbour';
export const CLOSING = 'And to the boats still out tonight';
/** The long page: 60 lines (a page holds at most 64 components) of about 500 characters, so its read runs past OptChat's
 *  30,000-character archive cap; the middle line holds the phrase only it has. */
export const MIDDLE = 'Middle survey line: the heron crossing at kilometre two hundred';
const FILL = ' gravel, reeds and a dry ditch along the eastern bank, then the old towpath with its mile stones,';
const SURVEY = Array.from({ length: 60 }, (_, i) => i === 30 ? MIDDLE : `Survey line ${String(i + 1)}:${FILL.repeat(5)}`);
/** The person continuing the discussion at length (about 12,500 characters). */
export const ROUTE = `Here is the rest of my route thinking. ${Array.from({ length: 200 }, (_, i) => `Leg ${String(i + 1)} follows the canal path past the lock keeper's cottage.`).join(' ')} That is all for the route.`;
export const ASK = {
  toast: 'Write the harbour toast', edit: 'Add a closing line to the toast', survey: 'Draw the long survey notes', read: 'Read the survey notes back',
  packing: 'Start a packing list', tent: 'Add the tent', follow: 'Where were we?', middle: 'Recover the middle of the survey read', quote: 'Quote the toast exactly as first written',
} as const;
const ANSWERS = {
  [ASK.toast]: `page: Harbour toast |  | ${PASSAGE}`, [ASK.edit]: `note harbour_toast: ${CLOSING} | `,
  [ASK.survey]: `page: Survey notes |  | ${SURVEY.join(' ; ')}`, [ASK.read]: 'read survey_notes@1',
  [ROUTE]: 'words: Noted the route.', [ASK.packing]: 'page: Packing list |  | Rope ; Lantern', [ASK.tent]: 'note packing_list: Tent | ', [ASK.follow]: 'words: We were packing.',
  [ASK.middle]: `archive: Survey middle | ${MIDDLE} | echo`, [ASK.quote]: `archive: Toast quote | ${PASSAGE_PHRASE} | tool`,
};
/** Pi's compaction settings for the fixture's agent folder: compact once the context passes 24,000 tokens: Exo's
 *  main route model's window, the fixture Opus's 200,000 tokens (legacy/primary/src/main-stream.ts reports the route's), less 176,000 reserved. The system prompt and
 *  tools are about 6,400, the long page draw and its read about 7,800 each: Pi's own count passes it as the read's turn
 *  ends, and Pi keeps only that turn's last reply (keepRecentTokens 1,000); after compaction the rest, the route message
 *  (about 3,100) and the middle's recovery (about 8,500) included, stays under it (about 19,000). */
const COMPACTION = { enabled: true, reserveTokens: 176000, keepRecentTokens: 1000 };

export const textOf = (m: PiMessage) => m.role === 'system' || m.role === 'user' || m.role === 'toolResult' ? (typeof m.content === 'string' ? m.content : m.content.map(p => p.type === 'text' ? p.text : '').join('')) : '';
/** The person's latest message in a request: its last user message that is not the page state. */
const said = (ms: readonly PiMessage[]) => ms.filter(m => m.role === 'user' && !textOf(m).startsWith(MACHINE_STATE)).map(textOf).at(-1);

const component = z.object({ component: z.string(), text: z.unknown().optional() });
interface ToolResult { name: string; text: string }
export interface Observed {
  /** The first request answering the follow-up after restart, as the model received it. */
  resumed: PiMessage[];
  /** The read result as the request after the read carried it: the original, whole. */
  read: string;
  /** How many requests carried the long read's result before Pi's compaction, and how many after it. */
  carriedRead: { before: number; after: number };
  /** Whether the middle was asked for in the session Pi compacted, before any restart. */
  middleBeforeRestart: boolean;
  /** What each archive question's tools returned to the model, in order, from the last request answering it. */
  tools: { middle: ToolResult[]; quote: ToolResult[] };
  /** The answer pages' text lines, as the owner store keeps them. */
  answers: { middle: string[]; quote: string[] };
}

export async function run(): Promise<Observed> {
  const f = await liveFixture({ optchat: 'pinned' });
  const agentDir = join(f.home, 'pi-config'); mkdirSync(agentDir, { recursive: true });
  writeFileSync(join(agentDir, 'settings.json'), JSON.stringify({ compaction: COMPACTION }));
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(ANSWERS));
  let ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (t, x) => { host.send(t, x); };
  /** The turn of the message sent as that request has ended: a turn's end after the bridge answered it, not the one a
   *  restarted bridge replays from the journal before it answers (test/page-changes.ts). */
  const ended = (asked: number) => { const answered = host.lines.findIndex(l => l.value.id === asked); return answered >= 0 && host.lines.slice(answered).some(l => l.delta?.deltas.some(d => d.kind === 'turn.boundary')); };
  const turn = async (text: string) => { const asked = host.send('primary', text); if (!(await settled(() => ended(asked), 60000))) throw new Error(`Exo's turn on ${JSON.stringify(text)} did not end`); };
  const stop = async () => { for (const c of [host.child, ownerProcess]) { c.kill('SIGTERM'); if (c.exitCode === null && c.signalCode === null) await new Promise(r => c.once('close', r)); } };
  const lines = async (ref: string) => ((await f.rpc.workspace({ deployment: 'main', threadId: 'primary', cursor: null })).delivery.checkpoint?.messages ?? [])
    .filter(m => m.updateComponents?.surfaceId === ref).flatMap(m => m.updateComponents?.components ?? []).map(c => component.parse(c)).flatMap(c => c.component === 'Text' && typeof c.text === 'string' ? [c.text] : []);
  /** Sends a question answered through the archive and waits for its answer page; a missing one is the caller's to judge. */
  const ask = async (text: string, ref: string) => { await turn(text); return settled(async () => (await lines(ref)).some(l => l.startsWith('date: ')), 20000); };
  /** The tool results after the question in the last request answering it, in order. */
  const tools = (question: string): ToolResult[] => {
    const asked = piRequests(f).map(r => r.messages).filter(ms => said(ms) === question).at(-1) ?? [];
    return asked.slice(asked.map(m => m.role === 'user' && textOf(m) === question).lastIndexOf(true)).flatMap(m => m.role === 'toolResult' ? [{ name: m.toolName, text: textOf(m) }] : []);
  };
  const isRead = (m: PiMessage) => m.role === 'toolResult' && m.toolName === 'read_exosurface' && textOf(m).includes(MIDDLE);
  try {
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    for (const t of [ASK.survey, ASK.toast, ASK.edit, ASK.read, ROUTE]) await turn(t);
    await ask(ASK.middle, 'survey_middle');
    for (const t of [ASK.packing, ASK.tent]) await turn(t);
    const beforeRestart = piRequests(f).length;
    await stop();
    ownerProcess = await owner(f); host = bridge(f); f.provider.deliver = (t, x) => { host.send(t, x); };
    const resumed = await host.start('primary'); if (resumed.error) throw new Error(resumed.error.message);
    await turn(ASK.follow);
    if (!(await ask(ASK.quote, 'toast_quote'))) throw new Error('No answer page toast_quote');
    const requests = piRequests(f).map(r => r.messages);
    const read = requests.flatMap(ms => ms.filter(isRead)).map(textOf)[0];
    if (read === undefined) throw new Error('No request carried the long read');
    const compacted = requests.findIndex(ms => ms.some(m => m.role === 'user' && textOf(m).startsWith('The conversation history before this point was compacted')));
    if (compacted < 0) throw new Error('Pi never compacted');
    return {
      resumed: requests.slice(beforeRestart).find(ms => said(ms) === ASK.follow) ?? [],
      read,
      carriedRead: { before: requests.slice(0, compacted).filter(ms => ms.some(isRead)).length, after: requests.slice(compacted).filter(ms => ms.some(isRead)).length },
      middleBeforeRestart: requests.slice(0, beforeRestart).some(ms => said(ms) === ASK.middle) && !requests.slice(beforeRestart).some(ms => said(ms) === ASK.middle),
      tools: { middle: tools(ASK.middle), quote: tools(ASK.quote) },
      answers: { middle: await lines('survey_middle'), quote: await lines('toast_quote') },
    };
  } finally {
    for (const c of [host.child, ownerProcess]) c.kill('SIGTERM');
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    if (await settled(() => ended(host.child) && ended(ownerProcess), 15000)) { await new Promise(r => setTimeout(r, 500)); rmSync(f.root, { recursive: true, force: true }); }
    else console.error(`fixture processes still running; fixture kept at ${f.root}`);
  }
}
