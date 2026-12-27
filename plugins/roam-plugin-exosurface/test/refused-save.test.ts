// A disk that refuses a save and later takes writes again, on Pi Roam's offline test server: the server is not restarted.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { insert, plain } from "./every-kind.ts";
import { looksOf, there } from "./looks.ts";
import { refuseWords } from "./stored.ts";
import { Beside } from "./beside/contract.ts";
import { clientOf, exoOf, newSurface, personAt, startServer, WITH_CALLER } from "./support.ts";

let server: TestServer;
before(async () => { server = await startServer({ facets: WITH_CALLER }); });
after(() => server.close(context));

void it("rule: after a refused save every surface is read on, the open page is told, and once the disk takes writes again the same batch and other work are saved", async () => {
  const ann = await personAt(server, "Ann");
  const [surface, other] = [await newSurface(server, ann), await newSurface(server, ann)];
  const [mine, others] = [await clientOf(server, ann, surface), await clientOf(server, ann, other)];
  for (const one of [mine, others]) assert.ok((await one.act(insert("a", plain, { "": "museum" }))).ok);
  const words = async (of: typeof mine) => (await of.read()).blocks.map((block) => block.words[""]);
  const typist = await (await mine.text("a")).typist();
  const batch = typist.batch("10:00 ");
  refuseWords(server.dataDir, true);
  await assert.rejects(typist.send(batch), /words refused/);
  await until(mine.live, ({ problem }) => problem !== null, within("the page to be told", context));
  assert.deepEqual([await words(mine), await words(others)], [["museum"], ["museum"]]);
  await assert.rejects(typist.send(batch), /words refused/);
  await assert.rejects(mine.act({ do: "text", ref: "a", old: "museum", new: "castle" }), /words refused/);
  assert.equal(await mine.version("none"), null, "a version is looked for as before");
  await assert.rejects(typist.send(batch), /words refused/);
  refuseWords(server.dataDir, false);
  assert.deepEqual(await typist.send(batch), { kind: "applied" });
  assert.deepEqual(await typist.type("sharp "), { kind: "applied" });
  assert.ok((await others.act({ do: "text", ref: "a", old: "museum", new: "castle" })).ok);
  assert.deepEqual([await words(mine), await words(others)], [["10:00 sharp museum"], ["castle"]]);
  await until(mine.live, ({ problem, revision }) => problem === null && revision === 3, within("the page to be told it saves again", context));
});

void it("rule: with no page open Exo goes on after a refused save, and a page can be opened", async () => {
  const ann = await personAt(server, "Ann");
  const surface = await newSurface(server, ann);
  const beside = await (await server.client(exoOf(surface), context)).get(Beside, { session: surface }, context);
  const write = (ref: string) => beside.act({ id: randomUUID(), edits: [insert(ref, plain, { "": ref })], note: ref, then: "save" }, context);
  refuseWords(server.dataDir, true);
  await assert.rejects(write("a"), /words refused/);
  await assert.rejects(write("a"), /words refused/);
  refuseWords(server.dataDir, false);
  assert.ok(((await write("b")) as { ok: boolean }).ok);
  const { index } = there(await (await looksOf(server, exoOf(surface), surface)).context());
  assert.equal(index.length, 1);
  assert.deepEqual((await (await clientOf(server, ann, surface)).read()).blocks.map(({ ref }) => ref), ["b"]);
});

void it("rule: on a disk that stays full a page that sends its batch again at every news of its text does not go round", async () => {
  const ann = await personAt(server, "Ann");
  const surface = await newSurface(server, ann);
  const mine = await clientOf(server, ann, surface);
  assert.ok((await mine.act(insert("a", plain, { "": "museum" }))).ok);
  const text = await mine.text("a");
  const typist = await text.typist();
  const batch = typist.batch("10:00 ");
  let [tries, out, saved] = [0, false, false];
  // As Pi Roam's page does (things/text-session.js, #receive and #send).
  const send = async () => {
    if (out || saved) return;
    [out, tries] = [true, tries + 1];
    saved = await typist.send(batch).then(() => true, () => false);
    out = false;
  };
  refuseWords(server.dataDir, true);
  const news = await text.held.words.watch(context);
  news.start(() => { void send(); return Promise.resolve(); });
  await send();
  await pause(1_000);
  await mine.read();
  await pause(1_000);
  console.log(`${String(tries)} tries`);
  assert.ok(!saved && tries > 0 && tries <= 4, `${String(tries)} tries`);
  refuseWords(server.dataDir, false);
  await send();
  assert.ok(saved);
  assert.deepEqual((await mine.read()).blocks.map(({ words }) => words[""]), ["10:00 museum"]);
  await news.stop();
});
