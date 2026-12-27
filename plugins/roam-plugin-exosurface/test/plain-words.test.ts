// The plain words a read gives are the words of the collaborative text, whatever wrote them, right after and again after a
// restart. A killed server: crash.test.ts.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { insert, plain } from "./every-kind.ts";
import { refuseWords } from "./stored.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "./support.ts";

let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
before(async () => {
  server = await startServer();
  ann = await personAt(server, "Ann");
});
after(() => server.close(context));

type Client = Awaited<ReturnType<typeof clientOf>>;
const change = (old: string, next: string) => ({ do: "text", ref: "b1", old, new: next }) as const;
async function oneLine(words: string) {
  const surface = await newSurface(server, ann);
  const mine = await clientOf(server, ann, surface);
  assert.ok((await mine.act(insert("b1", plain, { "": words }))).ok);
  return { surface, mine, exo: await clientOf(server, exoOf(surface), surface) };
}
const both = async (client: Client) => [(await client.read()).blocks[0]?.words[""], await (await client.text("b1")).words()];
/** The words of the line `b1`, which are the same plain and in its text, now and after a restart. */
async function wordsOf(client: Client, surface: Awaited<ReturnType<typeof newSurface>>): Promise<string> {
  const [plainly = "", inText] = await both(client);
  assert.equal(plainly, inText);
  server = await server.restart(context);
  assert.deepEqual(await both(await clientOf(server, ann, surface)), [inText, inText], "after a restart");
  return plainly;
}

void it("rule: two people's batches made from the same earlier state, an operation of Exo's saved between them", async () => {
  const { surface, mine, exo } = await oneLine("Pack bags");
  const bob = await clientOf(server, await personAt(server, "Bob"), surface);
  const [one, two] = [await (await mine.text("b1")).typist(), await (await bob.text("b1")).typist()];
  const [first, second] = [one.batch("Ann "), two.batch("Bob ")];
  assert.deepEqual(await one.send(first), { kind: "applied" });
  assert.ok((await exo.act(change("bags", "the bags"))).ok);
  assert.deepEqual(await two.send(second), { kind: "applied" });
  assert.match(await wordsOf(mine, surface), /^(Ann Bob|Bob Ann) Pack the bags$/);
});

void it("rule: the text's log folded right after a typed batch, and typed in again", async () => {
  const { surface, exo } = await oneLine("one");
  assert.ok((await exo.act(change("one", "two"), change("two", "three"), change("three", "four"))).ok);
  // Pi Roam measures a text's ids at the first batch after it opened: it is due by now.
  server = await server.restart(context);
  const mine = await clientOf(server, ann, surface);
  const lineage = async () => (await (await mine.text("b1")).held.wordsOpen({}, context)).snapshot.lineage;
  const old = await lineage();
  const type = async (words: string) => (await (await mine.text("b1")).typist()).type(words);
  assert.deepEqual(await type("twenty-"), { kind: "applied" });
  assert.notEqual(await lineage(), old, "Pi Roam folded it");
  assert.deepEqual(await both(mine), ["twenty-four", "twenty-four"]);
  assert.deepEqual(await type("now "), { kind: "applied" });
  assert.equal(await wordsOf(mine, surface), "now twenty-four");
});

for (const how of ["typed", "by an operation"] as const)
  void it(`rule: a save that cannot write the plain words saves nothing of the text either, ${how}`, async () => {
    const { surface, mine, exo } = await oneLine("one");
    const typist = await (await mine.text("b1")).typist();
    const saved = await mine.read();
    refuseWords(server.dataDir, true);
    await assert.rejects(how === "typed" ? typist.type("lost ") : exo.act(change("one", "lost")), /words refused/);
    refuseWords(server.dataDir, false);
    // Pi Roam ends an object whose commit its store refused; only a reload or a restart brings it back.
    server = await server.restart(context);
    const again = await clientOf(server, ann, surface);
    assert.deepEqual([await again.read(), await both(again)], [saved, ["one", "one"]]);
    assert.deepEqual(await (await (await again.text("b1")).typist()).type("number "), { kind: "applied" });
    assert.equal(await wordsOf(again, surface), "number one");
  });
