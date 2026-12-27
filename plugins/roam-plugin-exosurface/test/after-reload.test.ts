// A page that was reloaded sends the batches it had kept again, as they were, on Pi Roam's offline test server: no word is
// lost and none is there twice. Only when it is told `resync` does it ask, by its old client number, which were taken.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { surfacesPlugin } from "../plugin.ts";
import { insert, plain } from "./every-kind.ts";
import { storedRows } from "./stored.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "./support.ts";

let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
let bob: Awaited<ReturnType<typeof personAt>>;
before(async () => {
  server = await startServer();
  [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
});
after(() => server.close(context));

const APPLIED = { kind: "applied" };
/** `who` on a page of that name, which has the surface from now on, with the line's text open. */
async function pageOf(who: typeof ann, surface: SessionId, name: string) {
  const client = await clientOf(server, who, surface, context, name);
  const { held } = await client.text("a");
  return {
    client,
    send: (batch: Parameters<typeof held.wordsEdit>[0]) => held.wordsEdit(batch, context),
    ask: (old: number) => held.wordsOpen({ client: old }, context),
    now: async () => {
      const { revision, blocks } = await client.read();
      return [revision, blocks[0]?.words[""]];
    },
  };
}
/** A line, and the page of `who` that typed in it: one batch the server took and one it never got. */
async function typedAndLeft(who: typeof ann) {
  const surface = await newSurface(server, ann);
  const mine = await clientOf(server, who, surface, context, "before");
  assert.ok((await mine.act(insert("a", plain, { "": "museum" }))).ok);
  const typist = await (await mine.text("a")).typist();
  const [taken, kept] = [typist.batch("10:00 "), typist.batch("sharp ")];
  assert.deepEqual(await typist.send(taken), APPLIED);
  mine.release();
  return { surface, taken, kept };
}

for (const how of ["at once", "after a restart of the server"] as const)
  void it(`rule: a batch sent again after it was taken changes nothing, and one never taken is saved once, ${how}`, async () => {
    const { surface, taken, kept } = await typedAndLeft(ann);
    if (how !== "at once") server = await server.restart(context);
    const page = await pageOf(ann, surface, "after");
    const rows = storedRows(server.dataDir, surface);
    assert.deepEqual([await page.send(taken), await page.now()], [APPLIED, [2, "10:00 museum"]]);
    assert.deepEqual(storedRows(server.dataDir, surface), rows, "not a row is written");
    assert.deepEqual([await page.send(kept), await page.now()], [APPLIED, [3, "10:00 sharp museum"]]);
    assert.deepEqual([await page.send(taken), await page.send(kept), await page.now()], [APPLIED, APPLIED, [3, "10:00 sharp museum"]]);
  });

void it("rule: once the text's ids were folded, both batches are told to ask; the old client number is answered with the last one taken, also after a restart, and its words are there once", async () => {
  const surface = await newSurface(server, ann);
  const exo = await clientOf(server, exoOf(surface), surface);
  assert.ok((await exo.act(insert("a", plain, { "": "one" }))).ok);
  const change = (old: string, next: string) => ({ do: "text", ref: "a", old, new: next }) as const;
  assert.ok((await exo.act(change("one", "two"), change("two", "three"), change("three", "four"))).ok);
  // Pi Roam measures a text's ids at the first batch after it opened: it is due by now.
  server = await server.restart(context);
  const typist = await (await (await clientOf(server, ann, surface, context, "before")).text("a")).typist();
  const [taken, kept] = [typist.batch("twenty-"), typist.batch("and ")];
  assert.deepEqual(await typist.send(taken), APPLIED);
  for (const again of [false, true]) {
    if (again) server = await server.restart(context);
    const page = await pageOf(ann, surface, "after");
    const before = await page.now();
    assert.deepEqual([await page.send(taken), await page.send(kept)], [{ kind: "resync" }, { kind: "resync" }]);
    const { client, taken: last, snapshot } = await page.ask(taken.client);
    assert.notEqual(snapshot.lineage, taken.lineage, "Pi Roam folded it");
    assert.deepEqual([client, last, snapshot.text], [taken.client, taken.seq, "twenty-four"]);
    assert.deepEqual([await page.now(), before[1]], [before, "twenty-four"]);
  }
});

void it("rule: a batch never taken is refused to an author who may no longer edit, and for a line that is gone, and no word of it is saved", async () => {
  const removed = await typedAndLeft(ann);
  const mine = await pageOf(ann, removed.surface, "after");
  assert.ok((await mine.client.act({ do: "remove", ref: "a" })).ok);
  await assert.rejects(mine.send(removed.kept), /not on this surface/);
  assert.deepEqual([(await mine.client.read()).revision, (await mine.client.read()).blocks], [3, []]);

  const { surface, taken, kept } = await typedAndLeft(bob);
  const things = await thingsStore(server.host, context);
  const by = { kind: "plugin", plugin: surfacesPlugin.name } as const;
  await things.setRole({ workspace: things.pi, party: { kind: "person", person: bob.person }, role: "viewer", source: by, by }, context);
  const his = await pageOf(bob, surface, "after");
  await assert.rejects(his.send(kept));
  assert.deepEqual([await his.send(taken).catch(() => APPLIED), await his.now()], [APPLIED, [2, "10:00 museum"]]);
});
