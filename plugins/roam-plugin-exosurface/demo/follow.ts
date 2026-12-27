// Two pages follow one surface with nothing but its live value and `changes`, and each step prints what each one got. Any
// step that is not as it should be ends it with an error.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { Beside } from "../test/beside/contract.ts";
import { insert, plain } from "../test/every-kind.ts";
import { Page } from "../test/follower.ts";
import { looksOf, noRole } from "../test/looks.ts";
import { notesOf } from "../test/stored.ts";
import { clientOf, exoOf, newSurface, personAt, startServer, WITH_CALLER } from "../test/support.ts";

const say = (step: string, what: unknown) => { process.stdout.write(`${step}: ${typeof what === "string" ? what : JSON.stringify(what)}\n`); };
const line = (ref: string, words: string, before: string | null = null) => insert(ref, plain, { "": words }, null, before);

const server = await startServer({ facets: WITH_CALLER });
try {
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const surface = await newSurface(server, ann);
  const [mine, his] = [await clientOf(server, ann, surface), await clientOf(server, bob, surface)];
  const [first, second] = [new Page(mine), new Page(his)];
  const got = async (page: Page) => (await page.shown()).map(({ words }) => words[""]);
  const revision = async () => (await mine.read()).revision;

  assert.ok((await mine.act(line("museum", "9:00 museum"), line("tram", "Tram 28"), line("fado", "Fado"))).ok);
  for (const page of [first, second]) await page.wake(await revision());
  say("Ann writes three lines; Ann's page has", await got(first));
  say("  Bob's page has", await got(second));

  his.release();
  say("Bob's page loses its connection at revision", second.revision);
  await (await (await mine.text("museum")).typist()).type("At ");
  assert.ok((await mine.act({ do: "move", ref: "fado", parent: null, before: "museum" })).ok);
  assert.ok((await mine.act({ do: "remove", ref: "tram" })).ok);
  const exo = await (await server.client(exoOf(surface), context)).get(Beside, { session: surface }, context);
  const act = (ref: string, words: string, then: "save" | "throw") => exo.act({ id: randomUUID(), edits: [line(ref, words)], note: `row of ${ref}`, then }, context);
  say("Exo adds a line with a row of a caller's", await act("dinner", "Dinner at 8", "save"));
  await assert.rejects(act("lost", "Lost", "throw"));
  say("  and one whose caller's row fails; the rows saved are", notesOf(server.dataDir, surface));
  assert.equal(notesOf(server.dataDir, surface).length, 1);
  await first.wake(await revision());
  say("  Ann's page has", await got(first));

  const back = Object.assign(new Page(await clientOf(server, bob, surface)), { revision: second.revision, order: second.order, blocks: second.blocks });
  await back.wake(await revision());
  say("Bob's page is back, asks what changed since then and has", await got(back));
  const fresh = await mine.read();
  assert.deepEqual([back.revision, await back.shown()], [first.revision, await first.shown()]);
  assert.deepEqual([first.revision, await got(first)], [fresh.revision, fresh.blocks.map(({ words }) => words[""])]);
  say("  both, and a fresh read, are at revision", fresh.revision);

  assert.ok((await mine.act({ do: "keep", ref: "museum", keep: "words" })).ok);
  const refused = await (await clientOf(server, exoOf(surface), surface)).act({ do: "text", ref: "museum", old: "9:00", new: "10:00" });
  say("Ann keeps the museum's words and Exo changes them; Exo is told", refused);
  assert.ok(!refused.ok && refused.code === "kept");

  await until(back.client.live, (live) => live.revision === fresh.revision + 1, within("the Keep on Bob's page", context));
  await noRole(server, bob, await looksOf(server, bob, surface));
  assert.ok((await mine.act(line("secret", "Not for Bob"))).ok);
  await assert.rejects(back.client.changes(back.revision));
  say("Bob's access is taken away and Ann writes on; Bob's page asks and is refused, and still stands at revision", back.client.live.value.revision);
  assert.equal(back.client.live.value.revision, fresh.revision + 1);
  await first.wake(await revision());
  say("  Ann's page has", await got(first));
  assert.deepEqual([server.errors, server.pageErrors], [[], []]);
  say("ok", "both pages ended as a fresh read; the caller's row came with its edit alone; no word reached a reader without access");
} finally {
  await server.close(context);
}
