// roam-page-turns#acceptance-final-retry: the words Exo left outside a surface go with its session, and no other session's. On
// Pi Roam's own test host, with a small plugin that keeps the rows as a surface's store does.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, arr, bool, defineFacet, lit, method, nullable, obj, oneOf, plugin, queries, SessionId, union } from "@earendil-works/pi-roam/v1";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { kindServer } from "@earendil-works/pi-roam/v1/testing";
import { Ended, OpenAct, SurfaceActs } from "../contract.ts";
import { StoreObject } from "../surface-store.ts";
import { turnsOf } from "../turns.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "./support.ts";

const probe = plugin("exosurface.turns-probe");
const Store = probe.local("store", {
  version: 1,
  params: {},
  members: {
    /** `of`: what the server knows each act as; null: it knows none of them. Gives the acts that are open, as Exo's worker gets them. */
    ended: method(obj({ session: SessionId, ended: Ended, of: nullable(oneOf("edit", "press")) }), nullable(union([arr(OpenAct), lit("unasked")]))),
    /** `undone`: the save it is part of fails afterwards. */
    forget: method(obj({ session: SessionId, undone: bool() })),
    undelivered: queries(Ended, { ofSession: obj({ session: SessionId }) }),
  },
});
const facet = defineFacet((host) => {
  host.serve(Store, (_params, self) => {
    const turns = turnsOf(self);
    return {
      ended: ({ session, ended, of }, ctx) =>
        self.tx((tx) => turns.ended(tx, session, ended, () => Promise.resolve(of === null ? undefined : { act: { kind: of, ref: "go" }, changed: false })), ctx),
      forget: ({ session, undone }, ctx) =>
        self.tx((tx) => {
          turns.forget(tx, session);
          if (undone) throw new Error("the rest of the save failed");
          return Promise.resolve(null);
        }, ctx),
      undelivered: turns.undelivered,
    };
  });
});

void it("deletes the kept words of one session in the caller's save, however often it is asked, and no other's", async () => {
  const server = await kindServer({ name: probe.name, root: import.meta.dirname, server: facet }, AgentKind, context);
  try {
    await server.host.root(async (ctx) => {
      const store = await ctx.get(Store, {});
      const [gone, stays] = ["gone" as SessionId, "stays" as SessionId];
      const kept = async (session: SessionId) => (await store.undelivered.ofSession.page({ session }, 10, ctx)).items.map(({ round }) => round);
      await store.forget({ session: gone, undone: false }, ctx); // With nothing there.
      for (const session of [gone, stays])
        for (const round of [3, 7]) await store.ended({ session, ended: { round, causes: ["one"], text: "Fill bags." }, of: "press" }, ctx);

      await assert.rejects(store.forget({ session: gone, undone: true }, ctx));
      assert.deepEqual(await kept(gone), [3, 7], "a save that fails deletes nothing");

      await store.forget({ session: gone, undone: false }, ctx);
      await store.forget({ session: gone, undone: false }, ctx);
      assert.deepEqual([await kept(gone), await kept(stays)], [[], [3, 7]]);
    }, context);
  } finally {
    await server.close();
  }
});

void it("says apart that nobody asked and that it does not know the act, and leaves no words undelivered of a turn nobody asked in, also not those an older build kept", async () => {
  const server = await kindServer({ name: probe.name, root: import.meta.dirname, server: facet }, AgentKind, context);
  try {
    await server.host.root(async (ctx) => {
      const store = await ctx.get(Store, {});
      const session = "one" as SessionId;
      const kept = async () => (await store.undelivered.ofSession.page({ session }, 10, ctx)).items.map(({ round, causes }) => [round, causes]);
      const ends = (round: number, causes: string[], of: "edit" | "press" | null) => store.ended({ session, ended: { round, causes, text: "Fill bags." }, of }, ctx);
      assert.deepEqual([await ends(3, ["unknown"], null), await kept()], [[], [[3, ["unknown"]]]], "words for an act it does not know stay for the person");
      assert.deepEqual([await ends(5, ["edit"], "edit"), await kept()], ["unasked", [[3, ["unknown"]]]]);
      // An older build kept the words of an edit as those of a press: the same row. Another edit joins the turn in this build.
      await ends(7, ["first"], "press");
      assert.deepEqual(await kept(), [[3, ["unknown"]], [7, ["first"]]]);
      assert.deepEqual([await ends(7, ["first", "second"], "edit"), await kept()], ["unasked", [[3, ["unknown"]]]]);
    }, context);
  } finally {
    await server.close();
  }
});

void it("only a change of Exo's that was saved, in the round that ended in words, answers for those words", async () => {
  const server = await startServer();
  try {
    const ann = await personAt(server, "Ann");
    const session = await newSurface(server, ann);
    const mine = await clientOf(server, ann, session);
    assert.ok((await mine.act(insert("b1", plain, { "": "Pack bags" }))).ok);
    const exo = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
    const kept = () => server.host.root(async (ctx) =>
      (await (await ctx.get(StoreObject, {})).undelivered.ofSession.page({ session }, 10, ctx)).items.map(({ round }) => round), context);
    const change = (old: string, revision: number) =>
      exo.change({ id: `${old} ${String(revision)}`, round: 7, cause: "one", asked: { revision, edits: [{ ref: "b1", old, new: "Fill" }] } }, context);
    for (const round of [3, 7]) assert.deepEqual(await exo.ended({ round, causes: ["one"], text: "Fill bags." }, context), { kept: true, open: [] });

    assert.ok((await mine.act({ do: "text", ref: "b1", old: "bags", new: "two bags" })).ok);
    await assert.rejects(change("not there", 2));
    assert.deepEqual(await kept(), [3, 7], "a person's change and a refused one answer nothing");
    await change("Pack", 2);
    assert.deepEqual(await kept(), [3]);

    const page = await (await server.client(ann, context)).get(SurfaceActs, { session }, context);
    await assert.rejects(page.ended({ round: 9, causes: [], text: "Mine." }, context), /only the session's Exo/);
  } finally {
    await server.close(context);
  }
});
