// roam-page-turns#acceptance-press: the rows of a session's acts go with the session, and no other session's. On Pi Roam's own
// test host, with a small plugin that keeps the rows as a surface's store does.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  BACKGROUND_CONTEXT as context,
  bool,
  defineFacet,
  type EpochMs,
  epochNow,
  method,
  nul,
  obj,
  type PersonId,
  plugin,
  SessionId,
  type Static,
  str,
  union,
} from "@earendil-works/pi-roam/v1";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { builtInPlugin, kindServer, pluginFacet } from "@earendil-works/pi-roam/v1/testing";
import { Dispatch, DispatchesV1, DispatchesV2, DispatchesV3, dispatchesOf } from "../dispatch.ts";
import { pausesOf } from "../pause.ts";
import type { CauseId } from "../editor/exo-on-surface.ts";

const probe = plugin("exosurface.dispatch-probe");
const Act = obj({ session: SessionId, cause: str<CauseId>() });
const Store = probe.local("store", {
  version: 1,
  params: {},
  members: {
    /** Answers whether the act was new: one already kept asks nothing again. */
    keep: method(Act, bool()),
    /** The act's row as it is now. */
    kept: method(Act, union([Dispatch, nul()])),
    /** `undone`: the save it is part of fails afterwards. */
    forget: method(obj({ session: SessionId, undone: bool() })),
  },
});
const facet = defineFacet((host) => {
  host.serve(Store, (_params, self) => {
    const rows = dispatchesOf(self, pausesOf(self).standing);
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
      kept: (act, ctx) => self.tx(async (tx) => (await rows.kept(tx, { ...act, person: "ann" as PersonId })) ?? null, ctx),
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

/** What version 2 added, as an act that ended has it. */
const ended = { begun: true, changed: true, endedAt: epochNow(), end: "done", listed: true } as const;
/** What version 3 added: the person's bare words. */
const worded = { ...ended, said: "Go" } as const;
/** The same store as it was in version 2, before an act's row had the person's bare words, and in version 3, before it had what it asks again. */
const beforeWords = defineFacet((host) => {
  host.serve(Store, (_params, self) => {
    const rows = self.table(DispatchesV2);
    return {
      keep: (act, ctx) => self.tx((tx) => { tx.put(rows, { ...old(act, 1), ...ended }); return Promise.resolve(true); }, ctx),
      kept: () => Promise.resolve(null),
      forget: () => Promise.resolve(null),
    };
  });
});
const beforeRepeats = defineFacet((host) => {
  host.serve(Store, (_params, self) => {
    const rows = self.table(DispatchesV3);
    return {
      keep: (act, ctx) => self.tx((tx) => { tx.put(rows, { ...old(act, 1), ...worded }); return Promise.resolve(true); }, ctx),
      kept: () => Promise.resolve(null),
      forget: () => Promise.resolve(null),
    };
  });
});
/** An act's row as version 1 kept it, at `place`. */
const old = (act: Static<typeof Act>, place: number) =>
  ({ ...act, kind: "press", operation: act.cause, person: "ann" as PersonId, name: "Ann", ref: "go", text: "Go", savedAt: 1 as EpochMs, place, waiting: false }) as const;

/** The same store as it was before an act's row said what became of it. */
const before = defineFacet((host) => {
  host.serve(Store, (_params, self) => {
    const rows = self.table(DispatchesV1);
    let place = 0;
    return {
      keep: (act, ctx) =>
        self.tx((tx) => {
          place += 1;
          const row = old(act, place);
          // One Pi Roam took, one it refused.
          tx.put(rows, place === 1 ? { ...row, acceptedAt: epochNow() } : { ...row, dropped: "notStarted" });
          return Promise.resolve(true);
        }, ctx),
      kept: () => Promise.resolve(null),
      forget: () => Promise.resolve(null),
    };
  });
});

for (const [version, was, more] of [[2, beforeWords, ended], [3, beforeRepeats, worded]] as const) void it(`opens a store of version ${String(version)} with every row whole`, async () => {
  const beside = await Promise.all(["sessions", "commands", "files", "harness", "providers"].map((name) => pluginFacet(builtInPlugin(name), "server", context)));
  const server = await kindServer({ name: probe.name, root: import.meta.dirname, server: was }, AgentKind, context, beside);
  try {
    const act = { session: "old" as SessionId, cause: "one" as CauseId };
    await server.host.root(async (ctx) => (await ctx.get(Store, {})).keep(act, ctx), context);
    await server.world.reload(probe.name, context, facet);
    assert.deepEqual(await server.host.root(async (ctx) => (await ctx.get(Store, {})).kept(act, ctx), context), { ...old(act, 1), ...more });
  } finally {
    await server.close();
  }
});

void it("opens a store of acts from before their end was kept: each is still kept once, and new ones are too", async () => {
  const beside = await Promise.all(["sessions", "commands", "files", "harness", "providers"].map((name) => pluginFacet(builtInPlugin(name), "server", context)));
  const server = await kindServer({ name: probe.name, root: import.meta.dirname, server: before }, AgentKind, context, beside);
  try {
    const keep = (...causes: string[]) => server.host.root(async (ctx) => {
      const store = await ctx.get(Store, {});
      const fresh: boolean[] = [];
      for (const cause of causes) fresh.push(await store.keep({ session: "old" as SessionId, cause }, ctx));
      return fresh;
    }, context);
    assert.deepEqual(await keep("one", "two"), [true, true]);
    await server.world.reload(probe.name, context, facet);
    assert.deepEqual(await keep("one", "two", "three"), [false, false, true]);
    const act = { session: "old" as SessionId, cause: "one" as CauseId };
    const { acceptedAt, ...row } = (await server.host.root(async (ctx) => (await ctx.get(Store, {})).kept(act, ctx), context)) ?? {};
    assert.ok(acceptedAt !== undefined);
    assert.deepEqual(row, { ...old(act, 1), begun: false, changed: false, listed: false });
  } finally {
    await server.close();
  }
});
