// Moves through the surface's server methods on Pi Roam's offline test server: the real store and the real shared text.
// The rules of a move are proven on the document module itself (live-moves.test.ts beside it).
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { move, outline, put } from "./outline.ts";
import { storedRows } from "./stored.ts";
import { clientOf, newSurface, personAt, startServer } from "./support.ts";

let server: TestServer;
before(async () => { server = await startServer(); });
after(() => server.close(context));

void it("shared-page#acceptance-move-race: one person types in a row's words while another moves the row; both see one copy of it, with the words, in its new place", async () => {
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const surface = await newSurface(server, ann);
  const [typing, moving] = [await clientOf(server, ann, surface), await clientOf(server, bob, surface)];
  const made = await typing.act(put("table", "costs", "Costs"), put("item", "r1", "Flight", "costs"), put("item", "r2", "Hotel", "costs"), put("item", "r3", "Dinner", "costs"));
  assert.ok(made.ok, made.ok ? "" : made.say);
  await until(moving.live, ({ revision }) => revision === 1, within("the table on Bob's page", context));

  const typist = await (await typing.text("r2")).typist();
  let typed = 0;
  const over = new AbortController();
  const keys = (async () => {
    try {
      while (!over.signal.aborted) {
        assert.deepEqual(await typist.type("x"), { kind: "applied" });
        typed++;
      }
    } finally {
      over.abort();
    }
  })();
  const typedAt: number[] = [];
  const moves = (async () => {
    try {
      // To the end, to the top, and so on: the last one leaves the row at the end.
      for (const next of [null, "r1", null, "r1", null, "r1", null]) {
        const from = typed;
        // Ends too when her typing failed, whose error is then the one told.
        while (typed === from && !over.signal.aborted) await new Promise((done) => setTimeout(done, 1));
        const outcome = await moving.act(move("r2", "costs", next));
        assert.ok(outcome.ok, outcome.ok ? "" : outcome.say);
        typedAt.push(typed);
      }
    } finally {
      over.abort();
    }
  })();
  await Promise.all([keys, moves]);

  assert.equal(typedAt.length, 7);
  assert.ok((typedAt.at(-1) ?? 0) > (typedAt[0] ?? 0), "she typed between his moves");
  const revision = 1 + typed + 7;
  for (const client of [typing, moving]) {
    await until(client.live, (live) => live.revision === revision, within("every key and move on the page", context));
    const now = await client.read();
    assert.deepEqual([now.revision, outline(now.blocks)], [revision, "costs(r1 r3 r2)"]);
    const words = ["Flight", `${"x".repeat(typed)}Hotel`, "Dinner"];
    assert.deepEqual(await Promise.all(["r1", "r2", "r3"].map(async (ref) => (await client.text(ref)).words())), words);
    assert.deepEqual(["r1", "r2", "r3"].map((ref) => now.blocks.find((block) => block.ref === ref)?.words[""]), words, "and as a page reads them");
  }
  assert.deepEqual(server.errors, []);
});

void it("rule: a refused move leaves the blocks, the revision and the versions as they were, with every other edit of its operation", async () => {
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const surface = await newSurface(server, ann);
  const [mine, his] = [await clientOf(server, ann, surface), await clientOf(server, bob, surface)];
  assert.ok((await mine.act(put("line", "a", "one"), put("line", "b", "two"), put("line", "c", "three"))).ok);
  assert.ok((await mine.finish("done")).ok);
  const [saved, rows] = [await mine.read(), storedRows(server.dataDir, surface)];
  const versions = () => [...storedRows(server.dataDir, surface).keys()].filter((key) => key.startsWith("versions "));
  assert.equal(versions().length, 1);
  const outcome = await his.act(move("a", null, null), move("b", null, "nowhere"));
  assert.deepEqual([outcome.ok ? "taken" : outcome.code, outcome.revision], ["place", 1]);
  assert.deepEqual(await mine.read(), saved);
  assert.equal(versions().length, 1);
  assert.deepEqual(storedRows(server.dataDir, surface), rows);
});
