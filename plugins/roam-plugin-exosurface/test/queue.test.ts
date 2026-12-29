// The way from a kept act to Exo, at the queue's own interface: whoever keeps an act's row in a store's transaction has sent
// it. The delivery half of roam-page-turns#acceptance-queued-pages (its row stays planned: no screen has comments yet), and
// the order and the single turn behind #acceptance-retry. No browser: nobody has the surface open.
import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { owner, type PagePerson, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { startSession, turnsOf } from "../demo/estimate.ts";
import { type ScriptedModel, scriptedModel } from "../demo/scripted-model.ts";
import { Keeper, type Kept } from "./keeper.ts";
import { wholeServer } from "./lean-server.ts";

const PACKAGE = fileURLToPath(new URL("../", import.meta.url));

/** That file of the package and all it imports from there: a list by hand would miss the next file that dispatch.ts takes something from. */
async function filesOf(name: string, all = new Set<string>()): Promise<ReadonlySet<string>> {
  if (all.has(name)) return all;
  all.add(name);
  const code = await readFile(PACKAGE + name, "utf8");
  // Types are gone before the bundler looks.
  for (const [, from = ""] of code.matchAll(/^(?:import|export) (?!type )[^;]*?"(\.[^"]+)";/gm)) await filesOf(join(dirname(name), from), all);
  return all;
}
/** A plugin of its own around the queue's module: Pi Roam bundles nothing from outside a plugin's folder. */
async function keeperPlugin(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "exosurface-queue-"));
  for (const name of await filesOf("dispatch.ts")) {
    await mkdir(dirname(join(folder, name)), { recursive: true });
    await copyFile(PACKAGE + name, join(folder, name));
  }
  await mkdir(join(folder, "src"));
  await copyFile(`${PACKAGE}test/keeper.ts`, join(folder, "src", "keeper.ts"));
  await copyFile(`${PACKAGE}test/keeper-server.ts`, join(folder, "src", "server.ts"));
  await writeFile(join(folder, "plugin.json"), JSON.stringify({
    name: "exosurface.queue", version: "0.1.0", title: "Queue test", description: "Keeps acts through the dispatch queue.",
  }));
  return folder;
}

let folder: string;
before(async () => {
  folder = await keeperPlugin();
});
after(() => rm(folder, { recursive: true, force: true }));

let model: ScriptedModel;
let server: TestServer;
let tom: PagePerson;
let session: SessionId;

beforeEach(async () => {
  model = await scriptedModel(() => ({ say: "" }));
  server = await wholeServer({ plugins: [folder] });
  tom = await owner(server, context);
  session = await startSession(server, tom, model);
});
afterEach(async () => {
  try { await server.close(context); } finally { await model.close(); }
});

/** Keeps a comment on block `ref` in thread `thread`; it is saved once this resolves. */
const comment = (cause: string, ref: string, thread: string, by = tom, text = `About ${ref}`) =>
  server.host.root(async (root) => {
    const act: Kept = { session, cause, kind: "comment", person: by.person, name: by.name, ref, thread, text };
    return (await root.get(Keeper, {})).keep(act, root);
  }, context);

/** The block and the thread of each turn Exo received, in the order it received them. */
const received = () =>
  turnsOf(model).map((words) => {
    const { ref, thread } = JSON.parse(/<surface-act>(.*?)<\/surface-act>/s.exec(words)?.[1] ?? "{}") as Partial<Kept>;
    return [ref, thread];
  });

async function eventually(what: string, done: () => Promise<boolean> | boolean): Promise<void> {
  const end = Date.now() + 20_000;
  while (!(await done())) {
    if (Date.now() > end) throw new Error(`Not within 20 s: ${what}; Exo received ${JSON.stringify(received())}`);
    await sleep(20);
  }
}
const asleep = () => eventually("no worker", async () => !Object.hasOwn(await server.workers(context), session));

void it("roam-page-turns#acceptance-queued-pages: passes on two acts sent while the session starts, in order, each once with its block and thread", async () => {
  await asleep();
  await Promise.all([comment("one", "itinerary", "t-itinerary"), comment("two", "budget", "t-budget")]);
  assert.deepEqual(received(), [], "Exo has begun on neither");
  await comment("one", "itinerary", "t-itinerary"); // Delivered again.
  await comment("last", "end", "t-end");
  await eventually("three turns", () => received().length >= 3);
  assert.deepEqual(received(), [["itinerary", "t-itinerary"], ["budget", "t-budget"], ["end", "t-end"]]);
  assert.deepEqual(server.errors, []);
});

void it("passes on two acts sent while Exo works, in order, each once with its block and thread", async () => {
  const answer = model.hold();
  await comment("zero", "title", "t-title");
  await eventually("Exo at work", () => received().length === 1);
  await comment("one", "itinerary", "t-itinerary");
  await comment("two", "budget", "t-budget");
  // Roam takes both while Exo still works on the first: the queue waits for no answer.
  await eventually("both accepted", async () => (await comment("two", "budget", "t-budget")).acceptedAt !== undefined);
  assert.equal(received().length, 1);
  answer();
  await eventually("three turns", () => received().length >= 3);
  await comment("last", "end", "t-end");
  await eventually("four turns", () => received().length >= 4);
  assert.deepEqual(received(), [
    ["title", "t-title"], ["itinerary", "t-itinerary"], ["budget", "t-budget"], ["end", "t-end"],
  ]);
  assert.deepEqual(server.errors, []);
});

void it("passes on an act saved just before the server stopped, after the restart and with nobody there", async () => {
  await asleep();
  const kept = await comment("one", "budget", "t-budget");
  assert.equal(kept.acceptedAt, undefined);
  const next = server.restart(context);
  server = await next;
  await eventually("one turn", () => received().length >= 1);
  await comment("last", "end", "t-end");
  await eventually("two turns", () => received().length >= 2);
  assert.deepEqual(received(), [["budget", "t-budget"], ["end", "t-end"]]);
});

void it("starts no turn for a person whose right went before their act's place came, and goes on behind it", async () => {
  const things = await thingsStore(server.host, context);
  const workspace = await server.host.root(async (root) => (await root.get(Things, {})).pi({}, root), context);
  const ann = await person(server, { name: "Ann", in: [workspace] }, context);
  await asleep();
  await comment("one", "itinerary", "t-itinerary");
  await comment("two", "budget", "t-budget", ann);
  await things.unsetRole({ workspace, party: { kind: "person", person: ann.person } }, context);
  assert.equal((await comment("one", "itinerary", "t-itinerary")).acceptedAt, undefined, "Ann's act still waited");
  await comment("three", "end", "t-end");
  await eventually("two turns", () => received().length >= 2);
  assert.deepEqual(received(), [["itinerary", "t-itinerary"], ["end", "t-end"]]);
  const { dropped, acceptedAt } = await comment("two", "budget", "t-budget", ann);
  assert.deepEqual({ dropped, acceptedAt }, { dropped: "noAccess", acceptedAt: undefined });
});

void it("holds nobody up for a session that is deleted while its act is on the way, and lets the server stop and start", async () => {
  await asleep();
  const [gone, things] = [session, await thingsStore(server.host, context)];
  await comment("one", "budget", "t-budget");
  await things.removeWorkspace({ workspace: gone }, context);
  assert.equal((await comment("one", "budget", "t-budget")).acceptedAt, undefined, "it was still on the way");

  session = await startSession(server, tom, model);
  await comment("two", "itinerary", "t-itinerary");
  await eventually("the other session's turn", () => received().some(([ref]) => ref === "itinerary"));
  const errors = [...server.errors];
  server = await server.restart(context);
  await comment("three", "end", "t-end");
  await eventually("its turn after the restart", () => received().some(([ref]) => ref === "end"));
  assert.deepEqual([errors, server.errors], [[], []]);
  assert.ok(!received().some(([ref]) => ref === "budget"), "the deleted session's act starts nothing");
});

void it("goes on behind an act Roam refuses for good", async () => {
  const tooLong = "x".repeat(2_000_000);
  await comment("one", "budget", "t-budget", tom, tooLong);
  await comment("two", "end", "t-end");
  await eventually("one turn", () => received().length >= 1);
  assert.deepEqual(received(), [["end", "t-end"]]);
  assert.equal((await comment("one", "budget", "t-budget", tom, tooLong)).dropped, "notStarted");
});
