// Exo's reading by section, search and index, on Pi Roam's offline test server, asked for by server code beside the
// surface's own (beside/). The shapes of a section are the document module's (live-sections.test.ts).
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, until, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceDocument } from "../document-contract.ts";
import { insert, plain } from "./every-kind.ts";
import { type Looks, looksOf, noRole, there } from "./looks.ts";
import { damage, storedRows } from "./stored.ts";
import { clientOf, exoOf, newSurface, personAt, startServer, WITH_CALLER } from "./support.ts";

let server: TestServer;
before(async () => { server = await startServer({ facets: WITH_CALLER }); });
after(() => server.close(context));

const heading = { type: "text", text: true, value: { as: "heading", level: 1 } } as const;

async function trip() {
  const ann = await personAt(server, "Ann");
  const surface = await newSurface(server, ann);
  const mine = await clientOf(server, ann, surface);
  assert.ok((await mine.act(insert("budget", heading, { "": "Budget" }), insert("cost", plain, { "": "2,000" }), insert("days", heading, { "": "Itinerary" }), insert("tram", plain, { "": "Belem" }))).ok);
  return { surface, mine };
}

void it("rule: words just typed, in no operation, are in the context, the section and the search, and after a restart too", async () => {
  const { surface, mine } = await trip();
  await (await (await mine.text("cost")).typist()).type("about ");
  await (await (await mine.text("days")).typist()).type("Our ");
  const said = async ({ context: start, section, search }: Looks) => {
    const [now, days, found] = [there(await start("cost")), there(await section("tram")), there(await search("ABOUT"))];
    assert.deepEqual([now.revision, days.revision, found.revision], [3, 3, 3]);
    return [now.section?.blocks.map(({ words }) => words[""]), now.index.map(({ path }) => path), days.section.path, found.matches];
  };
  const all = [["Budget", "about 2,000"], [["Budget"], ["Our Itinerary"]], ["Our Itinerary"], [{ ref: "cost", slot: "", section: "budget", path: ["Budget"], excerpt: "about 2,000", wrote: { who: "Ann" } }]];
  assert.deepEqual(await said(await looksOf(server, exoOf(surface), surface)), all);
  assert.ok((await mine.act({ do: "remove", ref: "tram" })).ok);
  server = await server.restart(context);
  const exo = await looksOf(server, exoOf(surface), surface);
  assert.deepEqual([there(await exo.search("belem")).matches, await exo.section("tram"), there(await exo.context("tram")).section], [[], { ok: false, reason: "The block tram is not on this surface." }, null]);
  assert.deepEqual(there(await exo.search("about")).matches, all[3]);
  assert.deepEqual(await exo.search(" "), { ok: false, reason: "Say which words to look for." });
});

void it("rule: these reads start no text and save nothing, no revision either", async () => {
  const { surface } = await trip();
  damage(server.dataDir, surface, "texts");
  server = await server.restart(context);
  const exo = await looksOf(server, exoOf(surface), surface);
  const rows = storedRows(server.dataDir, surface);
  const [now, days, found] = [there(await exo.context("cost")), there(await exo.section("tram")), there(await exo.search("belem"))];
  assert.deepEqual([now.revision, now.section?.path, days.section.path, found.matches.map(({ ref }) => ref)], [1, ["Budget"], ["Itinerary"], ["tram"]]);
  assert.deepEqual(storedRows(server.dataDir, surface), rows);
});

void it("rule: once access is taken away each of these reads is refused, with no content, heading or match, and so is what changed; the page's live value stands still", async () => {
  const { surface, mine } = await trip();
  const bob = await personAt(server, "Bob");
  const his = await looksOf(server, bob, surface);
  assert.equal(there(await his.search("budget")).matches.length, 1);
  const page = await (await server.client(bob, context)).get(SurfaceDocument, { session: surface }, context);
  await until(page.live, ({ revision }) => revision === 1, within("the surface on Bob's page", context));
  await noRole(server, bob, his);
  const refused = { ok: false, reason: "You do not have the right to read this surface." };
  assert.deepEqual([await his.context("cost"), await his.section("budget"), await his.section(null), await his.search("budget"), await his.search(""), await his.changed({ ref: "cost", since: 1 }), await his.removed()], Array.from({ length: 7 }, () => refused));
  await until(page.state, ({ kind }) => kind === "failed", withAbortSignal(AbortSignal.timeout(10_000), context));
  assert.ok((await mine.act(insert("secret", plain, { "": "Not for Bob" }))).ok);
  await until(mine.live, ({ revision }) => revision === 2, within("the line on Ann's page", context));
  // Whoever were let in again would hear of it a moment after Ann does: nothing says that it will not come.
  await sleep(500);
  assert.equal(page.live.value.revision, 1);
  await assert.rejects(page.changes({ since: 1 }, context), /no access/);
});
