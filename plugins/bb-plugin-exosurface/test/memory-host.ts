// An in-memory host for Exo's screen (legacy/surface/src/screen-host.ts): one surface whose pages live in this object, no BB,
// no React, no owner. It takes acts as an owner does (an edit makes the next revision) and tells the screen what it lacks.
// Its surfaces are `rows`, Home first; a surface made or named is told to who listens. An accepted send or press starts Exo's turn
// at once, or with `waits` only when the test says so (`does`); how Exo ends a turn is the test's to say too (`ends`). `calls` holds each act on the page and each send; `refuse` makes the next one reject; `hold` keeps acts waiting until released.
import type { Following, PageEdit, PageNow, ScreenHost, SurfaceRow, Turn } from '../legacy/surface/src/screen-host.ts';
import { delivery, type Delivery } from '../legacy/surface/src/delivery.ts';
import { pressedLabel } from '../legacy/surface/src/canvas-memory.ts';
import { applyDelta, type PressAction, type Snapshot } from '../legacy/surface/src/workspace.ts';

type Follow = Parameters<ScreenHost['followPage']>;
type TurnFollow = Parameters<ScreenHost['followTurn']>;
export type Call = { act: 'press'; revision: number; action: PressAction } | ({ act: 'edit'; revision: number } & PageEdit)
  | { act: 'send'; text: string; page?: string };

export function memoryHost(threadId: string, first: Snapshot) {
  const state: { streaming: boolean; workspace: Snapshot; preview: Delivery['preview'] } = { streaming: false, workspace: first, preview: null };
  const calls: Call[] = [], reasons: string[] = [], follows = new Set<Follow>();
  let gate = Promise.resolve(), refreshes = 0;
  const rows: SurfaceRow[] = [{ threadId, title: 'Home', home: true }], listening = new Set<Parameters<ScreenHost['surfaces']['onChange']>[0]>();
  const tell = ([, have, on]: Follow) => {
    const now: PageNow = { threadId, ready: true, streaming: state.streaming, delivery: delivery({ epoch: 'memory', workspace: state.workspace, updates: [] }, have(), state.preview) };
    try { on.page(now); } catch (e) { on.failed(String(e)); }
  };
  const taken = async (call: Call) => {
    calls.push(call); const reason = reasons.shift();
    await gate;
    if (reason !== undefined) throw new Error(reason);
  };
  // The surface's latest turn, whichever page is in view.
  let turn: Turn = { working: false, said: '', words: '', messageId: null }, waits = false, messages = 0, asked = Promise.resolve();
  const does = (next: Partial<Turn>) => { turn = { ...turn, ...next }; };
  const starts = (said: string) => { does({ working: true, said, words: '', messageId: `message-${String(++messages)}` }); };
  const turnFollows = new Set<TurnFollow>();
  const host: ScreenHost = {
    followPage(...follow): Following {
      follows.add(follow);
      const ask = () => { queueMicrotask(() => { if (follows.has(follow)) tell(follow); }); };
      ask();
      return { refresh() { refreshes++; ask(); }, stop() { follows.delete(follow); } };
    },
    followTurn(...follow): Following {
      turnFollows.add(follow);
      const ask = () => { queueMicrotask(() => { if (turnFollows.has(follow)) follow[2].turn(turn); }); };
      ask();
      return { refresh: ask, stop() { turnFollows.delete(follow); } };
    },
    turn: () => { const now = turn; return asked.then(() => now); },
    async send(_thread, text, page) { await taken({ act: 'send', text, ...(page ? { page } : {}) }); if (!waits) starts(text); },
    async press(_thread, revision, action) { await taken({ act: 'press', revision, action }); if (!waits) starts(pressedLabel(state.workspace, action)); return true; },
    async edit(_thread, revision, change) {
      await taken({ act: 'edit', revision, ...change });
      const { surfaceId, updates, keep } = change, was = state.workspace;
      state.workspace = applyDelta(was, { baseRevision: was.revision, revision: was.revision + 1, messages: updates.map(u => ({ version: '1.0', updateDataModel: { surfaceId, ...u } })), ...(keep ? { kept: [...(was.kept ?? []), surfaceId] } : {}) });
    },
    surfaces: {
      list: () => Promise.resolve(rows.map(row => ({ ...row }))),
      onChange(heard) { listening.add(heard); return () => { listening.delete(heard); }; },
      create() { const made = `surface-${String(rows.length)}`; rows.splice(1, 0, { threadId: made, title: 'New surface', home: false }); return Promise.resolve(made); },
      rename(id, name) {
        const row = rows.find(r => r.threadId === id && !r.home);
        if (!row) return Promise.reject(new Error('Only a surface other than Home can be renamed'));
        row.title = name.trim(); const named = { threadId: id, title: row.title };
        listening.forEach(heard => { heard(named); });
        return Promise.resolve(named);
      },
    },
  };
  return {
    host, state, calls, rows,
    get refreshes() { return refreshes; },
    get followed() { return follows.size; },
    /** Tells every follower the state as it is now. */
    push() { follows.forEach(tell); },
    /** Exo ends its turn on the latest message with these words. */
    ends(words: string) { this.does({ working: false, words }); },
    /** Accepted acts no longer start Exo's turn by themselves. */
    set waits(value: boolean) { waits = value; },
    /** Exo starts its turn on this message or press. */
    starts(said: string) { starts(said); this.does({}); },
    /** What Exo does now reads differently, and every follower is told. */
    does(next: Partial<Turn>) { does(next); turnFollows.forEach(([, , on]) => { on.turn(turn); }); },
    fail(message: string) { follows.forEach(([, , on]) => { on.failed(message); }); },
    refuse(reason: string) { reasons.push(reason); },
    /** What Exo does now, asked once, is still told as it was then, but only when released. */
    late() { let release: () => void = () => undefined; asked = new Promise(r => { release = r; }); return () => { release(); }; },
    hold() { let release: () => void = () => undefined; gate = new Promise(r => { release = r; }); return () => { release(); }; },
  };
}
