// The live document end to end, and what each step left: printed to stdout, one line each. Any step that is not as it
// should be ends it with an error.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { openLine } from "../test/browsers.ts";
import { clientOf, exoOf, newSurface, personAt, startServer, WITH_PAGE } from "../test/support.ts";

const say = (step: string, what: unknown) => { process.stdout.write(`${step}: ${typeof what === "string" ? what : JSON.stringify(what)}\n`); };
const change = (ref: string, old: string, next: string) => ({ do: "text", ref, old, new: next }) as const;

let server = await startServer({ facets: WITH_PAGE });
const pages: Awaited<ReturnType<typeof openLine>>[] = [];
try {
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const surface = await newSurface(server, ann);
  const client = await clientOf(server, ann, surface);
  assert.ok((await client.act({ do: "insert", block: { ref: "b1", type: "text", text: true, value: { as: "plain" } }, words: { "": "pack bags" }, parent: null, before: null })).ok);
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
  await one.putCursor("end");
  await one.type("!");
  await two.shows("First pack bags tonight!");
  say("Ann still types in it; Bob sees", await two.shown());

  const finished = await client.finish("demo");
  assert.ok(finished.ok && finished.version !== null);
  const version = await client.version(finished.version);
  const live = await client.read();
  say("version recorded", { id: finished.version, revision: finished.revision });
  assert.deepEqual([one.errors(), two.errors(), server.errors, server.pageErrors], [[], [], [], []]);
  for (const page of pages.splice(0)) await page.close(); // together, the first one gone would end Chromium under the other

  server = await server.restart(context);
  const again = await clientOf(server, ann, surface);
  assert.deepEqual(await again.read(), live);
  assert.equal(await (await again.text("b1")).words(), "First pack bags tonight!");
  const fresh = await openLine(server, bob, surface);
  pages.push(fresh);
  await fresh.shows("First pack bags tonight!");
  say("after a restart a new browser shows", await fresh.shown());
  assert.deepEqual(await again.finish("demo"), { ...finished, repeated: true });
  assert.ok((await again.act(change("b1", "tonight!", "tomorrow"))).ok);
  assert.deepEqual(await again.version(finished.version), version);
  await fresh.shows("First pack bags tomorrow");
  say("the line was changed again; that browser shows", await fresh.shown());
  say("the recorded version still reads", version);
  assert.deepEqual([fresh.errors(), server.errors, server.pageErrors], [[], [], []]);
} finally {
  // Each is tried and the server closed all the same; one that did not close fails the demo.
  for (const page of pages) await page.close().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
  await server.close(context);
}
