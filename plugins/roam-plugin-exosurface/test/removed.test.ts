// The list of removed blocks through the surface's server methods, on Pi Roam's offline test server.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { insert, plain } from "./every-kind.ts";
import { damage } from "./stored.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "./support.ts";

const line = (ref: string, words: string, parent: string | null = null) => insert(ref, plain, { "": words }, parent);
const card = (ref: string, words: string) => insert(ref, { type: "group", text: true, value: { as: "card" } }, { "": words });

void it("rule, acceptance-line-edit: the removed list has each block someone removed once, newest first, with its words then, what it held, its place, who, when and why, from saved rows alone; one put back leaves it", async () => {
  let server = await startServer();
  try {
    const ann = await personAt(server, "Ann");
    const surface = await newSurface(server, ann);
    const [mine, exo] = [await clientOf(server, ann, surface), await clientOf(server, exoOf(surface), surface)];
    assert.ok((await mine.act(line("a", "one"), card("trip", "Trip"), line("day", "Monday", "trip"), line("bags", "Pack", "trip"), line("b", "two"), line("c", "three"), line("d", "four"))).ok);
    assert.deepEqual(await mine.removed(), []);
    await (await (await mine.text("a")).typist()).type("not ");
    assert.ok((await mine.act({ do: "remove", ref: "a" })).ok);
    assert.ok((await exo.act({ do: "remove", ref: "trip" })).ok);
    assert.ok((await mine.act({ do: "join", ref: "d", into: "c" })).ok, "a joined line is not in the list");
    assert.ok((await mine.operate("made", line("e", "five"))).ok);
    assert.ok((await mine.act({ do: "undo", operation: "made" })).ok, "nor what an undo took away");
    const list = await mine.removed();
    const held = [{ ref: "day", type: "text", parent: "trip", words: { "": "Monday" } }, { ref: "bags", type: "text", parent: "trip", words: { "": "Pack" } }];
    assert.deepEqual(list.map(({ ref, block, words, held, place, by, cause }) => [ref, block.type, block.value, words, held, place, by.kind, cause]), [
      ["trip", "group", { as: "card" }, { "": "Trip" }, held, { parent: null, before: "b" }, "exo", "asked"],
      ["a", "text", { as: "plain" }, { "": "not one" }, [], { parent: null, before: "trip" }, "person", null],
    ]);
    assert.ok(list.every(({ when }) => Math.abs(Date.now() - Date.parse(when)) < 60_000));

    assert.ok((await mine.act({ do: "putBack", ref: "a" })).ok);
    assert.deepEqual(await mine.removed(), list.slice(0, 1));
    damage(server.dataDir, surface, "texts");
    server = await server.restart(context);
    assert.deepEqual(await (await clientOf(server, ann, surface)).removed(), list.slice(0, 1), "no text was started for it");
  } finally {
    await server.close(context);
  }
});
