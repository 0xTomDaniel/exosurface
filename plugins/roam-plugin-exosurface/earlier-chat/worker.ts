// The place of an earlier chat, on the session's worker: looked for and written in one step, so no message comes between.
import { allow, constant, deny, until } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { entriesOf } from "../ending.ts";
import type { ServerCtx, ServerHost } from "../server-host.ts";
import { EarlierChatEntry, EarlierChatOnWorker } from "./contract.ts";

export function serveEarlierChatOnWorker(host: ServerHost): void {
  host.serve(
    EarlierChatOnWorker,
    (_params, _caller, _admitted, self) => {
      const [harness, settings] = [self.registry(SessionHarness), self.registry(SessionSettings)];
      /** What stands there, once `thread`, if given, has its place where nothing stood. */
      const stands = async (thread: string | undefined, ctx: ServerCtx) => {
        // A worker this call just started is still opening them.
        const open = await until(harness, (one) => one !== undefined, ctx);
        const known = await until(settings, (one) => one?.known === true, ctx);
        if (open === undefined || !known?.known) throw new Error("exosurface: this session has no conversation");
        await open.ready(ctx);
        const main = conversationId(known.main);
        return open.durable.commit(async (tx) => {
          for await (const entry of entriesOf((next) => tx.scanEntries({ conversationId: main, order: "ascending" }, 100, next))) {
            if (EarlierChatEntry.is(entry)) return { thread: entry.data.thread, talked: false };
            if ((entry.model ?? []).length > 0) return { thread: null, talked: true };
          }
          if (thread === undefined) return { thread: null, talked: false };
          await tx.appendEntry(EarlierChatEntry, main, { data: { version: 1, from: "bb", thread, imported: new Date().toISOString() } });
          return { thread, talked: false };
        }, ctx);
      };
      return { look: (_asked, ctx) => stands(undefined, ctx), place: ({ thread }, ctx) => stands(thread, ctx) };
    },
    { admit: (_params, caller) => constant(caller.kind === "server" ? allow({}) : deny("exosurface: only the server asks this")) },
  );
}
