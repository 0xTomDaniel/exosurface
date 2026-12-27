// roam-page-turns#acceptance-press: the rows of a session's acts go with the session, and no other session's. On Pi Roam's own
// test host, with a small plugin that keeps the rows as a surface's store does.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  BACKGROUND_CONTEXT as context,
  bool,
  defineFacet,
  method,
  obj,
  type PersonId,
  plugin,
  SessionId,
  str,
} from "@earendil-works/pi-roam/v1";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { builtInPlugin, kindServer, pluginFacet } from "@earendil-works/pi-roam/v1/testing";
import { dispatchesOf } from "../dispatch.ts";
import type { CauseId } from "../editor/exo-on-surface.ts";

const probe = plugin("exosurface.dispatch-probe");
const Act = obj({ session: SessionId, cause: str<CauseId>() });
const Store = probe.local("store", {
  version: 1,
  params: {},
  members: {
    /** Answers whether the act was new: one already kept asks nothing again. */
    keep: method(Act, bool()),
    /** `undone`: the save it is part of fails afterwards. */
    forget: method(obj({ session: SessionId, undone: bool() })),
  },
});
const facet = defineFacet((host) => {
  host.serve(Store, (_params, self) => {
    const rows = dispatchesOf(self);
    return {
      keep: (act, ctx) =>
        self.tx(async (tx) => {
          let asked = false;
          await rows.keep(tx, { ...act, kind: "press", person: "ann" as PersonId, name: "Ann" }, () => {
            asked = true;
            return Promise.resolve({ ref: null, text: "" });
          });
          return asked;
        }, ctx),
      forget: ({ session, undone }, ctx) =>
        self.tx((tx) => {
          rows.forget(tx, session);
          if (undone) throw new Error("the rest of the save failed");
          return Promise.resolve(null);
        }, ctx),
    };
  });
});

void it("deletes every row of one session in the caller's save, however often it is asked, and no other's", async () => {
  const beside = await Promise.all(
    ["sessions", "commands", "files", "harness", "providers"].map((name) => pluginFacet(builtInPlugin(name), "server", context)),
  );
  const server = await kindServer({ name: probe.name, root: import.meta.dirname, server: facet }, AgentKind, context, beside);
  try {
    await server.host.root(async (ctx) => {
      const store = await ctx.get(Store, {});
      const [gone, stays] = ["gone" as SessionId, "stays" as SessionId];
      const causes = ["one" as CauseId, "two" as CauseId];
      const keep = async (session: SessionId) => {
        const fresh: boolean[] = [];
        for (const cause of causes) fresh.push(await store.keep({ session, cause }, ctx));
        return fresh;
      };
      await store.forget({ session: gone, undone: false }, ctx); // With nothing there.
      for (const session of [gone, stays]) assert.deepEqual(await keep(session), [true, true]);

      await assert.rejects(store.forget({ session: gone, undone: true }, ctx));
      assert.deepEqual(await keep(gone), [false, false], "a save that fails deletes nothing");

      await store.forget({ session: gone, undone: false }, ctx);
      await store.forget({ session: gone, undone: false }, ctx);
      assert.deepEqual(await keep(stays), [false, false], "the other session's rows stay");
      assert.deepEqual(await keep(gone), [true, true], "the session's rows are gone");
    }, context);
  } finally {
    await server.close();
  }
});
