// What Exo did last, and taking it back, through the surface's server methods on Pi Roam's offline test server: real
// typing, real texts, a restart. Every kind of change is the document module's (live-before.test.ts).
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { insert, plain } from "./every-kind.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "./support.ts";

const line = (ref: string, words: string, parent: string | null = null) => insert(ref, plain, { "": words }, parent);
const card = (ref: string, words: string) => insert(ref, { type: "group", text: true, value: { as: "card" } }, { "": words });

void it("rule: Exo's latest round is told as its blocks stood before and after it, from saved rows alone; a person takes back one block of it, or all, and what someone typed since is never lost", async () => {
  let server = await startServer();
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const surface = await newSurface(server, ann);
    const [mine, his, exo] = [await clientOf(server, ann, surface), await clientOf(server, bob, surface, context, "his page"), await clientOf(server, exoOf(surface), surface)];
    assert.ok((await mine.act(line("a", "museum"), line("b", "tram"), line("c", "lunch"), card("box", "Trip"), line("in", "Monday", "box"))).ok);
    assert.deepEqual(await mine.round(), { ok: true, revision: 1, rounds: [], blocks: [], comments: [] });
    await (await (await mine.text("a")).typist()).type("the ");
    assert.ok((await exo.act({ do: "text", ref: "a", old: "museum", new: "castle" }, { do: "text", ref: "b", old: "tram", new: "bus" }, { do: "move", ref: "c", parent: null, before: "a" })).ok);
    assert.ok((await exo.act({ do: "remove", ref: "box" }, line("new", "dinner"))).ok);
    assert.ok((await exo.finish("done")).ok, "a recorded version is no round");
    await (await (await his.text("b")).typist()).type("night ");
    const told = async () => (await mine.round()).blocks.map(({ ref, before, after, moved, place }) => [ref, before?.words[""] ?? null, after?.words[""] ?? null, moved, place]);
    const did = [
      ["c", "lunch", "lunch", true, null],
      ["a", "the museum", "the castle", false, null],
      ["b", "tram", "bus", false, null],
      ["new", null, "dinner", false, null],
      ["box", "Trip", null, false, { parent: null, before: null }],
    ];
    assert.deepEqual([(await mine.round()).rounds, await told()], [[7], did]);
    server = await server.restart(context);
    const [hers, exos] = [await clientOf(server, ann, surface), await clientOf(server, exoOf(surface), surface)];
    const round = async () => (await hers.round()).blocks.map(({ ref }) => ref);
    const shown = async () => (await hers.read()).blocks.map(({ ref, words }) => [ref, words[""]]);
    assert.deepEqual((await hers.round()).blocks.map(({ ref, before, after, moved, place }) => [ref, before?.words[""] ?? null, after?.words[""] ?? null, moved, place]), did);

    const all = await hers.act({ do: "undo", rounds: [7], refs: await round() });
    assert.match(all.ok ? "taken" : `${all.code}: ${all.say}`, /changed: .*b was changed since/);
    assert.deepEqual(await round(), ["c", "a", "b", "new", "box"], "all or none");
    const byExo = await exos.act({ do: "undo", rounds: [7], refs: ["a"] });
    assert.equal(byExo.ok ? "taken" : byExo.code, "denied");

    const id = "take back";
    assert.ok((await hers.operate(id, { do: "undo", rounds: [7], refs: ["a", "box"] })).ok);
    const without = [["c", "lunch"], ["a", "the museum"], ["b", "night bus"], ["new", "dinner"], ["box", "Trip"], ["in", "Monday"]];
    assert.deepEqual([await shown(), await round(), await hers.removed()], [without, ["c", "b", "new"], []]);
    assert.ok((await hers.act({ do: "undo", operation: id })).ok);
    assert.deepEqual([await shown(), await round()], [[["c", "lunch"], ["a", "the castle"], ["b", "night bus"], ["new", "dinner"]], ["c", "a", "b", "new", "box"]]);
    assert.ok((await hers.act({ do: "undo", rounds: [7], refs: ["c", "a", "new", "box"] })).ok);
    assert.deepEqual([await shown(), await round()], [[["a", "the museum"], ["b", "night bus"], ["c", "lunch"], ["box", "Trip"], ["in", "Monday"]], ["b"]]);
  } finally {
    await server.close(context);
  }
});
