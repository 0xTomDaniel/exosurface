// The place of an earlier chat, and the chat, on the server: whether this person may, then the session's worker does it.
import { allow, deny, forbidden } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { isYes, letIn, mayLive } from "../access.ts";
import type { ServerCtx, ServerHost } from "../server-host.ts";
import { EarlierChat, EarlierChatOnWorker } from "./contract.ts";

export function serveEarlierChat(host: ServerHost): void {
  host.serve(
    EarlierChat,
    ({ session }, caller, _admitted, self) => {
      const [mayEdit, mayChoose] = [mayLive(self, session, caller, "edit"), mayLive(self, session, caller, "configure")];
      const runtime = self.registry(ServerRuntime);
      /** The worker takes this from the server alone, once the person may. */
      const onWorker = async <T>(ask: (root: ServerCtx) => Promise<T>, ctx: ServerCtx): Promise<T> => {
        if (caller.kind !== "person" || !isYes(mayEdit.value)) throw forbidden("exosurface: only a person who may change this surface");
        return runtime.value.host.root(ask, ctx);
      };
      /** What makes or reads a chat to be shown in place of this one is for who may choose that, as Pi Roam's `setMain` is. */
      const onChosen = async <T>(ask: (root: ServerCtx) => Promise<T>, ctx: ServerCtx): Promise<T> => {
        if (!isYes(mayChoose.value)) throw forbidden("exosurface: only a person who may configure this surface's Exo");
        return onWorker(ask, ctx);
      };
      return {
        look: (asked, ctx) => onWorker(async (root) => (await root.get(EarlierChatOnWorker, { session })).look(asked, root), ctx),
        place: (asked, ctx) => onWorker(async (root) => (await root.get(EarlierChatOnWorker, { session })).place(asked, root), ctx),
        shown: (asked, ctx) => onWorker(async (root) => (await root.get(EarlierChatOnWorker, { session })).shown(asked, root), ctx),
        follow: (asked, ctx) => onChosen(async (root) => (await root.get(EarlierChatOnWorker, { session })).follow(asked, root), ctx),
        check: (asked, ctx) => onChosen(async (root) => (await root.get(EarlierChatOnWorker, { session })).check(asked, root), ctx),
        bring: (part, ctx) => onChosen(async (root) => {
          if (caller.kind !== "person") throw forbidden("exosurface: only a person brings a chat");
          return (await root.get(EarlierChatOnWorker, { session })).bring({ ...part, by: { person: caller.person, name: caller.name } }, root);
        }, ctx),
      };
    },
    {
      admit: ({ session }, caller, self) =>
        self.derive([letIn(self, session, caller)], ([yes]) => (yes ? allow({}) : deny("exosurface: no access to this surface"))),
    },
  );
}
