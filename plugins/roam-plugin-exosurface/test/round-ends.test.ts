// shared-page#acceptance-versions, with real turns: every round of Exo's that changed the surface leaves one version when it
// ends, however it ends, and nobody waits for it. On Pi Roam's offline test server with the plugin's own server.ts and worker
// processes; only the model is scripted. What `endRound` itself records is versions.test.ts's.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { inOrder, readBack } from "./read-back.ts";
import { breaks, changes, eventually, exoAtWork, thinking, versionsRead } from "./rounds.ts";
import { refuseVersions, storedAct, versionRows } from "./stored.ts";
import { clientOf } from "./support.ts";

const exo = await exoAtWork();
after(() => exo.close());

void it("acceptance-versions: a sentence typed in several saves and finished is one version, and the round in which Exo then changes two blocks is one, both complete", async () => {
  const { page, versions, version, now, request } = await exo.surfaceOf();
  const typist = await (await page.text("b1")).typist();
  for (const words of ["Pack ", "the ", "blue ", "bags"]) assert.deepEqual(await typist.type(words), { kind: "applied" });
  assert.equal(versions().length, 0, "a save makes none");
  assert.ok((await page.finish("sentence")).ok);
  assert.deepEqual(await version(1), { by: "person", held: await now() });
  const ending = thinking();
  exo.answers(changes("b2", "one", "1"), changes("b3", "two", "2"), ending.answer);
  await request("both");
  await ending.asked;
  assert.equal(versions().length, 1, "none before the round ends");
  ending.goOn();
  const round = await version(2);
  assert.deepEqual(round, { by: "exo", held: await now() });
  assert.deepEqual(round.held.words, { "b1 ": "Pack the blue bags.", "b2 ": "1", "b3 ": "2" });
});

void it("rule: each round that changed the surface leaves one version, answered, broken or stopped, asked on the surface or in the chat; one that changed nothing or was refused leaves none", async () => {
  const { version, now, chat, request, stop, rested } = await exo.surfaceOf();
  exo.answers(changes("b2", "one", "answered"));
  await chat("change it");
  assert.deepEqual(await version(1), { by: "exo", held: await now() });

  await rested();
  await chat("only look");
  await rested();
  exo.answers(changes("b2", "absent", "refused"));
  await chat("change what is not there");
  await rested();

  exo.answers(changes("b2", "answered", "broken"), breaks);
  await request("break");
  assert.deepEqual(await version(2), { by: "exo", held: await now() });

  const long = thinking();
  exo.answers(changes("b2", "broken", "stopped"), long.answer);
  await request("stop");
  await long.asked;
  assert.deepEqual(await stop(), { stopped: true });
  long.goOn();
  assert.deepEqual(await version(3), { by: "exo", held: await now() });

  // One more of any round before would be here by now: the ends are told in their order.
  exo.answers(changes("b2", "stopped", "last"));
  await chat("change it again");
  const last = await version(4);
  assert.deepEqual([last.held, last.held.words["b2 "]], [await now(), "last"]);
});

void it("rule: a round whose worker is killed and that is taken up again leaves one version, of all it changed", async () => {
  const { version, now, request, killWorker } = await exo.surfaceOf();
  const cut = thinking();
  exo.answers(changes("b2", "one", "before"), cut.answer, changes("b3", "two", "after"));
  await request("both");
  await cut.asked;
  await killWorker();
  const round = await version(1);
  assert.deepEqual([round.held, round.held.words["b2 "], round.held.words["b3 "]], [await now(), "before", "after"]);
});

void it("rule: a version that cannot be saved holds up neither the turn's end nor the next turn, and is there once it can", async () => {
  const { session, page, version, chat, request, rested } = await exo.surfaceOf();
  refuseVersions(exo.server.dataDir, true);
  try {
    exo.answers(changes("b2", "one", "1"));
    await request("first");
    await eventually("the act's end", () => storedAct(exo.server.dataDir, session, "first")?.["end"] === "done");
    await rested();
    await chat("only look");
    await rested();
    assert.deepEqual(versionRows(exo.server.dataDir, session), [], "no version, and no part of one");
    assert.equal((await page.read()).blocks[1]?.words[""], "1", "the change is there");
  } finally {
    refuseVersions(exo.server.dataDir, false);
  }
  assert.equal((await version(1)).held.words["b2 "], "1");
});

void it("rule: a round in which Exo loses the right to edit leaves the version of what it had changed", async () => {
  const { session, version, chat } = await exo.surfaceOf();
  const long = thinking();
  exo.answers(changes("b2", "one", "1"), long.answer);
  await chat("change it");
  await long.asked;
  const by = { kind: "person", person: exo.ann.person } as const;
  await (await thingsStore(exo.server.host, context)).setRole({ workspace: session, party: { kind: "agent", session }, role: "viewer", source: by, by }, context);
  long.goOn();
  assert.equal((await version(1)).held.words["b2 "], "1");
});

void it("rule: a round whose worker is given up for good leaves its one version once the next act has a worker", async () => {
  const { session, version, versions, request, killWorker, hasWorker } = await exo.surfaceOf();
  const cut = thinking();
  const forEver = () => new Promise<never>(() => undefined);
  exo.answers(changes("b2", "one", "1"), cut.answer, forEver, forEver, forEver);
  await request("first");
  await cut.asked;
  for (let left = 4; left > 0; left--) await killWorker(); // The last start too.
  await eventually("no worker", async () => !(await hasWorker()));
  exo.answers();
  await request("second");
  assert.equal((await version(1)).held.words["b2 "], "1");
  await eventually("the second end", () => typeof storedAct(exo.server.dataDir, session, "second")?.["end"] === "string");
  assert.equal(versions().length, 1);
});

void it("rule: a round under way while the server stops and starts again leaves one version, of all it changed", async () => {
  const { session, versions, chat } = await exo.surfaceOf();
  const cut = thinking();
  exo.answers(changes("b2", "one", "before"), cut.answer, changes("b3", "two", "after"));
  await chat("change both");
  await cut.asked;
  await exo.restart();
  await eventually("the version", () => versions().length > 0);
  const page = await clientOf(exo.server, exo.ann, session);
  const { blocks } = await page.read();
  assert.deepEqual((await versionsRead(page, versions())).map(readBack), [inOrder(blocks)]);
  assert.deepEqual(blocks.map(({ words }) => words[""]), [".", "before", "after"]);
});
