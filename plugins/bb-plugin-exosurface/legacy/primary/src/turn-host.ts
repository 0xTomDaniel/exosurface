// BB as the host of a person's turn (legacy/surface/src/persons-turn.ts): the owner keeps the page changes in the thread's Pi,
// then BB starts the turn with a thread send, when it has a message.
import type { BbPluginApi } from '@get-bb/plugin-sdk';
import { sharedPages } from '../../surface/src/shared-pages.ts';
import { turnViaOwner } from '../../surface/src/canvas-client.ts';
import type { TurnHost } from '../../surface/src/persons-turn.ts';
import { HOME, isBoundThread, threadPagesHome } from './state.ts';
import { latestTurn, ownerTurn, sessionOf } from './exo-turn.ts';

/** `broughtBack`: told once a turn's earlier version was kept, before its message, if any, is sent. `awaiting`: thread -> its
 *  latest person's entry when the input sent, and what it sent; until its journal holds that turn. A press never waits there. */
export function turnHost(bb: Pick<BbPluginApi, 'sdk' | 'log'>, broughtBack: (threadId: string) => void = () => { /* a send brings nothing back */ }) {
  const awaiting = new Map<string, { entry: string | null; text: string }>();
  const working = (threadId: string) => ownerTurn(threadId).working || awaiting.has(threadId);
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
      if (!input) return 'started';
      const { text, press } = input;
      if (!press) awaiting.set(threadId, { entry: latestTurn(sessionOf(threadId)).userEntry, text });
      try { await bb.sdk.threads.send({ threadId, input: [{ type: 'text', text, mentions: [] }], mode: 'auto' }); }
      catch (e) { awaiting.delete(threadId); throw e; }
      return 'started';
    },
  };
  return { host, awaiting };
}
