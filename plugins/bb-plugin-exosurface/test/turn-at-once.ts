// #416: what the person sees from a send or a press until its turn ends, on the real path: the rendered Exo tab (test/app-render.ts),
// server.ts, the page streams, host.ts and the release owner on the real Pi CLI (test/mock-bb.ts). Fake: BB, OptChat, the model.
// The bridge's first attach to the owner can be held: a relay in front of the owner's socket passes that one line on late.
// Shared by test/turn-at-once.test.ts and demo/surfaces turn-at-once.
import { mkdirSync, renameSync, rmSync } from 'node:fs';
import { createConnection, createServer, type Socket } from 'node:net';
import { join } from 'node:path';
import { z } from 'zod';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { exoReply, inOrder, renderedApp } from './app-render.ts';
import { settled, waiter } from './wait.ts';
import { required } from './required.ts';

const request = z.object({ type: z.string() });

/** Stands in front of the owner's socket. After `hold(ms)`, the next attach is passed on `ms` late; all else at once. */
async function attachRelay(home: string) {
  const path = join(home, 'owner', 'rpc.sock'), real = join(home, 'owner', 'real.sock'), sockets = new Set<Socket>();
  let holding = 0, held = 0;
  renameSync(path, real);
  const relay = createServer(client => {
    const up = createConnection(real); let buffer = '', passed = Promise.resolve();
    for (const [s, other] of [[client, up], [up, client]] as const) { sockets.add(s); s.on('error', () => { other.destroy(); }); s.on('close', () => { sockets.delete(s); other.destroy(); }); }
    up.pipe(client); client.setEncoding('utf8');
    client.on('data', chunk => {
      buffer += chunk.toString();
      for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
        const line = buffer.slice(0, at + 1); buffer = buffer.slice(at + 1);
        const ms = request.safeParse(JSON.parse(line)).data?.type === 'attach' ? holding : 0;
        if (ms) { holding = 0; held++; }
        passed = passed.then(async () => { if (ms) await new Promise(r => setTimeout(r, ms)); up.write(line); });
      }
    });
    client.on('end', () => { void passed.then(() => up.end()); });
  });
  await new Promise<void>(r => { relay.listen(path, r); });
  return { hold(ms: number) { holding = ms; }, get held() { return held; }, close() { for (const s of sockets) s.destroy(); relay.close(); } };
}

/** The screen at one moment, in the words the person reads. */
export interface Sample { said: string; line: string | null; words: string; status: string; busy: boolean; page: 'live' | 'inert'; strip: 'live' | 'inert' }
export interface Seen extends Sample { at: number }
/** What the person did, and what only Exo's answer to it says. */
export interface Act { said: string; answer: string }
/** Exo at work on `act`, as every part of the screen shows it. */
const working = (s: Sample, act: Act) => s.said === act.said && !!s.line && s.words === '' && s.busy && s.status === 'Exo is updating a page…' && s.page === 'inert' && s.strip === 'inert';
/** Exo done with `act`. */
const done = (s: Sample, act: Act) => s.said === act.said && s.line === null && s.words.includes(act.answer) && !s.busy && s.page === 'live' && s.strip === 'live';
const brief = (s: Sample) => `${JSON.stringify(s.said)} ${s.line === null ? 'no working line' : JSON.stringify(s.line)}, words ${JSON.stringify(s.words.slice(0, 80))}, status ${JSON.stringify(s.status)}, page ${s.page}, strip ${s.strip}`;
/** What is wrong with the screens seen from a click to the turn's end; none when, once the act shows, it shows as working until it is
 *  done. Before it shows, the earlier screen may stay for as long as the host takes to accept (`accepted`, ms from the click), with
 *  the page inert if the act was a press. */
export function faults(seen: Seen[], act: Act & { press: boolean; accepted: number }): string[] {
  const at = (s: Seen) => `at ${String(s.at)} ms: ${brief(s)}`, first = seen.findIndex(s => working(s, act)), end = seen.findIndex((s, i) => i > first && done(s, act));
  if (first < 0) return ['never shown as working', ...seen.map(at)];
  const early = seen.slice(0, first), out: string[] = [];
  // The act shows with the host's acceptance, give or take the screen's own drawing.
  if (required(seen[first], 'the first working screen').at > act.accepted + 200) out.push(`accepted at ${String(act.accepted)} ms, shown only later: ${at(required(seen[first], 'the first working screen'))}`);
  if (act.press) out.push(...early.filter(s => s.page === 'live').map(s => `a live page before the turn ended ${at(s)}`));
  if (end < 0) out.push('the turn never ended on screen');
  // At its end the block's new words may take a moment to draw: a done screen without them, never with the earlier ones.
  const undrawn = (s: Seen) => done({ ...s, words: s.words || act.answer }, act);
  out.push(...seen.slice(first, end < 0 ? undefined : end).filter((s, i, all) => !working(s, act) && !(undrawn(s) && all.slice(i).every(undrawn))).map(s => `not shown as working ${at(s)}`));
  if (end >= 0) out.push(...seen.slice(end).filter(s => !done(s, act)).map(s => `changed after the end ${at(s)}`));
  return out;
}
/** The screens seen, one line for each change. */
export const story = (seen: Seen[]) => seen.map(s => `${String(s.at).padStart(5)} ms  ${brief(s)}`);

/** The Exo tab on a drawn page "Week plan" (Who, Book), beside an earlier page, Exo idle after a turn of words. */
export async function drawnSurface() {
  const f = await liveFixture(), ownerProcess = await owner(f), relay = await attachRelay(f.home);
  let host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const started = await host.start('primary'); if (started.error) throw new Error(started.error.message);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'the surface panel'), { subPath: '' }, { rpc: f.rpc });
  const emit = inOrder(view); f.realtime.deliver = (channel, payload) => { void emit(channel, payload); };
  const stopStreams = f.streams();
  const one = (selector: string) => view.container.querySelector<HTMLElement>(selector);
  const box = () => view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea');
  const input = () => required(box(), 'the input');
  const book = () => [...view.container.querySelectorAll<HTMLElement>('.exo-stage [data-surface] button')].find(b => b.textContent.trim() === 'Book');
  const sample = (): Sample => {
    const line = one('section[aria-label="Exo"] [data-exo-reply] [role="status"]')?.textContent ?? null, inert = (el: Element | null | undefined) => el && !el.closest('[inert]') ? 'live' as const : 'inert' as const;
    return { said: one('section[aria-label="Exo"] [data-exo-said]')?.textContent ?? '', line, words: line === null ? exoReply(view.container)?.textContent ?? '' : '',
      status: one('p.exo-status')?.textContent ?? '', busy: one('p.exo-status')?.getAttribute('data-busy') === 'true', page: inert(book()), strip: inert(one('nav[aria-label="Earlier in this conversation"]')) };
  };
  const until = waiter(() => brief(sample()));
  const send = (text: string) => { fireEvent.change(input(), { target: { value: text } }); fireEvent.click(view.getByRole('button', { name: 'Send' })); };
  const finished = async (text: string) => { await until(`Exo's finished turn on ${JSON.stringify(text)}`, () => { const s = sample(); return s.said === text && s.line === null && !!s.words && !s.busy; }); };
  const stop = async () => { for (const child of [host.child, ownerProcess]) child.kill('SIGTERM'); await settled(() => [host.child, ownerProcess].every(c => c.exitCode !== null || c.signalCode !== null), 15000); };
  const end = async () => { stopStreams(); view.unmount(); close(); await stop(); relay.close(); await new Promise(r => setTimeout(r, 1000)); rmSync(f.root, { recursive: true, force: true }); };
  mkdirSync(join(f.optchatHome, 'release'), { recursive: true });
  try {
    await until('the input', () => box()?.disabled === false);
    for (const text of ['draw: Week plan', 'draw garden: Garden plan']) { send(text); await finished(text); }
    const week = () => [...view.container.querySelectorAll('nav[aria-label="Earlier in this conversation"] button')].find(b => b.textContent === 'Week plan');
    await until('the first page in the strip', () => !!week()); fireEvent.click(required(week(), 'Week plan in the strip'));
    await until('the page with its button', () => !!book()); send('and the roses'); await finished('and the roses');
  } catch (e) { await end(); throw e; }
  return {
    f, view, sample, until, send, finished, end,
    type: (who: string) => { fireEvent.input(required(one('.exo-stage [data-surface] input'), 'the Who field'), { target: { value: who } }); },
    /** The person presses Book. */
    press: () => { fireEvent.click(required(book(), 'the Book button')); },
    /** The provider bridge starts again, so the next turn is the first to attach; with `ms`, that attach is held. */
    async again(ms: number) {
      host.child.kill('SIGTERM'); await until('the bridge to stop', () => host.child.exitCode !== null || host.child.signalCode !== null);
      host = bridge(f); const answer = await host.start('primary'); if (answer.error) throw new Error(answer.error.message);
      if (ms) relay.hold(ms);
    },
    get held() { return relay.held; },
    /** Does `act` and looks at the screen every 5 ms from that click until it shows the act as done, and 300 ms on; each change, and
     *  when the host accepted (ms from the click). */
    async watch(it: Act, act: () => void) {
      const seen: Seen[] = [], t0 = performance.now(), now = () => Math.round(performance.now() - t0);
      const look = () => { const s = sample(); if (JSON.stringify({ ...s, at: 0 }) !== JSON.stringify({ ...seen.at(-1), at: 0 })) seen.push({ ...s, at: now() }); };
      let accepted = Infinity; const { action, exo_send } = f.rpc;
      f.rpc.action = async input => { const answer = await action(input); accepted = now(); return answer; };
      f.rpc.exo_send = async input => { const answer = await exo_send(input); accepted = now(); return answer; };
      act(); look(); const timer = setInterval(look, 5);
      try { await settled(() => { const s = sample(); return accepted < Infinity && done(s, it); }, 20000, 5); await new Promise(r => setTimeout(r, 300)); }
      finally { clearInterval(timer); f.rpc.action = action; f.rpc.exo_send = exo_send; }
      return { seen, accepted };
    },
  };
}
