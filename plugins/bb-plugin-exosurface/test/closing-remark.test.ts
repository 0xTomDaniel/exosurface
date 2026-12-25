// #350 (spec pages-and-activity E11, E8; #315 option A): a turn that changed a page and would end with words goes back to
// Exo once to end with no words or keep only what the page cannot show; any words left show once as Exo's remark under the
// page title. The panel (app.tsx) through the SDK's app test runtime, sends through the mock BB to host.ts, the release
// owner and the real Pi CLI, whose pages extension carries out on agent_before_settle what turn-rules.ts decides (its rules:
// test/turn-rules.test.ts). Fake: BB's host, OptChat, the model.
import { required } from './required.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { waiter } from './wait.ts';
import { renderedApp } from './app-render.ts';

const f = await liveFixture();
const week = 'What does the week look like?', saturday = 'Is Saturday free?', rain = 'And if it rains on Saturday?';
const repeated = 'Saturday is free: nothing is booked.', kept = 'I can move the picnic indoors if you want.';
// The scripted model (test/mock-bb.ts "page:"): a page with no words; a page plus words repeating it, corrected to none
// when sent back; a page plus words it keeps when sent back.
writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify({
  [week]: 'page: Week plan |  | Monday: dentist at 9',
  [saturday]: `page: Saturday | ${repeated} | Saturday is free: nothing is booked. | `,
  [rain]: `page: Rainy Saturday | ${kept} | Picnic moves to Sunday if it rains`,
}));
const ownerProcess = await owner(f), host = bridge(f);
f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
const start = await host.start('primary');
assert.equal(start.error, undefined, JSON.stringify(start));
const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'the surface panel'), { subPath: '' }, { rpc: f.rpc });
after(async () => {
  view.unmount(); close();
  for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
  await new Promise(r => setTimeout(r, 1000));
  rmSync(f.root, { recursive: true, force: true });
});

const main = () => required(view.container.querySelector('main'), 'the surface view');
const input = () => view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea');
const page = () => main().querySelector<HTMLElement>('.exo-stage [data-surface]');
const remark = () => main().querySelector<HTMLElement>('[data-exo-remark]');
const said = () => main().querySelector('section[aria-label="Exo"] [data-exo-said]')?.textContent ?? '';
const working = () => !!main().querySelector('section[aria-label="Exo"] [role="status"]');
const until = waiter(() => `page ${JSON.stringify(page()?.textContent)}; remark ${JSON.stringify(remark()?.textContent)}`);
// The person's message, sent from the panel, and Exo's finished turn on the page titled `title`.
async function send(text: string, title: string) {
  await until('the input', () => !!input() && !required(input(), 'the input').disabled && !working());
  fireEvent.change(required(input(), 'the input'), { target: { value: text } });
  fireEvent.click(view.getByRole('button', { name: 'Send' }));
  await until(`Exo's finished turn on ${JSON.stringify(text)}`, async () => { const b = await f.rpc.exo_block({ threadId: 'primary' }); return said() === text && !b.working && !working() && page()?.getAttribute('aria-label') === title; });
}
// Pi's journal after the person's message `text`: Exo's endings (its final words, '' for none) and the pages extension's
// send-backs of a changed page's words. Each line is parsed as the fields read here; other fields are dropped.
const part = z.object({ type: z.string(), text: z.string().optional() });
const entry = z.object({
  type: z.string(), customType: z.string().optional(),
  message: z.object({ role: z.string(), stopReason: z.string().optional(), content: z.union([z.string(), z.array(part)]).optional() }).optional(),
});
const journal = (text: string) => {
  const file = required(f.piRuns().find(r => r.profile === f.setup.profile), 'the primary Pi run').sessionFile;
  const entries = readFileSync(file, 'utf8').trim().split('\n').map(l => entry.parse(JSON.parse(l)));
  const from = entries.map(e => e.type === 'message' && e.message?.role === 'user' && JSON.stringify(e.message.content).includes(text)).lastIndexOf(true);
  const rest = entries.slice(from + 1);
  const words = (c: z.infer<typeof part>[] | string | undefined) => typeof c === 'string' ? c : (c ?? []).flatMap(p => p.type === 'text' ? [p.text ?? ''] : []).join('');
  return {
    returned: rest.filter(e => e.customType === 'exosurface-remark-returned').length,
    endings: rest.flatMap(e => e.type === 'message' && e.message?.role === 'assistant' && e.message.stopReason !== 'toolUse' ? [words(e.message.content)] : []),
  };
};
const count = (needle: string) => main().textContent.split(needle).length - 1;

void test('pages-and-activity#acceptance-closing-remark: a page change whose closing words repeat it shows the answer once, with no copy under the title', async () => {
  await send(week, 'Week plan');
  // A silent page change needs no second look.
  assert.deepEqual(journal(week), { returned: 0, endings: [''] });
  await send(saturday, 'Saturday');
  await until('the answer on the page', () => page()?.textContent.includes(repeated) ?? false);
  // Sent back once; Exo ended with no words, and the first ending's words never show.
  assert.deepEqual(journal(saturday), { returned: 1, endings: [repeated, ''] });
  assert.equal(remark(), null, 'no remark under the title');
  assert.equal(count(repeated), 1, 'the answer shows once, on the page');
});

void test('pages-and-activity#acceptance-closing-remark: words Exo keeps after the one send-back show once under the page title, with no second send-back', async () => {
  await send(rain, 'Rainy Saturday');
  await until('the remark', () => remark()?.textContent.trim() === kept);
  assert.deepEqual(journal(rain), { returned: 1, endings: [kept, kept] });
  const heading = required(required(page(), 'the page in view').querySelector('h1'), 'the page title');
  assert.ok(heading.compareDocumentPosition(required(remark(), 'the remark')) & 4 /* DOCUMENT_POSITION_FOLLOWING */, 'the remark is under the title');
  assert.equal(count(kept), 1, 'the kept words show once');
});
