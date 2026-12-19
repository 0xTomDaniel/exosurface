// #359 (spec pages-and-activity, acceptance-activity-commit): a page-only reply followed by several edits. The person asks
// for a soup recipe; Exo answers only with a page (no words). Exo then edits that page three times: it changes the
// simmering time, removes the salt line and adds a serving line. The person opens the original reply from the surface's
// activity: the card the bridge (host.ts) put in the conversation for that reply, rendered as BB renders it (the app's
// exo-surface message directive), next to the rendered surface panel. Driven through the mock BB (test/mock-bb.ts, its
// scripted model answering each message as answers.json says) to the real Pi CLI. Shared by test/activity-original.test.ts
// and demo/surfaces activity-original.
import type { ChildProcess } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkDirective from 'remark-directive';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { renderedApp } from './app-render.ts';
import { settled, waiter } from './wait.ts';
import { required } from './required.ts';

/** The page-only reply: what the person asked and the page's title, ref and paragraphs as Exo drew them. */
const ASK = 'How do I make the soup?';
export const TITLE = 'Soup recipe';
const REF = 'soup_recipe';
export const ORIGINAL = ['Simmer for 20 minutes.', 'Salt to taste.'];
/** Exo's later edits to that page: what the person asked, the edit, and the text each leaves on the page. */
const EDITS = [
  { ask: 'Make it simmer longer', edit: { page: REF, ref: 'line0', op: 'replace', lines: '- text [ref=line0]: Simmer for 40 minutes.' } },
  { ask: 'Drop the salt', edit: { page: REF, ref: 'line1', op: 'remove' } },
  { ask: 'How do I serve it?', edit: { page: REF, ref: REF, op: 'insertInto', lines: '- text [ref=line2]: Serve with bread.' } },
];
/** Text only the later edits put on the page. */
export const EDITED = ['Simmer for 40 minutes.', 'Serve with bread.'];

// A surface card as the bridge writes it into the conversation (host.ts), a generic directive BB renders through the app's
// exo-surface message directive: an external record. Each message is parsed as Markdown with directives (remark-parse,
// remark-directive), and every exo-surface leaf directive's complete attributes are validated, or the message refused.
const cardAttributes = z.strictObject({ surface: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/), revision: z.string().regex(/^\d+$/), action: z.enum(['drew', 'edited']) });
type Card = z.infer<typeof cardAttributes> & { source: string };
const markdown = unified().use(remarkParse).use(remarkDirective);
type Root = ReturnType<typeof markdown.parse>;
type Node = Root | Root['children'][number];
/** One bridge message, parsed and validated once: its cards, and the text left without them. */
interface Said { text: string; cards: Card[]; words: string }
const read = (text: string): Said => {
  const walk = (node: Node): Card[] => node.type === 'leafDirective' && node.name === 'exo-surface'
    ? [{ ...cardAttributes.parse(node.attributes ?? {}), source: text.slice(node.position?.start.offset, node.position?.end.offset) }]
    : 'children' in node ? node.children.flatMap(walk) : [];
  const cards = walk(markdown.parse(text));
  return { text, cards, words: cards.reduce((rest, c) => rest.replace(c.source, ''), text).trim() };
};

export interface Observed {
  /** Each message the bridge put in the conversation for the reply to ASK, in order. */
  reply: string[];
  /** The surface cards among them, as parsed. */
  replyCards: Card[];
  /** Of those messages, Exo's words: each message's text without its cards, unless empty or the bridge's mark of a tool
   *  request (host.ts). */
  words: string[];
  /** Every surface card in the conversation, in order. */
  cards: Card[];
  /** The page in view as Exo last left it (the surface panel's page, before opening the card). */
  latest: string;
  /** After opening the reply's card: the status line shown, the page's headings and its text. */
  status: string; headings: string[]; text: string;
}

/** Runs the conversation above on a fresh fixture, opens the reply's card and returns what the person saw; the fixture's
 *  processes stopped and removed. */
export async function run(): Promise<Observed> {
  const f = await liveFixture(), answers: Record<string, string> = { [ASK]: `page: ${TITLE} |  | ${ORIGINAL.join(' ; ')}` };
  const script = () => { writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(answers)); };
  script();
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (t, x) => { host.send(t, x); };
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'the surface panel'), { subPath: '' }, { rpc: f.rpc });
  let opened: { container: HTMLElement; unmount: () => void } | null = null;
  const main = () => required(view.container.querySelector('main'), 'the main region');
  const page = () => main().querySelector<HTMLElement>(`section[data-surface="${REF}"]`);
  const until = waiter(() => `main ${JSON.stringify(view.container.querySelector('main')?.textContent ?? null)}`);
  // Every message the bridge closed, each read once as it arrives (read above); later calls read only the new ones.
  const records: Said[] = [];
  const said = () => { const all = host.deltas('primary').filter(d => d.kind === 'item.textClose'); for (const d of all.slice(records.length)) records.push(read(d.text ?? '')); return records; };
  const turns = () => host.deltas('primary').filter(d => d.kind === 'turn.boundary').length;
  const turn = async (text: string) => { const before = turns(); host.send('primary', text); if (!(await settled(() => turns() > before, 30000))) throw new Error(`Exo's turn on ${JSON.stringify(text)} did not end`); };
  try {
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    const before = said().length;
    await turn(ASK);
    const reply = said().slice(before), replyCards = reply.flatMap(r => r.cards);
    for (const e of EDITS) {
      answers[e.ask] = `call: ${JSON.stringify({ baseRevision: (await f.rpc.workspace({ deployment: 'main', cursor: null })).revision, edits: [e.edit] })}`;
      script();
      await turn(e.ask);
    }
    await until('the page as Exo last left it', () => EDITED.every(t => page()?.textContent.includes(t) ?? false));
    const latest = required(page(), 'the page in view').textContent;
    const cards = said().flatMap(r => r.cards);
    // The person opens the reply's card: the first card the reply to ASK put in the conversation.
    const original = required(replyCards[0], `a card in the reply ${JSON.stringify(reply.map(r => r.text))}`);
    const directive = required(app.messageDirectives.find(d => d.id === 'exo-surface'), 'the exo-surface directive');
    const { source, ...attributes } = original;
    opened = kit.renderSlot(directive, { attributes, source, message: { id: 'reply', threadId: 'primary', turnId: null, projectId: null }, openWorkspaceFile: null }, { rpc: f.rpc });
    const button = () => opened?.container.querySelector('button');
    await until('the reply\'s card, titled by its page', () => button()?.getAttribute('aria-label') === `Open page ${TITLE}`);
    fireEvent.click(required(button(), 'the reply\'s card'));
    const status = () => [...main().querySelectorAll('[role="status"]')].map(s => s.textContent).find(t => t.startsWith('Earlier version')) ?? '';
    await until('the reply\'s page, marked', () => !!status() && !!page()?.textContent.trim());
    const shown = required(page(), 'the reply\'s page');
    return { reply: reply.map(r => r.text), replyCards, words: reply.map(r => r.words).filter(w => w !== '' && w !== '[Tool request]'), cards, latest, status: status(), headings: [...shown.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(h => h.textContent.trim()), text: shown.textContent };
  } finally {
    opened?.unmount(); view.unmount(); close();
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    if (await settled(() => ended(host.child) && ended(ownerProcess), 15000)) { await new Promise(r => setTimeout(r, 500)); rmSync(f.root, { recursive: true, force: true }); }
    else console.error(`fixture processes still running; fixture kept at ${f.root}`);
  }
}
