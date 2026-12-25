// BB as the host of a person's turn (legacy/surface/src/persons-turn.ts): the owner keeps the page changes in the thread's Pi,
// then BB starts the turn with a thread send, when it has a message.
import type { BbPluginApi } from '@get-bb/plugin-sdk';
import { sharedPages } from '../../surface/src/shared-pages.ts';
import { turnViaOwner } from '../../surface/src/canvas-client.ts';
import type { TurnHost } from '../../surface/src/persons-turn.ts';
import { HOME, isBoundThread, threadPagesHome } from './state.ts';
import { latestTurn, ownerTurn, sessionOf, type LatestTurn, type OwnerTurn } from './exo-turn.ts';

/** What says how a thread's turn stands: the owner's state, read before the journal (Pi journals a turn's end first). */
type Standing = readonly [owner: OwnerTurn, latest: LatestTurn];
const LAST_RESORT_MS = 30_000;
/** A turn BB is about to take; for another owner's thread, with that owner's `home` and the thread's journal (`session`).
 *  `entry`: the person's latest message before it. `over`: it ended (answered, failed or stopped), or it will not start: the
 *  owner says its message was refused, or the Pi it was for is gone; as the last resort, 30 s passed without it, counted from
 *  when Exo last came to rest, so never while Exo is at work on something else or compacts. */
export function takenTurn(threadId: string, home = HOME, session = () => sessionOf(threadId)) {
  const read = (): Standing => [ownerTurn(threadId, home), latestTurn(session())];
  const at = Date.now(), [{ pi }, { userEntry: entry }] = read();
  return { entry, over([owner, latest]: Standing = read()) {
    return (latest.userEntry !== entry && latest.ended) || (owner.refusedAt ?? 0) >= at || (pi !== undefined && owner.pi !== pi)
      || (!owner.working && Date.now() - Math.max(at, owner.idleSince ?? 0) >= LAST_RESORT_MS);
  } };
}

/** `broughtBack`: told once a turn's earlier version was kept, before its message, if any, is sent. `waiting`: what the input
 *  sent on the thread, until its turn is over (takenTurn); `now`: as already read. A press never waits there: it is held in
 *  persons-turn.ts. */
export function turnHost(bb: Pick<BbPluginApi, 'sdk' | 'log'>, broughtBack: (threadId: string) => void = () => { /* a send brings nothing back */ }) {
  const awaiting = new Map<string, { text: string; turn: ReturnType<typeof takenTurn> }>();
  const waiting = (threadId: string, now?: Standing) => {
    const sent = awaiting.get(threadId);
    if (!sent?.turn.over(now)) return sent;
    awaiting.delete(threadId); return undefined;
  };
  const working = (threadId: string) => ownerTurn(threadId).working || waiting(threadId) !== undefined;
  const host: TurnHost = {
    now(threadId) {
      // The owner's state before the pages: a turn that ended by then has left its pages.
      const exo = working(threadId) ? 'working' : 'ready', shared = sharedPages(isBoundThread(threadId) ? threadPagesHome(threadId) : HOME);
      return { exo, pages: { snapshot: shared.read().snapshot, get versions() { return shared.versions(); } } };
    },
    async start(threadId, turn) {
      const { input } = turn;
      const kept = turnViaOwner(threadId, turn, HOME); // Over the command's bound it throws here: nothing is sent, busy or not.
      try { await kept; }
      catch (e) {
        // Refused at work: persons-turn.ts decides what then goes in. Refused idle: the person is told, nothing is sent.
        if (!input || input.page !== undefined) { if (working(threadId)) return 'busy'; throw e; }
        bb.log.warn(`Surface ${threadId}: the page of a send was not journaled: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (turn.bringBack) broughtBack(threadId);
      if (!input) return { over: () => true };
      const { text, press } = input, taken = takenTurn(threadId);
      if (!press) awaiting.set(threadId, { text, turn: taken });
      try { await bb.sdk.threads.send({ threadId, input: [{ type: 'text', text, mentions: [] }], mode: 'auto' }); }
      catch (e) { awaiting.delete(threadId); throw e; }
      return taken;
    },
  };
  return { host, waiting };
}
