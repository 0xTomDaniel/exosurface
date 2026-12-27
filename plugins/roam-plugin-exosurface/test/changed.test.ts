// What stood in a block before a change, on Pi Roam's offline test server: real typing, a restart, and the rows a batch
// writes. Every kind of change is the document module's (live-before.test.ts); a killed server is in crash.test.ts.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { insert, plain } from "./every-kind.ts";
import { looksOf, there } from "./looks.ts";
import { storedRows } from "./stored.ts";
import { clientOf, exoOf, newSurface, personAt, startServer, WITH_CALLER } from "./support.ts";

let server: TestServer;
before(async () => { server = await startServer({ facets: WITH_CALLER }); });
after(() => server.close(context));

void it("rule: words typed in many batches, a pause and an operation are told as they stood, each block from its own revision, and the same after a restart", async () => {
  const ann = await personAt(server, "Ann");
  const surface = await newSurface(server, ann);
  const mine = await clientOf(server, ann, surface);
  assert.ok((await mine.act(insert("a", plain, { "": "museum" }), insert("b", plain, { "": "tram" }), insert("c", plain, { "": "" }))).ok);
  const typist = await (await mine.text("a")).typist();
  for (const letter of "10:00 ") await typist.type(letter);
  assert.ok((await mine.act({ do: "move", ref: "b", parent: null, before: "a" })).ok);
  const paused = (await mine.read()).revision;
  assert.equal(paused, 8);
  await pause(2_100);
  await typist.type("sharp ");
  await (await (await mine.text("c")).typist()).type("new");
  assert.ok((await mine.act({ do: "text", ref: "a", old: "museum", new: "castle" })).ok);
  const asked = [{ ref: "a", since: 1 }, { ref: "a", since: 4 }, { ref: "a", since: paused }, { ref: "a", since: 10 }, { ref: "b", since: 1 }, { ref: "b", since: paused }, { ref: "c", since: 1 }, { ref: "nowhere", since: 0 }];
  const told = async () => there(await (await looksOf(server, exoOf(surface), surface)).changed(...asked));
  const first = await told();
  assert.deepEqual(first.blocks.map(({ ref, before: was, now, moved }) => [ref, was?.words[""], now?.words[""], moved]), [
    ["a", "museum", "10:00 sharp castle", false],
    ["a", "museum", "10:00 sharp castle", false],
    ["a", "10:00 museum", "10:00 sharp castle", false],
    ["a", "10:00 sharp museum", "10:00 sharp castle", false],
    ["b", "tram", "tram", true],
    ["b", "tram", "tram", false],
    ["c", "", "new", false],
    ["nowhere", undefined, undefined, false],
  ]);
  assert.deepEqual([first.revision, first.blocks[0]?.before], [11, { type: "text", value: { as: "plain" }, words: { "": "museum" }, parent: null }]);
  server = await server.restart(context);
  assert.deepEqual(await told(), first);
});

void it("rule: a batch that starts a run of typing keeps the words before it in one row more; within the run none is written", async () => {
  const ann = await personAt(server, "Ann");
  const surface = await newSurface(server, ann);
  const mine = await clientOf(server, ann, surface);
  assert.ok((await mine.act(insert("a", plain, { "": "one" }))).ok);
  const typist = await (await mine.text("a")).typist();
  const wrote = async (words: string) => {
    const old = storedRows(server.dataDir, surface);
    await typist.type(words);
    return [...storedRows(server.dataDir, surface)].filter(([key, content]) => old.get(key) !== content).map(([key]) => key.split(" ")[0]).sort();
  };
  const few = ["blocks", "heads", "texts", "words-log"];
  assert.deepEqual([await wrote("x"), await wrote("y"), await wrote("z")], [["blocks", "earlier-words", "heads", "texts", "words-log"], few, few]);
});
