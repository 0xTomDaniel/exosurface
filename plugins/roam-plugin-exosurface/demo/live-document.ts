// The live document end to end, and what each step left: printed to stdout, one line each. Any step that is not as it
// should be ends it with an error.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { checkPageMessages } from "../../bb-plugin-exosurface/src/page-schema.ts";
import { openLine } from "../test/browsers.ts";
import { answerOf, poster } from "../test/comments/people.ts";
import { everyKind } from "../test/every-kind.ts";
import { inOrder, readBack } from "../test/read-back.ts";
import { storedRows, versionRows } from "../test/stored.ts";
import { clientOf, exoOf, newSurface, personAt, startServer, WITH_COMMENTS, WITH_PAGE } from "../test/support.ts";

const say = (step: string, what: unknown) => { process.stdout.write(`${step}: ${typeof what === "string" ? what : JSON.stringify(what)}\n`); };
const change = (ref: string, old: string, next: string) => ({ do: "text", ref, old, new: next }) as const;

let server = await startServer({ facets: { ...WITH_PAGE, ...WITH_COMMENTS } });
const pages: Awaited<ReturnType<typeof openLine>>[] = [];
try {
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const surface = await newSurface(server, ann);
  const client = await clientOf(server, ann, surface);
  assert.ok((await client.act({ do: "insert", block: { ref: "b1", type: "text", text: true, value: { as: "plain" } }, words: { "": "pack bags" }, parent: null, before: null }, ...everyKind("k"))).ok);
  const [one, two] = [await openLine(server, ann, surface), await openLine(server, bob, surface)];
  pages.push(one, two);
  await Promise.all([one.shows("pack bags"), two.shows("pack bags")]);
  say("both browsers show", await one.shown());

  await one.putCursor("start");
  await two.putCursor("end");
  await Promise.all([one.type("First "), two.type(" tonight")]);
  await Promise.all([one.shows("First pack bags tonight"), two.shows("First pack bags tonight")]);
  say("Ann typed at the start, Bob at the end; Ann sees", await one.shown());
  say("Bob sees", await two.shown());

  assert.ok((await client.act({ do: "keep", ref: "b1", keep: "words" })).ok);
  const exo = await clientOf(server, exoOf(surface), surface);
  const refused = await exo.act(change("b1", "pack bags", "relax"));
  assert.ok(!refused.ok && refused.code === "kept");
  say("Ann kept the line; Exo's edit was refused", refused.say);
  const versions = () => [...storedRows(server.dataDir, surface).keys()].filter((key) => key.startsWith("versions ")).length;
  /** The version `told` names, which must hold the surface as it is now. */
  const recorded = async (told: { readonly ok: boolean; readonly version?: string | null }) => {
    assert.ok(told.ok && typeof told.version === "string");
    const version = await client.version(told.version);
    const now = await client.read();
    assert.ok(version !== null);
    assert.deepEqual([version.revision, readBack(version)], [now.revision, inOrder(now.blocks)]);
    return { version, held: `${String(now.blocks.length)} blocks, read back as they are` };
  };

  // shared-page#acceptance-stored, in Ann's browser and through her calls: the test page shows one line alone.
  const comments = await poster(server, surface, ann);
  assert.ok((await client.act({ do: "priority", ref: "b1", priority: "high" })).ok);
  assert.equal(answerOf(await comments.add("c1", "b1", "Which bags?")), "saved");
  assert.equal(answerOf(await (await poster(server, surface, exoOf(surface))).reply("c2", "t-c1", "The small ones.")), "saved");
  await comments.has(2);
  assert.ok((await client.act({ do: "move", ref: "k-bullet", parent: null, before: "b1" })).ok);
  await one.putCursor("end");
  await one.type("!");
  await two.shows("First pack bags tonight!");
  say("Ann still types in it; Bob sees", await two.shown());
  const { version: stored, held: whole } = await recorded(await client.finish("moved and typed"));
  const { blocks } = await client.read();
  const kept = blocks.find(({ ref }) => ref === "b1");
  assert.deepEqual([blocks[0]?.ref, kept?.keep?.what, kept?.priority], ["k-bullet", "words", "high"]);
  checkPageMessages(stored.messages);
  const page = JSON.stringify(stored.messages);
  for (const [what, sign] of Object.entries({ keep: /keep/i, priority: /priority|"high"/i, comment: /Which bags|t-c1|m-c1/, response: /small ones|m-c2/, author: new RegExp(`author|changedBy|"exo"|${ann.person}`, "i") }))
    assert.doesNotMatch(page, sign, `the version holds the ${what}`);
  say("a block moved, then another typed in and finished", { version: stored.id, held: whole });
  say("on the surface beside them", { keep: kept?.keep?.what, priority: kept?.priority, comments: comments.texts() });
  say("that version", "valid A2UI 1.0 in Exo's catalog; no keep, priority, comment, response or author in it");

  const typedFrom = (await client.read()).revision;
  let said = "First pack bags tonight!";
  for (const words of [" We", " leave", " early."]) {
    said += words;
    await one.type(words);
    await two.shows(said); // Saved: the next is a save of its own.
  }
  const finished = await client.finish("demo");
  const { version, held } = await recorded(finished);
  assert.equal(versions(), 2);
  say("a sentence typed and finished", { saves: version.revision - typedFrom, versions: versions() - 1, held });

  const [seats, line] = [await exo.act({ do: "value", ref: "k-seats", field: "value", value: 3 }), await exo.act(change("k-line", "bags", "light"))];
  assert.ok(seats.ok && line.ok);
  const round = await recorded(await exo.endRound(7));
  assert.equal(versions(), 3);
  say("a round of Exo's over two blocks", { saves: line.revision - version.revision, versions: versions() - 2, held: round.held });
  assert.ok((await exo.endRound(7)).ok);
  assert.ok((await exo.endRound(8)).ok);
  assert.equal(versions(), 3);
  say("its end told again, and the end of a round that changed nothing", { versions: 0 });
  const all = [stored, version, round.version];
  const copies = all.reduce((sum, one) => sum + JSON.stringify(one).length, 0);
  const taken = versionRows(server.dataDir, surface).reduce((sum, { body }) => sum + body.length, 0);
  assert.ok(taken < copies / 2);
  say("the three versions in the store, each part of them once", `${String(taken)} letters; three whole copies would be ${String(copies)}`);
  const live = await client.read();
  assert.deepEqual([one.errors(), two.errors(), server.errors, server.pageErrors], [[], [], [], []]);
  for (const page of pages.splice(0)) await page.close(); // together, the first one gone would end Chromium under the other

  server = await server.restart(context);
  const again = await clientOf(server, ann, surface);
  assert.deepEqual(await again.read(), live);
  assert.equal(await (await again.text("b1")).words(), "First pack bags tonight! We leave early.");
  const fresh = await openLine(server, bob, surface);
  pages.push(fresh);
  await fresh.shows("First pack bags tonight! We leave early.");
  say("after a restart a new browser shows", await fresh.shown());
  assert.deepEqual(await again.finish("demo"), { ...finished, repeated: true });
  assert.ok((await again.act(change("b1", "tonight! We leave early.", "tomorrow"))).ok);
  for (const one of all) assert.equal(JSON.stringify(await again.version(one.id)), JSON.stringify(one));
  say("after that change and the restart", "each of the three versions reads letter by letter as it did");
  await fresh.shows("First pack bags tomorrow");
  say("the line was changed again; that browser shows", await fresh.shown());
  say("the version of the sentence still reads", readBack(version).words["b1 "]);
  assert.deepEqual([fresh.errors(), server.errors, server.pageErrors], [[], [], []]);
} finally {
  // Each is tried and the server closed all the same; one that did not close fails the demo.
  for (const page of pages) await page.close().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
  await server.close(context);
}
