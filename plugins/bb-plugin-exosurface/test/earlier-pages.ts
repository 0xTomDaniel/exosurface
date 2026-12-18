// #341 (spec page-messages, acceptance-earlier-page-opens, acceptance-earlier-version-opens, acceptance-stored-untouched):
// page versions stored in A2UI v0.9.1, as the code before A2UI 1.0 (gh234 0f42db4) stored them. Recorded once from that
// code on the mock BB (test/mock-bb.ts, its scripted model answering each ASK with one update_exosurface call):
// - earlier-pages/session.jsonl: the conversation's Pi journal entries from the first ASK on. Exo drew the "Lisbon trip"
//   page (heading, paragraph, note, table and a filled-in text field), then the "Packing plan" page, then changed it twice;
//   every stored page message is v0.9.1.
//   Then, on the clone deployment where the raw A2UI page tool apply_workspace was active, the "Guest" page: a v0.9.1
//   heading (Text variant h2) whose text is bound to its "Guest name" field (recorded by running that code's
//   apply_workspace on the replayed conversation).
// - earlier-pages/current-pages.v<n>.json: the owner page store's file after each of the same four changes.
// Shared by test/earlier-pages.test.ts, test/page-messages.test.ts and demo/earlier-pages.ts.
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const DIR = join(import.meta.dirname, 'earlier-pages');
export const JOURNAL = readFileSync(join(DIR, 'session.jsonl'), 'utf8');
/** The owner page store's stored file at each of its four versions, as the v0.9.1 code wrote them. */
export const STORED_PAGES = [1, 2, 3, 4].map(n => ({ revision: n, text: readFileSync(join(DIR, `current-pages.v${String(n)}.json`), 'utf8') }));

/** The earlier page, as stored. */
export const TRIP = { surface: 'trip', title: 'Lisbon trip', heading: 'Lisbon trip', paragraph: 'We fly out on Friday morning.', bold: ['Friday'], note: 'Bring the plug adapter.',
  cells: ['Item', 'Cost', 'Hotel', '420 EUR', 'Food', '180 EUR'], field: { label: 'Traveller', value: 'Ada Lovelace' } };
/** The page whose heading follows its field, as stored: heading text bound to /who, the field filled. */
export const GUEST = { surface: 'guest', field: 'Guest name', value: 'Grace Hopper', level: 'h2' };
/** The page Exo changed twice: drawn at revision 2 (Tuesday), changed at 3 (Wednesday) and 4 (Thursday). */
export const PACKING = { surface: 'packing', title: 'Packing plan', earlier: { revision: 3, day: 'Wednesday' }, others: ['Tuesday', 'Thursday'] };

const entry = z.looseObject({ id: z.string(), parentId: z.string().nullable() });
/** The fixture's Pi session file before Exo starts: the one session its first-run made. */
function sessionFile(optchatHome: string) {
  const dir = join(optchatHome, 'pi-sessions'), files = readdirSync(dir).filter(n => n.endsWith('.jsonl'));
  if (files.length !== 1) throw new Error(`Expected one Pi session, found ${JSON.stringify(files)}`);
  return join(dir, files[0] ?? '');
}
/** Continues the fixture's session with the recorded conversation, its entries as stored; only the first one's parent is
 *  the session's last entry, so the conversation follows on from its first-run. Returns the session file. */
export function seed(optchatHome: string) {
  const file = sessionFile(optchatHome), last = entry.parse(JSON.parse(readFileSync(file, 'utf8').trim().split('\n').at(-1) ?? '')).id;
  const [first = '', ...rest] = JOURNAL.trim().split('\n');
  appendFileSync(file, [JSON.stringify({ ...entry.parse(JSON.parse(first)), parentId: last }), ...rest].join('\n') + '\n');
  return file;
}
/** The stored page messages of every version the journal holds, as stored (their raw JSON lines). */
export const storedLines = (journal: string) => journal.split('\n').filter(l => /"toolName":"(update_exosurface|apply_workspace)"/.test(l) && l.includes('"delta"'));
