// #405: a page fills in while Exo writes it. The person asks on the rendered surface (the BB plugin's panel on its real
// RPCs, the owner and the real Pi CLI; BB, OptChat and the model are fake, test/mock-bb.ts); the scripted model writes its
// page call in three parts and is held after each until the surface shows it, so the first lines are read off the screen
// while the rest is not written yet. Exits 0 only when each part showed its lines and no more, then the finished page.
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { bridge, liveFixture, owner, partsTurn } from '../test/mock-bb.ts';
import { renderedApp } from '../test/app-render.ts';
import { required } from '../test/required.ts';
import { settled, waiter } from '../test/wait.ts';

const ASK = 'What do I pack for the trip?', LINES = ['Tent and pegs', 'Warm sleeping bags', 'Food for two days'];
// The call as the model writes it: each part ends one line, and starts the next.
const PARTS = ['{"baseRevision":0,"snapshot":"- region \\"Packing list\\" [ref=packing]:\\n  - heading \\"Packing list\\" [level=1]\\n  - text: Tent and pegs\\n  - text: Warm sl', 'eeping bags\\n  - text: Food for', ' two days\\n"}'];

export async function drawing() {
  const f = await liveFixture();
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify({ [ASK]: `parts: ${JSON.stringify({ parts: PARTS })}` }));
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'the surface panel'), { subPath: '' }, { rpc: f.rpc });
  const page = () => view.container.querySelector('.exo-stage [data-surface]')?.textContent ?? '', shown = () => LINES.filter(l => page().includes(l));
  const status = () => view.container.querySelector('.exo-status')?.textContent ?? '';
  const input = () => view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea');
  const until = waiter(() => `on the surface ${JSON.stringify(page())}; status ${JSON.stringify(status())}`);
  const kept = async () => (await f.rpc.workspace({ deployment: 'main', cursor: null })).revision;
  const checks: boolean[] = [];
  const tell = (when: string, good: boolean) => { console.log(`${when}: on the surface ${JSON.stringify(shown())}; status ${JSON.stringify(status())}; ${good ? 'ok' : 'FAILED'}`); checks.push(good); };
  try {
    await until('the input', () => input()?.disabled === false);
    await partsTurn(f, () => {
      fireEvent.change(required(input(), 'the input'), { target: { value: ASK } }); fireEvent.click(view.getByRole('button', { name: 'Send' }));
      console.log(`sent ${JSON.stringify(ASK)}`);
    }, PARTS.length, async part => {
      await until(`line ${String(part)} on the surface`, () => shown().length >= part);
      tell(`Exo has written part ${String(part)} of ${String(PARTS.length)}`, shown().join() === LINES.slice(0, part).join() && status().startsWith('Exo is drawing a page') && await kept() === 0);
    });
    await until('the finished page', async () => await kept() === 1 && status() === '' && shown().length === LINES.length);
    tell('Exo has finished the page', true);
    const ok = checks.every(Boolean);
    console.log(ok ? 'drawing: ok' : 'drawing: FAILED');
    if (!ok) throw new Error('drawing failed');
  } finally {
    view.unmount(); close();
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess), 15000)) { await new Promise(r => setTimeout(r, 1000)); rmSync(f.root, { recursive: true, force: true }); }
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}
